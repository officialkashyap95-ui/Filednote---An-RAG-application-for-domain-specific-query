
const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_EMBEDDING_MODEL = "qwen3-embedding:0.6b";
const DEFAULT_EMBEDDING_DIMENSIONS = 1024;
const DEFAULT_BATCH_SIZE = 16;
const REQUEST_TIMEOUT_MS = 120_000;

interface OllamaEmbeddingResponse {
  model?: string;
  embeddings?: number[][];
  error?: string;
}

export interface EmbeddingResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
}

interface EmbeddingConfig {
  baseUrl: string;
  model: string;
  dimensions: number;
  batchSize: number;
}

function readPositiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 1) {
    throw new Error(`${name} must be a positive integer.`);
  }

  return parsed;
}

function getEmbeddingConfig(): EmbeddingConfig {
  const baseUrl = (
    process.env.OLLAMA_BASE_URL || DEFAULT_OLLAMA_URL
  ).replace(/\/+$/, "");

  const model =
    process.env.OLLAMA_EMBEDDING_MODEL ||
    DEFAULT_EMBEDDING_MODEL;

  const dimensions = readPositiveInteger(
    process.env.OLLAMA_EMBEDDING_DIMENSIONS,
    DEFAULT_EMBEDDING_DIMENSIONS,
    "OLLAMA_EMBEDDING_DIMENSIONS",
  );

  const batchSize = readPositiveInteger(
    process.env.OLLAMA_EMBEDDING_BATCH_SIZE,
    DEFAULT_BATCH_SIZE,
    "OLLAMA_EMBEDDING_BATCH_SIZE",
  );

  const parsedUrl = new URL(baseUrl);

  if (!["http:", "https:"].includes(parsedUrl.protocol)) {
    throw new Error("OLLAMA_BASE_URL must use HTTP or HTTPS.");
  }

  if (!model.trim()) {
    throw new Error("OLLAMA_EMBEDDING_MODEL cannot be empty.");
  }

  return {
    baseUrl,
    model,
    dimensions,
    batchSize,
  };
}

function validateInput(texts: readonly string[]): void {
  if (!Array.isArray(texts) || texts.length === 0) {
    throw new Error("At least one text is required for embedding.");
  }

  for (let i = 0; i < texts.length; i++) {
    if (typeof texts[i] !== "string" || !texts[i].trim()) {
      throw new Error(
        `Embedding input at index ${i} is empty or invalid.`,
      );
    }
  }
}

async function requestEmbeddings(
  texts: string[],
  config: EmbeddingConfig,
): Promise<number[][]> {
  const response = await fetch(
    `${config.baseUrl}/api/embed`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        model: config.model,
        input: texts,
        truncate: false,
        keep_alive: process.env.OLLAMA_KEEP_ALIVE || "30m",
      }),

      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );

  const responseText = await response.text();

  let payload: OllamaEmbeddingResponse;

  try {
    payload = JSON.parse(responseText) as OllamaEmbeddingResponse;
  } catch {
    throw new Error(
      `Ollama returned an invalid JSON response (HTTP ${response.status}).`,
    );
  }

  if (!response.ok) {
    throw new Error(
      payload.error ||
        `Ollama embedding request failed with HTTP ${response.status}.`,
    );
  }

  if (!Array.isArray(payload.embeddings)) {
    throw new Error(
      "Ollama response does not contain an embeddings array.",
    );
  }

  if (payload.embeddings.length !== texts.length) {
    throw new Error(
      `Expected ${texts.length} embeddings but received ${payload.embeddings.length}.`,
    );
  }

  for (let i = 0; i < payload.embeddings.length; i++) {
    const vector = payload.embeddings[i];

    if (!Array.isArray(vector)) {
      throw new Error(`Embedding ${i} is not a valid vector.`);
    }

    if (vector.length !== config.dimensions) {
      throw new Error(
        `Embedding ${i} has ${vector.length} dimensions; expected ${config.dimensions}.`,
      );
    }

    if (!vector.every(
      (value) => typeof value === "number" && Number.isFinite(value),
    )) {
      throw new Error(
        `Embedding ${i} contains invalid numerical values.`,
      );
    }
  }

  return payload.embeddings;
}

/**
 * Generates embeddings using the configured Ollama model.
 *
 * Processes inputs in batches to avoid sending an
 * unnecessarily large request to the local model.
 *
 * This service does not write to MongoDB.
 */
export async function embedTexts(
  texts: readonly string[],
): Promise<EmbeddingResult> {
  validateInput(texts);

  const config = getEmbeddingConfig();

  const allEmbeddings: number[][] = [];

  for (
    let start = 0;
    start < texts.length;
    start += config.batchSize
  ) {
    const batch = texts.slice(
      start,
      start + config.batchSize,
    );

    const batchEmbeddings = await requestEmbeddings(
      [...batch],
      config,
    );

    allEmbeddings.push(...batchEmbeddings);
  }

  return {
    embeddings: allEmbeddings,
    model: config.model,
    dimensions: config.dimensions,
  };
}
