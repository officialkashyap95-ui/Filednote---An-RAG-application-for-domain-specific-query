
import mongoose from "mongoose";
import { createHash } from "node:crypto";

import { Notebook } from "../notebooks/notebook.model.js";
import { Source } from "./source.model.js";
import { Chunk } from "../chunks/chunk.model.js";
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
      "_id notebookId originalFilename mimeType fileSize checksumSha256 processingStatus extractionStatus pageCount createdAt",
    )
    .sort({ createdAt: -1 })
    .lean();

  return sources;
}

// ---------------- SOURCE DELETION ----------------

export class SourceNotFoundError extends Error {
  constructor() {
    super("Source not found.");
    this.name = "SourceNotFoundError";
  }
}

export class SourceProcessingError extends Error {
  constructor() {
    super(
      "This source is currently being processed. Please wait for processing to finish, then try deleting it again.",
    );
    this.name = "SourceProcessingError";
  }
}

/**
 * Permanently deletes a source owned by the authenticated user.
 *
 * Removes:
 * 1. Waiting BullMQ jobs.
 * 2. Original file from Backblaze B2.
 * 3. MongoDB chunks.
 * 4. MongoDB ingestion records.
 * 5. MongoDB source record.
 *
 * If a worker is actively processing the document, deletion is rejected
 * to avoid recreating chunks while deletion is taking place.
 */
export async function deleteSource(
  userId: string,
  sourceId: string,
) {
  const source = await Source.findOne({
    _id: sourceId,
    userId,
  }).lean();

  if (!source) {
    throw new SourceNotFoundError();
  }

  const ingestionJobs = await IngestionJob.find({
    sourceId: source._id,
    userId,
    notebookId: source.notebookId,
  })
    .select("_id queueJobId")
    .lean();

  // Remove waiting/delayed/retry jobs before deleting source data.
  for (const ingestionJob of ingestionJobs) {
    if (!ingestionJob.queueJobId) continue;

    const queueJob = await documentProcessingQueue.getJob(
      ingestionJob.queueJobId,
    );

    if (!queueJob) continue;

    const state = await queueJob.getState();

    // Never forcefully interrupt an active worker.
    if (state === "active") {
      throw new SourceProcessingError();
    }

    try {
      await queueJob.remove();
    } catch (error) {
      // The worker might have claimed the job between getState()
      // and remove(). Check again before deciding what happened.
      const latestState = await queueJob
        .getState()
        .catch(() => "unknown");

      if (latestState === "active") {
        throw new SourceProcessingError();
      }

      throw error;
    }
  }

  // Delete the original file from private Backblaze B2 storage.
  // If this fails, keep MongoDB records so deletion can be retried.
  await deleteStoredObject(source.storageKey);

  // Keep MongoDB source, chunk, and ingestion records consistent.
  // MongoDB Atlas supports transactions.
  const session = await mongoose.startSession();

  try {
    await session.withTransaction(async () => {
      const filter = {
        sourceId: source._id,
        userId,
        notebookId: source.notebookId,
      };

      await Chunk.deleteMany(filter, { session });

      await IngestionJob.deleteMany(filter, { session });

      const result = await Source.deleteOne(
        {
          _id: source._id,
          userId,
        },
        { session },
      );

      if (result.deletedCount !== 1) {
        throw new SourceNotFoundError();
      }
    });
  } finally {
    await session.endSession();
  }

  return {
    sourceId: source._id.toString(),
    filename: source.originalFilename,
  };
}
