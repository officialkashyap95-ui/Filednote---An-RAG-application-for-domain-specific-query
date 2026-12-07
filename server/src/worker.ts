
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import { Worker } from "bullmq";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../.env.local"),
});

interface DocumentProcessingJobData {
  ingestionJobId: string;
  sourceId: string;
  userId: string;
  notebookId: string;
}

async function startWorker() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("Missing MONGODB_URI in server/.env.local");
  }

  await mongoose.connect(mongoUrl);

  console.log("Worker connected to MongoDB:", mongoose.connection.name);

  const [
    { redisConnection },
    { DOCUMENT_PROCESSING_QUEUE, documentProcessingQueue },
    { Source },
    { IngestionJob },
    { downloadStoredObject },
    { extractDocument },
    { chunkDocument },
    { persistEmbeddedChunks },
  ] = await Promise.all([
    import("./config/redis.js"),
    import("./queues/document.queue.js"),
    import("./modules/sources/source.model.js"),
    import("./modules/ingestion/ingestion-job.model.js"),
    import("./services/storage/object-storage.service.js"),
    import("./services/documents/document-extraction.service.js"),
    import("./modules/chunks/chunking.service.js"),
    import("./modules/chunks/chunk-persistence.service.js"),
  ]);

  const worker = new Worker<DocumentProcessingJobData>(
    DOCUMENT_PROCESSING_QUEUE,

    async (job) => {
      const {
        ingestionJobId,
        sourceId,
        userId,
        notebookId,
      } = job.data;

      const attemptNumber = job.attemptsMade + 1;
      const maxAttempts = Number(job.opts.attempts ?? 3);

      let currentStage = "validation";

      console.log(`Processing document job: ${job.id}`);

      try {
        // 1. Verify the ingestion job.
        const ingestionJob = await IngestionJob.findOne({
          _id: ingestionJobId,
          sourceId,
          userId,
          notebookId,
          queueJobId: String(job.id),
        });

        if (!ingestionJob) {
          throw new Error("Matching ingestion job was not found.");
        }

        // 2. Verify source ownership.
        const source = await Source.findOne({
          _id: sourceId,
          userId,
          notebookId,
        });

        if (!source) {
          throw new Error(
            "Source not found or does not belong to this user and notebook.",
          );
        }

        // 3. Mark extraction as started.
        currentStage = "extracting";

        await Promise.all([
          IngestionJob.updateOne(
            { _id: ingestionJobId },
            {
              $set: {
                status: "extracting",
                progress: 10,
                attempts: attemptNumber,
                startedAt: new Date(),
                error: null,
              },
            },
          ),

          Source.updateOne(
            { _id: sourceId, userId, notebookId },
            {
              $set: {
                processingStatus: "extracting",
                extractionStatus: "processing",
                processingError: null,
              },
            },
          ),
        ]);

        // 4. Download the original document from B2.
        const buffer = await downloadStoredObject(source.storageKey);

        // 5. Extract document content.
        const extraction = await extractDocument({
          buffer,
          mimeType: source.mimeType,
        });

        if (!extraction.text.trim()) {
          throw new Error(
            "Document contains no readable text. OCR may be required.",
          );
        }

        console.log("Extraction completed:", {
          sourceId,
          format: extraction.format,
          characters: extraction.text.length,
          pageCount: extraction.pageCount,
          needsOcr: extraction.needsOcr,
          pagesNeedingOcr: extraction.pagesNeedingOcr,
          warnings: extraction.warnings,
        });

        await Source.updateOne(
          { _id: sourceId, userId, notebookId },
          {
            $set: {
              extractionStatus: "completed",
              pageCount: extraction.pageCount,
            },
          },
        );

        // 6. Generate document chunks.
        currentStage = "chunking";

        await Promise.all([
          IngestionJob.updateOne(
            { _id: ingestionJobId },
            {
              $set: {
                status: "chunking",
                progress: 35,
              },
            },
          ),

          Source.updateOne(
            { _id: sourceId, userId, notebookId },
            {
              $set: {
                processingStatus: "chunking",
              },
            },
          ),
        ]);

        const chunks = chunkDocument(extraction);

        if (chunks.length === 0) {
          throw new Error("Document did not produce any chunks.");
        }

        console.log(`Generated ${chunks.length} chunks.`);

        // 7. Generate embeddings and persist chunks.
        currentStage = "embedding";

        await Promise.all([
          IngestionJob.updateOne(
            { _id: ingestionJobId },
            {
              $set: {
                status: "embedding",
                progress: 60,
              },
            },
          ),

          Source.updateOne(
            { _id: sourceId, userId, notebookId },
            {
              $set: {
                processingStatus: "embedding",
              },
            },
          ),
        ]);

        const persistenceResult = await persistEmbeddedChunks({
          userId,
          notebookId,
          sourceId,
          chunks,
        });

        if (persistenceResult.chunkCount !== chunks.length) {
          throw new Error(
            `Chunk persistence mismatch. Expected ${chunks.length}, persisted ${persistenceResult.chunkCount}.`,
          );
        }

        console.log("Chunk persistence completed:", persistenceResult);

        // 8. Mark the source as indexed after successful persistence.
        currentStage = "indexing";

        await Promise.all([
          IngestionJob.updateOne(
            { _id: ingestionJobId },
            {
              $set: {
                status: "completed",
                progress: 100,
                completedAt: new Date(),
                error: null,
              },
            },
          ),

          Source.updateOne(
            { _id: sourceId, userId, notebookId },
            {
              $set: {
                processingStatus: "indexed",
                extractionStatus: "completed",
                processedAt: new Date(),
                processingError: null,
              },
            },
          ),
        ]);

        console.log(`Document processing completed: ${sourceId}`);
        console.log(`Source status updated to indexed: ${sourceId}`);

        return {
          sourceId,
          chunkCount: persistenceResult.chunkCount,
          embeddingModel: persistenceResult.embeddingModel,
          embeddingDimensions: persistenceResult.embeddingDimensions,
        };
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : "Unknown document processing error.";

        const finalAttempt = attemptNumber >= maxAttempts;

        console.error("Document processing failed:", {
          jobId: job.id,
          stage: currentStage,
          attempt: attemptNumber,
          maxAttempts,
          message,
        });

        try {
          await Promise.all([
            IngestionJob.updateOne(
              { _id: ingestionJobId },
              {
                $set: {
                  status: finalAttempt ? "failed" : "queued",
                  attempts: attemptNumber,
                  error: message.slice(0, 2000),
                },
              },
            ),

            Source.updateOne(
              { _id: sourceId, userId, notebookId },
              {
                $set: {
                  processingStatus: finalAttempt ? "failed" : "queued",
                  processingError: message.slice(0, 2000),
                  ...(finalAttempt && currentStage === "extracting"
                    ? { extractionStatus: "failed" }
                    : {}),
                },
              },
            ),
          ]);
        } catch (databaseError) {
          console.error(
            "Failed to update processing failure status:",
            databaseError,
          );
        }

        // BullMQ handles retries using the configured backoff.
        throw error;
      }
    },

    {
      connection: redisConnection,
      concurrency: 1,
    },
  );

  worker.on("completed", (job) => {
    console.log(`BullMQ job completed: ${job.id}`);
  });

  worker.on("failed", (job, error) => {
    console.error(
      `BullMQ job failed: ${job?.id}`,
      error.message,
    );
  });

  worker.on("error", (error) => {
    console.error("Worker error:", error);
  });

  console.log("Fieldnotes document worker is running.");

  const shutdown = async () => {
    console.log("Shutting down document worker...");

    await worker.close();
    await documentProcessingQueue.close();
    await redisConnection.quit();
    await mongoose.disconnect();

    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

startWorker().catch(async (error) => {
  console.error("Failed to start document worker:", error);

  await mongoose.disconnect();
  process.exit(1);
});
