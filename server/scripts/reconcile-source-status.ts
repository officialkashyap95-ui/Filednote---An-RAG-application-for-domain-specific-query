
import dotenv from "dotenv";
import path from "node:path";
import mongoose from "mongoose";

dotenv.config({
  path: path.resolve(".env.local"),
});

async function reconcileSourceStatuses() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  try {
    const [
      { Source },
      { IngestionJob },
      { Chunk },
    ] = await Promise.all([
      import("../src/modules/sources/source.model.js"),
      import("../src/modules/ingestion/ingestion-job.model.js"),
      import("../src/modules/chunks/chunk.model.js"),
    ]);

    const referenceSource = await Source.findOne({
      originalFilename: {
        $regex: "NPTEL result request",
        $options: "i",
      },
    }).select("userId notebookId");

    if (!referenceSource) {
      throw new Error("Reference source was not found.");
    }

    const sources = await Source.find({
      userId: referenceSource.userId,
      notebookId: referenceSource.notebookId,
    });

    console.log("Sources found:", sources.length);

    for (const source of sources) {
      console.log("\nChecking:", source.originalFilename);

      const ingestionJob = await IngestionJob.findOne({
        sourceId: source._id,
        userId: source.userId,
        notebookId: source.notebookId,
        status: "completed",
        progress: 100,
      }).sort({ createdAt: -1 });

      if (!ingestionJob) {
        console.log("Skipped: No completed ingestion job.");
        continue;
      }

      const totalChunks = await Chunk.countDocuments({
        sourceId: source._id,
        userId: source.userId,
        notebookId: source.notebookId,
      });

      if (totalChunks === 0) {
        console.log("Skipped: No persisted chunks.");
        continue;
      }

      const embeddedChunks = await Chunk.countDocuments({
        sourceId: source._id,
        userId: source.userId,
        notebookId: source.notebookId,
        status: "embedded",
        embeddingModel: { $ne: null },
        embeddingDimensions: { $gt: 0 },
      });

      if (embeddedChunks !== totalChunks) {
        console.log("Skipped: Not all chunks have embeddings.", {
          totalChunks,
          embeddedChunks,
        });
        continue;
      }

      await Source.updateOne(
        {
          _id: source._id,
          userId: source.userId,
          notebookId: source.notebookId,
          processingStatus: "indexing",
        },
        {
          $set: {
            processingStatus: "indexed",
            extractionStatus: "completed",
            processingError: null,
          },
        },
      );

      console.log("Updated to indexed:", {
        filename: source.originalFilename,
        totalChunks,
        embeddedChunks,
      });
    }

    console.log("\nStatus reconciliation completed.");
  } finally {
    await mongoose.disconnect();
  }
}

reconcileSourceStatuses().catch((error) => {
  console.error("Status reconciliation failed:", error);
  process.exitCode = 1;
});
