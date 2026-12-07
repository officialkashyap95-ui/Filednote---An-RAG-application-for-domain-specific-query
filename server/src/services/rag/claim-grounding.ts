import { contentTerms } from "../vector-search/hybrid-reranking.js";

/**
 * Deterministic (no LLM) check of whether a claim is grounded in passages.
 *
 * It measures how much of the claim's vocabulary, and every number in it,
 * actually appears in the cited passage text. It is intentionally a TRIAGE
 * signal and not a proof of entailment:
 *
 *  - strong: clearly grounded; accept without spending an LLM call.
 *  - weak:   ambiguous (paraphrase, or a number not found); worth an LLM look.
 *  - none:   shares almost nothing with the passages; treat as ungrounded.
 *
 * Costing milliseconds instead of ~20 s, it lets the pipeline skip the
 * second LLM call for the large majority of well-grounded answers.
 */

/** Share of claim terms found in the passages at or above which a claim is strong. */
export const STRONG_SUPPORT_THRESHOLD = 0.6;

/** Share of claim terms found in the passages below which a claim is ungrounded. */
export const NO_SUPPORT_THRESHOLD = 0.2;

/** Claims with fewer content terms than this are too short to trust a ratio. */
const MIN_TERMS_FOR_RATIO = 3;

export type GroundingLevel = "strong" | "weak" | "none";

export interface GroundingAssessment {
  /** Fraction (0..1) of the claim's content terms present in the passages. */
  score: number;
  level: GroundingLevel;
  /** Numbers in the claim that appear in none of the passages. */
  unsupportedNumbers: string[];
}

const NUMBER_PATTERN = /\d+(?:[.,]\d+)*/g;
const PURE_NUMBER = /^\d+(?:[.,]\d+)*$/;

function normalizeNumber(value: string): string {
  return value.replace(/,/g, "").replace(/[.]+$/, "");
}

/**
 * Spelled-out numbers are compared as digits, so "five" in a passage matches
 * "5" in a claim and a hallucinated "seven" is caught. "one" is deliberately
 * excluded: it is mostly a pronoun ("one of the..."), not a quantity.
 */
const NUMBER_WORDS: Record<string, string> = {
  two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7",
  eight: "8", nine: "9", ten: "10", eleven: "11", twelve: "12",
  thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16",
  seventeen: "17", eighteen: "18", nineteen: "19", twenty: "20",
  thirty: "30", forty: "40", fifty: "50", sixty: "60", seventy: "70",
  eighty: "80", ninety: "90", hundred: "100", thousand: "1000",
  million: "1000000",
};

const NUMBER_WORD_PATTERN = new RegExp(
  `\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b`,
  "gi",
);

/**
 * Very light English stemming so "routes", "routing" and "routed" all
 * compare equal. Precision is not critical: it only has to make paraphrased
 * wording line up well enough to measure overlap.
 */
export function stem(term: string): string {
  if (term.length <= 3 || /\d/.test(term)) {
    return term;
  }

  let value = term;

  if (value.endsWith("sses")) {
    value = value.slice(0, -2);
  } else if (value.endsWith("ies") && value.length > 4) {
    value = `${value.slice(0, -3)}y`;
  } else if (value.endsWith("ing") && value.length > 5) {
    value = value.slice(0, -3);
  } else if (value.endsWith("ed") && value.length > 4) {
    value = value.slice(0, -2);
  } else if (value.endsWith("s") && !value.endsWith("ss")) {
    value = value.slice(0, -1);
  }

  if (value.endsWith("e") && value.length > 3) {
    value = value.slice(0, -1);
  }

  return value;
}

function stemSet(text: string): Set<string> {
  return new Set(
    contentTerms(text)
      .filter((term) => !PURE_NUMBER.test(term))
      .map(stem),
  );
}

function numbersIn(text: string): string[] {
  const digits = (text.match(NUMBER_PATTERN) ?? []).map(normalizeNumber);

  const words = (text.match(NUMBER_WORD_PATTERN) ?? []).map(
    (word) => NUMBER_WORDS[word.toLowerCase()],
  );

  return [...digits, ...words];
}

/**
 * Assesses a claim against the combined text of its cited passages.
 * A claim may legitimately combine facts from several cited passages, so
 * coverage is measured over their union.
 */
export function assessGrounding(
  claimText: string,
  passageTexts: readonly string[],
): GroundingAssessment {
  const claimTerms = [...stemSet(claimText)];
  const passageTerms = new Set<string>();
  const passageNumbers = new Set<string>();

  for (const passage of passageTexts) {
    for (const term of stemSet(passage)) {
      passageTerms.add(term);
    }

    for (const value of numbersIn(passage)) {
      passageNumbers.add(value);
    }
  }

  const matched = claimTerms.filter((term) => passageTerms.has(term)).length;

  const score = claimTerms.length === 0 ? 1 : matched / claimTerms.length;

  const unsupportedNumbers = [
    ...new Set(numbersIn(claimText).filter((n) => !passageNumbers.has(n))),
  ];

  let level: GroundingLevel;

  if (score < NO_SUPPORT_THRESHOLD) {
    level = "none";
  } else if (unsupportedNumbers.length > 0) {
    // A number the passages never mention is the classic hallucination
    // signature. It can occasionally be a harmless rewording ("a pair" vs
    // "two"), which is why this only escalates to a check, never a drop.
    level = "weak";
  } else if (claimTerms.length < MIN_TERMS_FOR_RATIO) {
    level = score === 1 ? "strong" : "weak";
  } else if (score >= STRONG_SUPPORT_THRESHOLD) {
    level = "strong";
  } else {
    level = "weak";
  }

  return { score, level, unsupportedNumbers };
}

/**
 * Finds which single passage best supports a claim. Used to repair a claim
 * that the model left uncited or cited wrongly.
 */
export function findBestPassage(
  claimText: string,
  passages: ReadonlyArray<{ citationId: string; text: string }>,
): { citationId: string; assessment: GroundingAssessment } | null {
  let best: {
    citationId: string;
    assessment: GroundingAssessment;
  } | null = null;

  for (const passage of passages) {
    const assessment = assessGrounding(claimText, [passage.text]);

    if (best === null || assessment.score > best.assessment.score) {
      best = { citationId: passage.citationId, assessment };
    }
  }

  return best;
}
