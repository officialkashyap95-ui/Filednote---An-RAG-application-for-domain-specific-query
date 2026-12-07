
import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";

import { Source } from "../src/modules/sources/source.model.js";
import { Chunk } from "../src/modules/chunks/chunk.model.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({
  path: path.resolve(currentDir, "../.env.local"),
});

const targetPattern =
  /Computer_Networks_Study_Notes|Operating_Systems_Study_Notes|Data_Structures_and_Algorithms_Study_Notes/i;

async function inspectEvaluationChunks() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  console.log("\n========== EVALUATION DATASET ==========\n");

  const sources = await Source.find({
    originalFilename: targetPattern,
  })
    .select(
      "_id notebookId originalFilename processingStatus extractionStatus pageCount fileSize",
    )
    .sort({ originalFilename: 1 })
    .lean();

  if (sources.length === 0) {
    console.log("No matching evaluation documents found.");
    return;
  }

  console.log(`Documents found: ${sources.length}\n`);

  let totalChunks = 0;
  let totalEmbeddedChunks = 0;

  for (const source of sources) {
    const chunks = await Chunk.find({
      sourceId: source._id,
    })
      .select(
        "chunkIndex status pageStart pageEnd embeddingModel embeddingDimensions",
      )
      .sort({ chunkIndex: 1 })
      .lean();

    const embeddedChunks = chunks.filter(
      (chunk) =>
        chunk.status === "embedded" &&
        Boolean(chunk.embeddingModel) &&
        Number(chunk.embeddingDimensions) > 0,
    );

    totalChunks += chunks.length;
    totalEmbeddedChunks += embeddedChunks.length;

    console.log("----------------------------------------");
    console.log(`Document: ${source.originalFilename}`);
    console.log(`Source ID: ${source._id}`);
    console.log(`Notebook ID: ${source.notebookId}`);
    console.log(`Processing: ${source.processingStatus}`);
    console.log(`Extraction: ${source.extractionStatus}`);
    console.log(`Pages: ${source.pageCount ?? "Unknown"}`);
    console.log(`Total chunks: ${chunks.length}`);
    console.log(`Embedded chunks: ${embeddedChunks.length}`);

    if (chunks.length > 0) {
      console.log("\nChunk details:");

      for (const chunk of chunks) {
        console.log({
          chunkIndex: chunk.chunkIndex,
          status: chunk.status,
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
          embeddingModel: chunk.embeddingModel,
          dimensions: chunk.embeddingDimensions,
        });
      }
    }

    console.log("");
  }

  console.log("========== SUMMARY ==========");
  console.log(`Documents: ${sources.length}`);
  console.log(`Total chunks: ${totalChunks}`);
  console.log(`Embedded chunks: ${totalEmbeddedChunks}`);
  console.log(
    `All documents indexed: ${
      sources.length === 3 &&
      sources.every((source) => source.processingStatus === "indexed")
        ? "Yes"
        : "No"
    }`,
  );

  console.log("\nInspection completed.");
}

inspectEvaluationChunks()
  .catch((error) => {
    console.error("Inspection failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
