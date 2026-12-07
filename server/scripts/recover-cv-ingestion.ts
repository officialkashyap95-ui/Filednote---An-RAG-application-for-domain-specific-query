
import dotenv from "dotenv";
import path from "node:path";
import mongoose from "mongoose";

dotenv.config({
  path: path.resolve(".env.local"),
});

async function recoverCVIngestion() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  let documentProcessingQueue:
    | (typeof import("../src/queues/document.queue.js"))["documentProcessingQueue"]
    | undefined;

  let redisConnection:
    | (typeof import("../src/config/redis.js"))["redisConnection"]
    | undefined;

  try {
    const [{ Source }, { IngestionJob }, queueModule, redisModule] =
      await Promise.all([
        import("../src/modules/sources/source.model.js"),
        import("../src/modules/ingestion/ingestion-job.model.js"),
        import("../src/queues/document.queue.js"),
        import("../src/config/redis.js"),
      ]);

    documentProcessingQueue = queueModule.documentProcessingQueue;
    redisConnection = redisModule.redisConnection;

    // 1. Find the existing CV source.
    const source = await Source.findOne({
      originalFilename: "Piyush_Kashyap_CV.pdf",
    });

    if (!source) {
      throw new Error("CV source was not found.");
    }

    console.log("CV source found:", source._id.toString());

    // 2. Find its existing ingestion record.
    const ingestionJob = await IngestionJob.findOne({
      sourceId: source._id,
      userId: source.userId,
      notebookId: source.notebookId,
    });

    if (!ingestionJob) {
      throw new Error("No existing ingestion job was found.");
    }

    console.log("Ingestion job found:", ingestionJob._id.toString());
    console.log("Current job status:", ingestionJob.status);

    if (ingestionJob.status !== "queued") {
      throw new Error(
        `Expected queued status, found: ${ingestionJob.status}`,
      );
    }

    if (source.processingStatus !== "uploaded") {
      throw new Error(
        `Expected uploaded source, found: ${source.processingStatus}`,
      );
    }

    // 3. Use the existing MongoDB ID as the BullMQ job ID.
    const queueJobId = ingestionJob._id.toString();

    if (
      ingestionJob.queueJobId &&
      ingestionJob.queueJobId !== queueJobId
    ) {
      throw new Error("Existing queueJobId does not match the MongoDB job ID.");
    }

    await IngestionJob.updateOne(
      { _id: ingestionJob._id },
      { $set: { queueJobId } },
    );

    // 4. Check whether this job already exists in BullMQ.
    const existingQueueJob =
      await documentProcessingQueue.getJob(queueJobId);

    if (existingQueueJob) {
      const state = await existingQueueJob.getState();

      console.log("BullMQ job already exists. State:", state);

      if (state === "completed" || state === "failed") {
        throw new Error(
          `BullMQ job already has terminal state: ${state}. Inspect it before retrying.`,
        );
      }
    } else {
      // 5. Dispatch only if the job does not already exist.
      await documentProcessingQueue.add(
        "process-document",
        {
          ingestionJobId: ingestionJob._id.toString(),
          sourceId: source._id.toString(),
          userId: source.userId.toString(),
          notebookId: source.notebookId.toString(),
        },
        {
          jobId: queueJobId,
        },
      );

      console.log("CV successfully dispatched to BullMQ.");
    }

    // 6. Update the source status.
    await Source.updateOne(
      { _id: source._id },
      {
        $set: {
          processingStatus: "queued",
        },
      },
    );

    console.log("\nCV recovery completed.");
    console.log({
      sourceId: source._id.toString(),
      ingestionJobId: ingestionJob._id.toString(),
      queueJobId,
      processingStatus: "queued",
    });
  } finally {
    if (documentProcessingQueue) {
      await documentProcessingQueue.close();
    }

    if (redisConnection) {
      await redisConnection.quit();
    }

    await mongoose.disconnect();
  }
}

recoverCVIngestion().catch((error) => {
  console.error("CV recovery failed:", error);
  process.exitCode = 1;
});
