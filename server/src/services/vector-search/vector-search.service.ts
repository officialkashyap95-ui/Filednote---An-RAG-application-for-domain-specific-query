
import mongoose from "mongoose";

import { Chunk } from "../../modules/chunks/chunk.model.js";
import { embedTexts } from "../embeddings/embedding.service.js";
import { rerankChunksWithBM25 } from "./hybrid-reranking.js";

const VECTOR_INDEX_NAME = "vector_index";
const DEFAULT_RESULT_LIMIT = 5;
const MAX_RESULT_LIMIT = 20;
const CANDIDATE_MULTIPLIER = 4;
const MIN_CANDIDATE_LIMIT = 20;
const MAX_CANDIDATE_LIMIT = 80;

export interface RetrieveChunksInput {
  userId: string;
  notebookId: string;
  question: string;
  sourceIds?: string[];
  limit?: number;
}

export interface RetrievedChunk {
  _id: mongoose.Types.ObjectId;
  text: string;
  sourceId: mongoose.Types.ObjectId;
  chunkIndex: number;
  pageStart: number | null;
  pageEnd: number | null;
  section: string | null;
  embeddingModel: string | null;
  embeddingVersion: string | null;
  score: number;
  vectorRank?: number;
  lexicalRank?: number | null;
  hybridScore?: number;
}

export async function retrieveRelevantChunks(
  input: RetrieveChunksInput,
): Promise<RetrievedChunk[]> {
  const {
    userId,
    notebookId,
    question,
    sourceIds,
    limit = DEFAULT_RESULT_LIMIT,
  } = input;

  // 1. Validate identifiers.
  if (!mongoose.isValidObjectId(userId)) {
    throw new Error("Invalid user ID.");
  }

  if (!mongoose.isValidObjectId(notebookId)) {
    throw new Error("Invalid notebook ID.");
  }

  // 2. Validate the question.
  if (
    typeof question !== "string" ||
    !question.trim() ||
    question.length > 4000
  ) {
    throw new Error("Question must contain 1–4000 characters.");
  }

  // 3. Validate result limit.
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > MAX_RESULT_LIMIT
  ) {
    throw new Error(
      `Result limit must be between 1 and ${MAX_RESULT_LIMIT}.`,
    );
  }

  // 4. Validate optional source filters.
  if (sourceIds !== undefined) {
    if (
      !Array.isArray(sourceIds) ||
      sourceIds.length === 0 ||
      sourceIds.some((id) => !mongoose.isValidObjectId(id))
    ) {
      throw new Error("Invalid source ID filter.");
    }
  }

  // 5. Generate an embedding for the question.
  const embeddingResult = await embedTexts([question.trim()]);

  const queryVector = embeddingResult.embeddings[0];

  if (
    !queryVector ||
    queryVector.length !== embeddingResult.dimensions
  ) {
    throw new Error("Question embedding is invalid.");
  }

  // 6. Build mandatory tenant and notebook filters.
  const filter: Record<string, unknown> = {
    userId: {
      $eq: new mongoose.Types.ObjectId(userId),
    },
    notebookId: {
      $eq: new mongoose.Types.ObjectId(notebookId),
    },
  };

  // Restrict search to selected sources when provided.
  if (sourceIds !== undefined) {
    filter.sourceId = {
      $in: sourceIds.map(
        (id) => new mongoose.Types.ObjectId(id),
      ),
    };
  }

  // 7. Retrieve a wider semantic candidate pool. A wider pool gives
  // lexical reranking a chance to recover exact technical terms and
  // relevant passages that were not in the first five vector results.
  const candidateLimit = Math.min(
    MAX_CANDIDATE_LIMIT,
    Math.max(MIN_CANDIDATE_LIMIT, limit * CANDIDATE_MULTIPLIER),
  );
  const numCandidates = Math.max(200, candidateLimit * 20);

  const candidates = await Chunk.aggregate<RetrievedChunk>([
    {
      $vectorSearch: {
        index: VECTOR_INDEX_NAME,
        path: "embedding",
        queryVector,
        numCandidates,
        limit: candidateLimit,
        filter,
      },
    },
    {
      $project: {
        _id: 1,
        text: 1,
        sourceId: 1,
        chunkIndex: 1,
        pageStart: 1,
        pageEnd: 1,
        section: 1,
        embeddingModel: 1,
        embeddingVersion: 1,
        score: {
          $meta: "vectorSearchScore",
        },
      },
    },
  ]);

  // 8. Fuse vector similarity rank with BM25 lexical rank.
  // The vector search supplies semantic candidates; a slightly stronger
  // lexical rank helps exact technical terms rise within that candidate set.
  const reranked = rerankChunksWithBM25(question, candidates);

  return reranked
    .slice(0, limit)
    .map(({ chunk, vectorRank, lexicalRank, hybridScore }) => ({
      ...chunk,
      vectorRank,
      lexicalRank,
      hybridScore,
    }));
}
