
import mongoose from "mongoose";

import { Chunk } from "./chunk.model.js";
import type { GeneratedChunk } from "./chunking.service.js";

import { Source } from "../sources/source.model.js";

import { embedTexts } from "../../services/embeddings/embedding.service.js";

const EMBEDDING_VERSION = "1";

export interface PersistChunksInput {
  userId: string;
  notebookId: string;
  sourceId: string;
}

/**
 * Generates embeddings and persists document chunks.
 *
 * Uses sourceId + chunkIndex as the stable identity
 * so retries update existing chunks instead of duplicating them.
 */
export async function persistEmbeddedChunks(
  input: PersistChunksInput & { chunks: GeneratedChunk[] },
): Promise<{
  chunkCount: number;
  embeddingModel: string;
  embeddingDimensions: number;
}> {
  const { userId, notebookId, sourceId, chunks } = input;

  // 1. Validate MongoDB identifiers.
  for (const [name, value] of Object.entries({
    userId,
    notebookId,
    sourceId,
  })) {
    if (!mongoose.isValidObjectId(value)) {
      throw new Error(`Invalid ${name}.`);
    }
  }

  // 2. Verify that the source belongs to this user and notebook.
  const source = await Source.findOne({
    _id: sourceId,
    userId,
    notebookId,
  })
    .select("_id")
    .lean();

  if (!source) {
    throw new Error(
      "Source not found or does not belong to this user and notebook.",
    );
  }

  // 3. Validate chunks.
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new Error("Cannot persist an empty chunk collection.");
  }

  for (let i = 0; i < chunks.length; i++) {
    if (chunks[i].chunkIndex !== i) {
      throw new Error(
        "Chunk indexes must be sequential and start at zero.",
      );
    }

    if (!chunks[i].text.trim()) {
      throw new Error(`Chunk ${i} contains empty text.`);
    }
  }

  // 4. Generate embeddings.
  const embeddingResult = await embedTexts(
    chunks.map((chunk) => chunk.text),
  );

  if (embeddingResult.embeddings.length !== chunks.length) {
    throw new Error(
      "Embedding count does not match chunk count.",
    );
  }

  // 5. Build ownership-constrained upsert operations.
  const operations = chunks.map((chunk, index) => ({
    updateOne: {
      filter: {
        sourceId,
        userId,
        notebookId,
        chunkIndex: chunk.chunkIndex,
      },

      update: {
        $set: {
          userId,
          notebookId,
          sourceId,

          chunkIndex: chunk.chunkIndex,
          text: chunk.text,

          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,

          section: chunk.section,

          charStart: chunk.charStart,
          charEnd: chunk.charEnd,

          tokenStart: chunk.tokenStart,
          tokenEnd: chunk.tokenEnd,

          embedding: embeddingResult.embeddings[index],
          embeddingModel: embeddingResult.model,
          embeddingDimensions: embeddingResult.dimensions,
          embeddingVersion: EMBEDDING_VERSION,

          status: "embedded",
        },
      },

      upsert: true,
    },
  }));

  // 6. Persist chunks.
  await Chunk.bulkWrite(operations, {
    ordered: true,
  });

  // 7. Remove stale chunks belonging to this source and owner.
  await Chunk.deleteMany({
    sourceId,
    userId,
    notebookId,
    chunkIndex: {
      $gte: chunks.length,
    },
  });

  return {
    chunkCount: chunks.length,
    embeddingModel: embeddingResult.model,
    embeddingDimensions: embeddingResult.dimensions,
  };
}
