
import { Notebook } from "./notebook.model.js";
import { Source } from "../sources/source.model.js";
import { Conversation } from "../conversations/conversation.model.js";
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

export async function deleteNotebook(
  userId: string,
  notebookId: string,
) {
  const notebook = await Notebook.findOne({
    _id: notebookId,
    userId,
  });

  if (!notebook) {
    return { deleted: false as const, reason: "not_found" as const };
  }

  const [sourceCount, conversationCount] = await Promise.all([
    Source.countDocuments({ notebookId: notebook._id, userId }),
    Conversation.countDocuments({ notebookId: notebook._id, userId }),
  ]);

  if (sourceCount > 0 || conversationCount > 0) {
    return {
      deleted: false as const,
      reason: "has_dependencies" as const,
      sourceCount,
      conversationCount,
    };
  }

  await notebook.deleteOne();

  return { deleted: true as const };
}
