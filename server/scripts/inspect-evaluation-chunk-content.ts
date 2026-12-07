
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

const notebookId = "6af060ee27f63b00de7c47ae";

const targetPattern =
  /Computer_Networks_Study_Notes|Operating_Systems_Study_Notes|Data_Structures_and_Algorithms_Study_Notes/i;

async function inspectChunkContent() {
  const mongoUrl = process.env.MONGODB_URI;

  if (!mongoUrl) {
    throw new Error("MONGODB_URI is missing.");
  }

  await mongoose.connect(mongoUrl);

  const sources = await Source.find({
    notebookId,
    originalFilename: targetPattern,
  })
    .select("_id originalFilename")
    .sort({ originalFilename: 1 })
    .lean();

  if (sources.length !== 3) {
    throw new Error(
      `Expected 3 evaluation documents, found ${sources.length}.`,
    );
  }

  console.log("\n========== CHUNK CONTENT ==========\n");

  for (const source of sources) {
    console.log("\n");
    console.log("########################################");
    console.log(`DOCUMENT: ${source.originalFilename}`);
    console.log("########################################");

    const chunks = await Chunk.find({
      sourceId: source._id,
      notebookId,
    })
      .select(
        "_id chunkIndex text pageStart pageEnd status",
      )
      .sort({ chunkIndex: 1 })
      .lean();

    for (const chunk of chunks) {
      console.log("\n----------------------------------------");
      console.log(
        `CHUNK ${chunk.chunkIndex} | ID: ${chunk._id}`,
      );
      console.log(
        `Pages: ${chunk.pageStart ?? "?"} - ${chunk.pageEnd ?? "?"}`,
      );
      console.log(`Status: ${chunk.status}`);
      console.log("----------------------------------------\n");

      console.log(chunk.text);
      console.log("\n");
    }

    console.log(
      `Total chunks in document: ${chunks.length}`,
    );
  }

  console.log("\n========== INSPECTION COMPLETE ==========");
}

inspectChunkContent()
  .catch((error) => {
    console.error("Inspection failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
