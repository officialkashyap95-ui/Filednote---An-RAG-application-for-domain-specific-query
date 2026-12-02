
import mongoose from "mongoose";
import { createHash } from "node:crypto";

import { Notebook } from "../notebooks/notebook.model.js";
import { Source } from "./source.model.js";
import { IngestionJob } from "../ingestion/ingestion-job.model.js";

import {
  validateSourceFile,
} from "./source.validation.js";

import {
  uploadStoredObject,
  deleteStoredObject,
} from "../../services/storage/object-storage.service.js";

import {
  documentProcessingQueue,
} from "../../queues/document.queue.js";

export class NotebookNotFoundError extends Error {
  constructor() {
    super("Notebook not found.");
    this.name = "NotebookNotFoundError";
  }
}

export async function uploadSource(
  userId: string,
  notebookId: string,
  file: Express.Multer.File,
) {
  const notebook = await Notebook.findOne({
    _id: notebookId,
    userId,
  })
    .select("_id")
    .lean();

  if (!notebook) {
    throw new NotebookNotFoundError();
  }

  const validatedFile = await validateSourceFile(file);

  const checksumSha256 = createHash("sha256")
    .update(file.buffer)
    .digest("hex");

  const sourceId = new mongoose.Types.ObjectId();

  const storageKey =
    `users/${userId}/notebooks/${notebookId}/sources/` +
    `${sourceId.toString()}.${validatedFile.extension}`;

  // Step 1: Upload the original document to B2.
  await uploadStoredObject({
    storageKey,
    body: file.buffer,
    contentType: validatedFile.mimeType,
    checksumSha256,
  });

  let source;

  // Step 2: Create the Source record.
  try {
    source = await Source.create({
      _id: sourceId,
      userId,
      notebookId: notebook._id,
      originalFilename: validatedFile.originalFilename,
      mimeType: validatedFile.mimeType,
      fileSize: file.size,
      storageKey,
      checksumSha256,
      processingStatus: "uploaded",
      extractionStatus: "pending",
    });
  } catch (error) {
    try {
      await deleteStoredObject(storageKey);
    } catch (cleanupError) {
      console.error(
        "Failed to clean up uploaded B2 object:",
        cleanupError,
      );
    }

    throw error;
  }

  let ingestionJob;

  // Step 3: Create the durable MongoDB ingestion record.
  try {
    ingestionJob = await IngestionJob.create({
      userId,
      notebookId: notebook._id,
      sourceId: source._id,
      status: "queued",
      progress: 0,
      attempts: 0,
      maxAttempts: 3,
    });
  } catch (error) {
    try {
      await Source.deleteOne({
        _id: sourceId,
        userId,
      });

      await deleteStoredObject(storageKey);
    } catch (cleanupError) {
      console.error(
        "Source creation rollback requires attention:",
        cleanupError,
      );
    }

    throw error;
  }

  // Step 4: Use the MongoDB job ID as a deterministic BullMQ job ID.
  const queueJobId = ingestionJob._id.toString();

  try {
    // Save the expected queue ID before dispatch.
    // This allows a future recovery process to retry dispatch safely.
    await IngestionJob.updateOne(
      {
        _id: ingestionJob._id,
        userId,
      },
      {
        $set: {
          queueJobId,
        },
      },
    );

    // Step 5: Dispatch the document-processing job.
    await documentProcessingQueue.add(
      "process-document",
      {
        ingestionJobId: ingestionJob._id.toString(),
        sourceId: source._id.toString(),
        userId,
        notebookId: notebook._id.toString(),
      },
      {
        jobId: queueJobId,
      },
    );

    // Step 6: Mark the source as queued.
    await Source.updateOne(
      {
        _id: source._id,
        userId,
      },
      {
        $set: {
          processingStatus: "queued",
        },
      },
    );

    source.processingStatus = "queued";
    ingestionJob.queueJobId = queueJobId;

    return {
      source,
      ingestionJob,
      queueDispatchPending: false,
    };
  } catch (error) {
    // Do not delete the uploaded file or MongoDB records here.
    // The document is safely stored and can be dispatched later.
    console.error(
      "Document queue dispatch failed:",
      error,
    );

    return {
      source,
      ingestionJob,
      queueDispatchPending: true,
    };
  }
}

export async function getNotebookSources(
  userId: string,
  notebookId: string,
) {
  const sources = await Source.find({
    userId,
    notebookId,
  })
    .select(
      "_id notebookId originalFilename mimeType fileSize checksumSha256 processingStatus extractionStatus createdAt",
    )
    .sort({ createdAt: -1 })
    .lean();

  return sources;
}
