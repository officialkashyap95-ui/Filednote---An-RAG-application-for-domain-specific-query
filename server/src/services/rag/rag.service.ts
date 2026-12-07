import { performance } from "node:perf_hooks";

import {
  retrieveRelevantChunks,
  type RetrieveChunksInput,
} from "../vector-search/vector-search.service.js";

import {
  buildGroundedPrompt,
  INSUFFICIENT_EVIDENCE_RESPONSE,
} from "./prompt-construction.service.js";

import type {
  CitationReference,
  EvidencePassage,
} from "./prompt-construction.service.js";

import type {
  LLMUsageMetrics,
  RAGAnswerClaim,
  StructuredRAGResponse,
} from "./rag-response.types.js";

import { ollamaLLMProvider } from "../llm/ollama-llm.provider.js";
import type { GenerateTextResult } from "../llm/llm.types.js";

import {
  finalizeResponse,
  GENERIC_UNVERIFIED_MESSAGE,
  parseDraftResponse,
  StructuredResponseValidationError,
  type DraftResponse,
} from "./structured-response.js";

import {
  assessGrounding,
  findBestPassage,
  STRONG_SUPPORT_THRESHOLD,
  type GroundingLevel,
} from "./claim-grounding.js";

import {
  parseRAGAuditResponse,
  verifyAllClaimsAndCoverage,
  verifyWeakClaims,
} from "./claim-verification.js";

// Kept for backwards compatibility with existing imports and tests.
export { parseRAGAuditResponse };

/**
 * How generated claims are checked before they reach the user.
 *
 *  - heuristic: deterministic grounding only. No extra LLM call.
 *  - selective: (default) deterministic grounding first; one small LLM call
 *               ONLY for claims it could not clear, against ONLY the passages
 *               they cite. Skipped entirely for well-grounded answers.
 *  - full:      legacy behaviour. A second LLM call audits every claim and
 *               question coverage against ALL passages.
 */
export type VerificationMode = "heuristic" | "selective" | "full";

const DEFAULT_VERIFICATION_MODE: VerificationMode = "selective";

export function resolveVerificationMode(
  value: string | undefined = process.env.RAG_VERIFICATION_MODE,
): VerificationMode {
  const normalized = value?.trim().toLowerCase();

  if (!normalized) {
    return DEFAULT_VERIFICATION_MODE;
  }

  if (
    normalized === "heuristic" ||
    normalized === "selective" ||
    normalized === "full"
  ) {
    return normalized;
  }

  throw new Error(
    `RAG_VERIFICATION_MODE must be "heuristic", "selective" or "full" (received "${value}").`,
  );
}

export interface GenerateRAGAnswerInput {
  userId: string;
  notebookId: string;
  question: string;
  sourceIds?: string[];
  limit?: number;
  includeRetrievalDetails?: boolean;

  /** Overrides RAG_VERIFICATION_MODE for this call (useful for A/B evals). */
  verificationMode?: VerificationMode;
}

export interface RetrievalDiagnostic {
  chunkId: string;
  sourceId: string;
  chunkIndex: number;
  score: number;
  vectorRank?: number;
  lexicalRank?: number | null;
  hybridScore?: number;
  pageStart: number | null;
  pageEnd: number | null;
}

export interface RAGPipelineDiagnostics {
  verificationMode: VerificationMode;

  /** Total LLM calls made for this answer (generation + verification). */
  llmCalls: number;

  /** 1 normally; 2 only if the first output was unusable. */
  generationAttempts: number;

  /** Claims the deterministic check could not clear on its own. */
  weakClaims: number;

  /** Claims removed because they were ungrounded or judged unsupported. */
  droppedClaims: number;

  /** True if the LLM verifier failed and the heuristic result was used. */
  verifierDegraded: boolean;

  /** Automatic repairs made to the model's output instead of retrying. */
  repairs: string[];
}

export interface GenerateRAGAnswerResult {
  answer: string;
  structuredResponse: StructuredRAGResponse;
  citations: CitationReference[];
  model: string | null;
  usage: (LLMUsageMetrics & {
    generation: LLMUsageMetrics;
    verification: LLMUsageMetrics | null;
  }) | null;
  retrievedChunks: number;
  insufficientEvidence: boolean;
  retrievalDetails?: RetrievalDiagnostic[];
  timingsMs: {
    retrieval: number;
    generation: number;
    verification: number;
    total: number;
  };
  diagnostics: RAGPipelineDiagnostics;
}

/**
 * JSON Schema for the initial RAG answer.
 */
const STRUCTURED_RAG_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "object",

  properties: {
    status: {
      type: "string",
      enum: [
        "answered",
        "partially_answered",
        "insufficient_evidence",
      ],
    },

    claims: {
      type: "array",

      items: {
        type: "object",

        properties: {
          text: {
            type: "string",
            minLength: 1,
          },

          citationIds: {
            type: "array",

            items: {
              type: "string",
            },

            minItems: 1,
          },
        },

        required: ["text", "citationIds"],

        additionalProperties: false,
      },
    },

    missingInformation: {
      type: "array",

      items: {
        type: "string",
      },
    },
  },

  required: ["status", "claims", "missingInformation"],

  additionalProperties: false,
};

const GENERATION_MAX_TOKENS = 1024;
const TRUNCATION_RETRY_MAX_TOKENS = 1536;

const RETRY_NOTE = `
IMPORTANT: Your previous response could not be used. Return exactly one valid
JSON object with the keys status, claims and missingInformation. Every claim
must have text and citationIds, using only citation IDs that appear in the
passages above. Do not add Markdown or explanations.
`.trim();

function addUsage(
  total: LLMUsageMetrics,
  result: GenerateTextResult,
): LLMUsageMetrics {
  const add = (a: number | null, b: number | null) =>
    a === null && b === null ? null : (a ?? 0) + (b ?? 0);

  return {
    promptTokens: add(total.promptTokens, result.promptTokens),
    completionTokens: add(total.completionTokens, result.completionTokens),
    totalDurationNs: add(total.totalDurationNs, result.totalDurationNs),
  };
}

/**
 * Generates the structured answer with a SINGLE model call in the normal
 * case.
 *
 * Output is repaired rather than rejected for cosmetic problems (see
 * parseDraftResponse), so the second attempt only happens when the first
 * output is genuinely unusable: invalid JSON or claims with no text. The
 * retry note goes at the END of the prompt so the evidence prefix can still
 * be served from Ollama's prompt cache.
 */
async function generateDraftResponse(
  systemPrompt: string,
  userPrompt: string,
  availableCitationIds: string[],
): Promise<{
  lastResult: GenerateTextResult;
  usage: LLMUsageMetrics;
  draft: DraftResponse;
  attempts: number;
}> {
  let lastError: unknown;
  let maxTokens = GENERATION_MAX_TOKENS;

  let usage: LLMUsageMetrics = {
    promptTokens: null,
    completionTokens: null,
    totalDurationNs: null,
  };

  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await ollamaLLMProvider.generateText({
      systemPrompt,
      userPrompt:
        attempt === 1 ? userPrompt : `${userPrompt}\n\n${RETRY_NOTE}`,
      temperature: attempt === 1 ? 0.1 : 0,
      maxTokens,
      responseFormat: STRUCTURED_RAG_RESPONSE_SCHEMA,
    });

    usage = addUsage(usage, result);

    try {
      const draft = parseDraftResponse(result.text, availableCitationIds);

      if (draft.repairs.length > 0) {
        console.warn(
          "Structured RAG response was repaired instead of retried:",
          draft.repairs.join("; "),
        );
      }

      return { lastResult: result, usage, draft, attempts: attempt };
    } catch (error) {
      lastError = error;

      console.error(
        `Structured RAG response unusable (attempt ${attempt}/2):`,
        error instanceof Error ? error.message : error,
      );

      // Truncated JSON is the usual cause of "invalid JSON": give the retry
      // more room instead of repeating the same failure.
      if (result.doneReason === "length") {
        maxTokens = TRUNCATION_RETRY_MAX_TOKENS;
      }
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new StructuredResponseValidationError(
        "The model failed to produce a valid structured response.",
      );
}

interface GroundedClaim {
  claim: RAGAnswerClaim;
  level: Exclude<GroundingLevel, "none">;
}

/**
 * Deterministic grounding pass (milliseconds, no LLM).
 *
 *  - An uncited claim is attached to the passage that best supports it, or
 *    dropped if none does.
 *  - A claim whose cited passages do not support it is re-cited to the
 *    passage that does, or dropped if none does.
 *  - Everything else is kept and labelled strong or weak.
 */
export function groundDraftClaims(
  draft: DraftResponse,
  passages: readonly EvidencePassage[],
): { grounded: GroundedClaim[]; dropped: number } {
  const textById = new Map(
    passages.map((passage) => [passage.citationId, passage.text]),
  );

  const grounded: GroundedClaim[] = [];
  let dropped = 0;

  function recite(
    text: string,
  ): GroundedClaim | null {
    const best = findBestPassage(text, passages);

    if (
      best !== null &&
      best.assessment.level !== "none" &&
      best.assessment.score >= STRONG_SUPPORT_THRESHOLD
    ) {
      return {
        claim: { text, citationIds: [best.citationId] },
        level: best.assessment.level,
      };
    }

    return null;
  }

  for (const claim of draft.claims) {
    if (claim.citationIds.length === 0) {
      const repaired = recite(claim.text);

      if (repaired) {
        grounded.push(repaired);
      } else {
        dropped++;
      }

      continue;
    }

    const citedTexts = claim.citationIds
      .map((id) => textById.get(id))
      .filter((text): text is string => text !== undefined);

    const assessment = assessGrounding(claim.text, citedTexts);

    if (assessment.level === "none") {
      const repaired = recite(claim.text);

      if (repaired) {
        grounded.push(repaired);
      } else {
        dropped++;
      }

      continue;
    }

    grounded.push({
      claim: { text: claim.text, citationIds: claim.citationIds },
      level: assessment.level,
    });
  }

  return { grounded, dropped };
}

/**
 * Build the final user-facing answer from verified claims only.
 */
function buildDisplayAnswer(
  response: StructuredRAGResponse,
): string {
  if (response.status === "insufficient_evidence") {
    return INSUFFICIENT_EVIDENCE_RESPONSE;
  }

  const claimText = response.claims
    .map((claim) => {
      const citations = claim.citationIds
        .map((citationId) => `[${citationId}]`)
        .join(" ");

      return `${claim.text} ${citations}`;
    })
    .join("\n\n");

  if (response.status === "answered") {
    return claimText;
  }

  const missingText = response.missingInformation
    .map((item) => `- ${item}`)
    .join("\n");

  return [
    claimText,
    "",
    "Information not established by the retrieved sources:",
    missingText,
  ].join("\n");
}

/**
 * Return citation metadata only for citations
 * used by the final verified claims.
 */
function selectUsedCitations(
  response: StructuredRAGResponse,
  availableCitations: CitationReference[],
): CitationReference[] {
  const usedCitationIds = new Set(
    response.claims.flatMap(
      (claim) => claim.citationIds,
    ),
  );

  return availableCitations.filter(
    (citation) =>
      usedCitationIds.has(citation.citationId),
  );
}

/**
 * Main RAG answer generation pipeline.
 */
export async function generateRAGAnswer(
  input: GenerateRAGAnswerInput,
): Promise<GenerateRAGAnswerResult> {
  const question = input.question?.trim();

  if (!question) {
    throw new Error("A question is required.");
  }

  const verificationMode =
    input.verificationMode ?? resolveVerificationMode();

  const pipelineStartedAt = performance.now();

  // 1. Retrieve relevant chunks with ownership filters.
  const retrievalInput: RetrieveChunksInput = {
    userId: input.userId,
    notebookId: input.notebookId,
    question,

    ...(input.sourceIds !== undefined
      ? { sourceIds: input.sourceIds }
      : {}),

    ...(input.limit !== undefined
      ? { limit: input.limit }
      : {}),
  };

  const retrievalStartedAt = performance.now();

  const retrievedChunks =
    await retrieveRelevantChunks(retrievalInput);

  const retrievalMs = performance.now() - retrievalStartedAt;

  // 2. Prepare optional retrieval diagnostics.
  const retrievalDetails: RetrievalDiagnostic[] | undefined =
    input.includeRetrievalDetails
      ? retrievedChunks.map((chunk) => ({
          chunkId: chunk._id.toString(),
          sourceId: chunk.sourceId.toString(),
          chunkIndex: chunk.chunkIndex,
          score: chunk.score,
          ...(chunk.vectorRank !== undefined
            ? { vectorRank: chunk.vectorRank }
            : {}),
          ...(chunk.lexicalRank !== undefined
            ? { lexicalRank: chunk.lexicalRank }
            : {}),
          ...(chunk.hybridScore !== undefined
            ? { hybridScore: chunk.hybridScore }
            : {}),
          pageStart: chunk.pageStart,
          pageEnd: chunk.pageEnd,
        }))
      : undefined;

  const baseDiagnostics: RAGPipelineDiagnostics = {
    verificationMode,
    llmCalls: 0,
    generationAttempts: 0,
    weakClaims: 0,
    droppedClaims: 0,
    verifierDegraded: false,
    repairs: [],
  };

  // 3. Handle an empty retrieval result.
  if (retrievedChunks.length === 0) {
    return {
      answer: INSUFFICIENT_EVIDENCE_RESPONSE,

      structuredResponse: {
        status: "insufficient_evidence",
        claims: [],
        missingInformation: [
          "No relevant information was retrieved from the selected sources.",
        ],
      },

      citations: [],
      model: null,
      usage: null,
      retrievedChunks: 0,
      insufficientEvidence: true,
      timingsMs: {
        retrieval: retrievalMs,
        generation: 0,
        verification: 0,
        total: performance.now() - pipelineStartedAt,
      },
      diagnostics: baseDiagnostics,

      ...(input.includeRetrievalDetails
        ? { retrievalDetails: [] }
        : {}),
    };
  }

  // 4. Construct the grounded prompt and trusted citation map.
  const groundedPrompt = buildGroundedPrompt({
    question,
    chunks: retrievedChunks,
  });

  // 5. Generate the structured response (one LLM call in the normal case).
  const generationStartedAt = performance.now();

  const generation = await generateDraftResponse(
    groundedPrompt.systemPrompt,
    groundedPrompt.userPrompt,
    groundedPrompt.citationReferences.map(
      (citation) => citation.citationId,
    ),
  );

  const generationMs = performance.now() - generationStartedAt;
  const draft = generation.draft;

  // 6. Verify.
  const verificationStartedAt = performance.now();

  let structuredResponse: StructuredRAGResponse;
  let verificationUsage: LLMUsageMetrics | null = null;
  let verifierCalls = 0;
  let verifierDegraded = false;
  let weakClaims = 0;
  let droppedClaims = 0;

  if (verificationMode === "full") {
    // Legacy: one more call auditing every claim and coverage against all
    // passages. Claims without a valid citation cannot be audited.
    const citedClaims = draft.claims.filter(
      (claim) => claim.citationIds.length > 0,
    );

    droppedClaims = draft.claims.length - citedClaims.length;

    const preliminary = finalizeResponse(
      citedClaims,
      draft.missingInformation,
      draft.statusHint,
    );

    if (preliminary.status !== "insufficient_evidence") {
      verifierCalls = 1;
    }

    const verification = await verifyAllClaimsAndCoverage(
      preliminary,
      groundedPrompt.passages,
      question,
    );

    structuredResponse = verification.structuredResponse;
    verificationUsage = verification.usage;
  } else {
    const { grounded, dropped } = groundDraftClaims(
      draft,
      groundedPrompt.passages,
    );

    droppedClaims = dropped;

    let keptClaims = grounded;

    const weak = grounded
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => item.level === "weak");

    weakClaims = weak.length;

    if (verificationMode === "selective" && weak.length > 0) {
      try {
        verifierCalls = 1;

        const verdict = await verifyWeakClaims(
          weak.map(({ item, index }) => ({
            claimIndex: index,
            text: item.claim.text,
            citationIds: item.claim.citationIds,
          })),
          groundedPrompt.passages,
        );

        verificationUsage = verdict.usage;

        keptClaims = grounded.filter(
          (_item, index) => !verdict.unsupported.has(index),
        );

        droppedClaims += verdict.unsupported.size;
      } catch (error) {
        // An unavailable or confused verifier must not turn a grounded
        // answer into an error. Fall back to the deterministic result.
        verifierDegraded = true;

        console.error(
          "Claim verifier failed; using deterministic grounding result:",
          error instanceof Error ? error.message : error,
        );
      }
    }

    structuredResponse = finalizeResponse(
      keptClaims.map((item) => item.claim),
      draft.missingInformation,
      draft.statusHint,
      droppedClaims > 0 ? [GENERIC_UNVERIFIED_MESSAGE] : [],
    );
  }

  const verificationMs = performance.now() - verificationStartedAt;

  // 7. Build the display answer from verified claims only.
  const answer = buildDisplayAnswer(structuredResponse);

  // 8. Select citation metadata only for verified claims.
  const citations = selectUsedCitations(
    structuredResponse,
    groundedPrompt.citationReferences,
  );

  // 9. Return the final response.
  const generationUsage = generation.usage;

  const sum = (a: number | null, b: number | null | undefined) =>
    a === null ? (b ?? null) : a + (b ?? 0);

  return {
    answer,
    structuredResponse,
    citations,
    model: generation.lastResult.model,

    usage: {
      promptTokens: sum(
        generationUsage.promptTokens,
        verificationUsage?.promptTokens,
      ),

      completionTokens: sum(
        generationUsage.completionTokens,
        verificationUsage?.completionTokens,
      ),

      totalDurationNs: sum(
        generationUsage.totalDurationNs,
        verificationUsage?.totalDurationNs,
      ),

      generation: generationUsage,

      verification: verificationUsage,
    },

    retrievedChunks: retrievedChunks.length,

    insufficientEvidence:
      structuredResponse.status === "insufficient_evidence",

    timingsMs: {
      retrieval: retrievalMs,
      generation: generationMs,
      verification: verificationMs,
      total: performance.now() - pipelineStartedAt,
    },

    diagnostics: {
      verificationMode,
      llmCalls: generation.attempts + verifierCalls,
      generationAttempts: generation.attempts,
      weakClaims,
      droppedClaims,
      verifierDegraded,
      repairs: draft.repairs,
    },

    ...(input.includeRetrievalDetails
      ? { retrievalDetails }
      : {}),
  };
}
