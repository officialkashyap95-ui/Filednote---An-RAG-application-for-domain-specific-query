import type {
  RAGAnswerClaim,
  RAGAnswerStatus,
  StructuredRAGResponse,
} from "./rag-response.types.js";

/**
 * Raised only when the model output is genuinely unusable (not JSON, or it
 * produced claims but none of them could be salvaged). This is the ONLY
 * condition that justifies spending another generation call.
 */
export class StructuredResponseValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "StructuredResponseValidationError";
  }
}

/** A claim as the model wrote it. citationIds may be empty (uncited). */
export interface DraftClaim {
  text: string;
  citationIds: string[];
}

export interface DraftResponse {
  /** What the model said its status was; advisory only. */
  statusHint: RAGAnswerStatus | null;
  claims: DraftClaim[];
  missingInformation: string[];

  /** Human-readable list of automatic repairs, for logs and diagnostics. */
  repairs: string[];
}

export const GENERIC_PARTIAL_MESSAGE =
  "Some requested details are not covered by the supplied sources.";

export const GENERIC_UNVERIFIED_MESSAGE =
  "Some statements could not be verified against the retrieved passages and were left out.";

export const GENERIC_MISSING_MESSAGE =
  "The supplied sources do not contain information that answers this question.";

function isRecord(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && !Array.isArray(value)
  );
}

/**
 * Pulls a JSON object out of model output, tolerating Markdown fences and
 * stray text before/after the object.
 */
export function extractJsonObject(rawText: string): unknown {
  const trimmed = rawText.trim();

  const candidates: string[] = [trimmed];

  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced?.[1] !== undefined) {
    candidates.push(fenced[1].trim());
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1));
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // try the next candidate
    }
  }

  throw new StructuredResponseValidationError(
    "The LLM returned invalid JSON.",
  );
}

/** Accepts "C1", "c1", "[C1]", "C1." and 1 -> "C1"; returns null otherwise. */
export function normalizeCitationId(value: unknown): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) {
    return `C${value}`;
  }

  if (typeof value !== "string") {
    return null;
  }

  const match = value.match(/\bC\s*(\d+)\b/i);

  return match?.[1] !== undefined
    ? `C${Number.parseInt(match[1], 10)}`
    : null;
}

/**
 * Parses and REPAIRS the model's JSON instead of rejecting it for cosmetic
 * inconsistencies. Strictness here was a major source of wasted second
 * generation calls and of good answers being thrown away.
 *
 * Repairs (all logged in `repairs`):
 *  - extra/missing top-level keys are ignored/defaulted
 *  - citation IDs are normalised, de-duplicated and unknown IDs removed
 *  - a single string citationId is accepted
 *  - duplicate claims are merged
 */
export function parseDraftResponse(
  rawText: string,
  availableCitationIds: Iterable<string>,
): DraftResponse {
  const parsed = extractJsonObject(rawText);

  if (!isRecord(parsed)) {
    throw new StructuredResponseValidationError(
      "The LLM response must be a JSON object.",
    );
  }

  const known = new Set(availableCitationIds);
  const repairs: string[] = [];

  const rawStatus = parsed.status;
  const statusHint: RAGAnswerStatus | null =
    rawStatus === "answered" ||
    rawStatus === "partially_answered" ||
    rawStatus === "insufficient_evidence"
      ? rawStatus
      : null;

  if (statusHint === null) {
    repairs.push("status was missing or invalid");
  }

  const rawClaims = Array.isArray(parsed.claims) ? parsed.claims : [];

  if (!Array.isArray(parsed.claims)) {
    repairs.push("claims was not an array");
  }

  const claims: DraftClaim[] = [];
  const seenTexts = new Set<string>();
  let unusableClaims = 0;

  for (const rawClaim of rawClaims) {
    const text =
      isRecord(rawClaim) && typeof rawClaim.text === "string"
        ? rawClaim.text.trim()
        : "";

    if (!text) {
      unusableClaims++;
      continue;
    }

    const rawIds = isRecord(rawClaim)
      ? Array.isArray(rawClaim.citationIds)
        ? rawClaim.citationIds
        : rawClaim.citationIds !== undefined
          ? [rawClaim.citationIds]
          : []
      : [];

    const citationIds: string[] = [];

    for (const rawId of rawIds) {
      const id = normalizeCitationId(rawId);

      if (id === null || !known.has(id)) {
        repairs.push(`removed unknown citation ${JSON.stringify(rawId)}`);
        continue;
      }

      if (!citationIds.includes(id)) {
        citationIds.push(id);
      }
    }

    const key = text.toLowerCase();

    if (seenTexts.has(key)) {
      repairs.push("merged a duplicate claim");
      continue;
    }

    seenTexts.add(key);
    claims.push({ text, citationIds });
  }

  if (rawClaims.length > 0 && claims.length === 0) {
    throw new StructuredResponseValidationError(
      `The LLM returned ${rawClaims.length} claim(s) but none contained usable text (${unusableClaims} unusable).`,
    );
  }

  const rawMissing = Array.isArray(parsed.missingInformation)
    ? parsed.missingInformation
    : [];

  const missingInformation = [
    ...new Set(
      rawMissing
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];

  return { statusHint, claims, missingInformation, repairs };
}

/**
 * Derives the final status from what the response actually contains, so the
 * model's own (often inconsistent) status label can never invalidate an
 * otherwise good answer.
 */
export function finalizeResponse(
  claims: RAGAnswerClaim[],
  missingInformation: string[],
  statusHint: RAGAnswerStatus | null,
  extraMissing: string[] = [],
): StructuredRAGResponse {
  const missing = [...new Set([...missingInformation, ...extraMissing])];

  if (claims.length === 0) {
    return {
      status: "insufficient_evidence",
      claims: [],
      missingInformation:
        missing.length > 0 ? missing : [GENERIC_MISSING_MESSAGE],
    };
  }

  if (missing.length > 0) {
    return {
      status: "partially_answered",
      claims,
      missingInformation: missing,
    };
  }

  if (statusHint === "partially_answered") {
    return {
      status: "partially_answered",
      claims,
      missingInformation: [GENERIC_PARTIAL_MESSAGE],
    };
  }

  return { status: "answered", claims, missingInformation: [] };
}
