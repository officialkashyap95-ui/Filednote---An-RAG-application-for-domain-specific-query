
import { Notebook } from "./notebook.model.js";
import { Source } from "../sources/source.model.js";
import { Conversation } from "../conversations/conversation.model.js";
import { Message } from "../messages/message.model.js";
import {
  deleteSource,
} from "../sources/source.service.js";

import type {
  CreateNotebookInput,
  UpdateNotebookInput,
} from "./notebook.validation.js";

export async function createNotebook(
  userId: string,
  data: CreateNotebookInput,
) {
  const notebook = await Notebook.create({
    userId,
    ...data,
  });

  return notebook;
}

export async function getUserNotebooks(userId: string) {
  return Notebook.find({ userId })
    .sort({ updatedAt: -1 })
    .lean();
}

export async function getNotebookById(
  userId: string,
  notebookId: string,
) {
  return Notebook.findOne({
    _id: notebookId,
    userId,
  }).lean();
}

export async function updateNotebook(
  userId: string,
  notebookId: string,
  data: UpdateNotebookInput,
) {
  return Notebook.findOneAndUpdate(
    {
      _id: notebookId,
      userId,
    },
    {
      $set: data,
    },
    {
      new: true,
      runValidators: true,
    },
  ).lean();
}

/**
 * Deletes a notebook and all associated data:
 * 1. Original source files from Backblaze B2.
 * 2. Source records, chunks and ingestion records.
 * 3. Conversation messages.
 * 4. Conversations.
 * 5. Notebook.
 *
 * Source deletion reuses the existing deleteSource service.
 */
export async function deleteNotebook(
  userId: string,
  notebookId: string,
) {
  const notebook = await Notebook.findOne({
    _id: notebookId,
    userId,
  });

  if (!notebook) {
    return {
      deleted: false as const,
      reason: "not_found" as const,
    };
  }

  // Get all sources belonging to this notebook.
  const sources = await Source.find({
    notebookId: notebook._id,
    userId,
  })
    .select("_id")
    .lean();

  // Delete each source using the existing cleanup service.
  // This also removes its file from B2, chunks and ingestion jobs.
  for (const source of sources) {
    await deleteSource(userId, source._id.toString());
  }

  // Find all conversations belonging to this notebook.
  const conversations = await Conversation.find({
    notebookId: notebook._id,
    userId,
  })
    .select("_id")
    .lean();

  const conversationIds = conversations.map(
    (conversation) => conversation._id,
  );

  // Remove all messages belonging to those conversations.
  if (conversationIds.length > 0) {
    await Message.deleteMany({
      userId,
      conversationId: {
        $in: conversationIds,
      },
    });
  }

  // Remove conversations.
  await Conversation.deleteMany({
    notebookId: notebook._id,
    userId,
  });

  // Finally, delete the notebook itself.
  await notebook.deleteOne();

  return {
    deleted: true as const,
  };
}
