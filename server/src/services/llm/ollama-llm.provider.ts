
import type {
  GenerateTextInput,
  GenerateTextResult,
  LLMProvider,
} from "./llm.types.js";

const OLLAMA_BASE_URL = (
  process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434"
).replace(/\/+$/, "");

const OLLAMA_CHAT_MODEL =
  process.env.OLLAMA_CHAT_MODEL || "qwen3:4b";

const REQUEST_TIMEOUT_MS = Number.parseInt(
  process.env.OLLAMA_REQUEST_TIMEOUT_MS || "240000",
  10,
);

if (
  !Number.isInteger(REQUEST_TIMEOUT_MS) ||
  REQUEST_TIMEOUT_MS < 30_000
) {
  throw new Error(
    "OLLAMA_REQUEST_TIMEOUT_MS must be an integer of at least 30000.",
  );
}

/**
 * Keep the chat model resident between requests. Must match the keep-alive
 * used for the embedding model so the two do not evict each other.
 */
const OLLAMA_KEEP_ALIVE = process.env.OLLAMA_KEEP_ALIVE || "30m";

const LOG_TIMINGS = process.env.RAG_DEBUG_TIMINGS === "1";

const DEFAULT_MAX_TOKENS = 384;
const DEFAULT_CONTEXT_WINDOW = 8192;

const configuredContextWindow = Number.parseInt(
  process.env.OLLAMA_NUM_CTX ||
    String(DEFAULT_CONTEXT_WINDOW),
  10,
);

if (
  !Number.isInteger(configuredContextWindow) ||
  configuredContextWindow < 4096
) {
  throw new Error(
    "OLLAMA_NUM_CTX must be an integer of at least 4096.",
  );
}

const OLLAMA_NUM_CTX = configuredContextWindow;

interface OllamaChatResponse {
  model?: string;

  message?: {
    role?: string;
    content?: string;
    thinking?: string;
  };

  prompt_eval_count?: number;
  eval_count?: number;
  total_duration?: number;
  load_duration?: number;
  prompt_eval_duration?: number;
  eval_duration?: number;
  done?: boolean;
  done_reason?: string;
}

class OllamaLLMProvider implements LLMProvider {
  async generateText(
    input: GenerateTextInput,
  ): Promise<GenerateTextResult> {
    const systemPrompt = input.systemPrompt.trim();
    const userPrompt = input.userPrompt.trim();

    if (!systemPrompt || !userPrompt) {
      throw new Error(
        "System prompt and user prompt are required.",
      );
    }

    const requestBody = {
      model: OLLAMA_CHAT_MODEL,

      stream: false,

      keep_alive: OLLAMA_KEEP_ALIVE,

      think: false,

      ...(input.responseFormat !== undefined
        ? { format: input.responseFormat }
        : {}),

      messages: [
        {
          role: "system",
          content: systemPrompt,
        },
        {
          role: "user",
          content: userPrompt,
        },
      ],

      options: {
        temperature: input.temperature ?? 0.1,

        num_predict:
          input.maxTokens ?? DEFAULT_MAX_TOKENS,

        // Important: prevent long RAG prompts from
        // exceeding Ollama's default 4096-token context.
        num_ctx: OLLAMA_NUM_CTX,
      },
    };

    let response: Response;

    try {
      response = await fetch(
        `${OLLAMA_BASE_URL}/api/chat`,
        {
          method: "POST",

          headers: {
            "Content-Type": "application/json",
          },

          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),

          body: JSON.stringify(requestBody),
        },
      );
    } catch (error) {
      if (
        error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError")
      ) {
        throw new Error(
          `Ollama request timed out after ${REQUEST_TIMEOUT_MS}ms ` +
          `(model: ${OLLAMA_CHAT_MODEL}, context: ${OLLAMA_NUM_CTX}). ` +
          "The request may be too large or the local model may be under load.",
        );
      }

      throw error;
    }

    if (!response.ok) {
      const errorBody = await response.text();

      console.error(
        "Ollama HTTP error:",
        errorBody,
      );

      throw new Error(
        `Ollama request failed with status ${response.status}.`,
      );
    }

    const result =
      (await response.json()) as OllamaChatResponse;

    const generatedText =
      result.message?.content?.trim();

    if (!generatedText) {
      console.error(
        "Ollama returned no message content:",
        {
          model: result.model,
          done: result.done,
          doneReason: result.done_reason,
          promptTokens: result.prompt_eval_count,
          completionTokens: result.eval_count,
        },
      );

      throw new Error(
        "Ollama returned no response content.",
      );
    }

    if (result.done_reason === "length") {
      console.warn(
        "Ollama reached its generation token limit. " +
        "The response may be incomplete.",
      );
    }

    if (LOG_TIMINGS) {
      const ms = (ns?: number) =>
        ns === undefined ? "n/a" : `${Math.round(ns / 1e6)}ms`;

      console.info(
        `[ollama] model=${result.model} ` +
        `prompt_tokens=${result.prompt_eval_count ?? "n/a"} ` +
        `prompt_eval=${ms(result.prompt_eval_duration)} ` +
        `gen_tokens=${result.eval_count ?? "n/a"} ` +
        `gen=${ms(result.eval_duration)} ` +
        `load=${ms(result.load_duration)} ` +
        `total=${ms(result.total_duration)}`,
      );
    }

    return {
      text: generatedText,

      model: result.model || OLLAMA_CHAT_MODEL,

      doneReason: result.done_reason ?? null,

      loadDurationNs: result.load_duration ?? null,

      promptEvalDurationNs: result.prompt_eval_duration ?? null,

      evalDurationNs: result.eval_duration ?? null,

      promptTokens:
        result.prompt_eval_count ?? null,

      completionTokens:
        result.eval_count ?? null,

      totalDurationNs:
        result.total_duration ?? null,
    };
  }
}

export const ollamaLLMProvider =
  new OllamaLLMProvider();
