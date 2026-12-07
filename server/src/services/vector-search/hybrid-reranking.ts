export interface RankableChunk {
  text: string;
  score: number;
}

export interface RerankedChunk<T extends RankableChunk> {
  chunk: T;
  vectorRank: number;
  /** 1-based BM25 rank, or null when the chunk shares no query term. */
  lexicalRank: number | null;
  lexicalScore: number;
  hybridScore: number;
}

/**
 * Semantic similarity is the primary signal; BM25 over a small candidate pool
 * is a booster for exact technical terms, so it must not outweigh it.
 */
export const DEFAULT_VECTOR_WEIGHT = 0.6;
export const DEFAULT_LEXICAL_WEIGHT = 0.4;

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "could",
  "did", "do", "does", "for", "from", "give", "how", "i", "in",
  "is", "it", "its", "me", "of", "on", "or", "please", "should",
  "that", "the", "their", "them", "then", "there", "these", "this",
  "those", "to", "was", "what", "when", "where", "which", "who",
  "why", "will", "with", "would", "you", "your",
]);

function tokenize(value: string): string[] {
  return value
    .toLocaleLowerCase()
    .match(/[\p{L}\p{N}]+(?:[+#.-][\p{L}\p{N}]+|[+#])*/gu) ?? [];
}

export function contentTerms(value: string): string[] {
  return tokenize(value).filter(
    (term) => term.length > 1 && !STOP_WORDS.has(term),
  );
}

/**
 * Scales vector similarity to [0, 1] across the candidate pool (min-max).
 * Falls back to a rank-based signal if any score is not a finite number.
 */
function vectorSignals(chunks: Array<{ score: number }>): number[] {
  const scores = chunks.map((chunk) => chunk.score);

  if (!scores.every((score) => Number.isFinite(score))) {
    return chunks.map((_, index) => 1 - index / chunks.length);
  }

  const max = Math.max(...scores);
  const min = Math.min(...scores);
  const spread = max - min;

  return scores.map((score) => (spread > 1e-9 ? (score - min) / spread : 1));
}

/**
 * Hybrid reranking: semantic similarity fused with BM25 lexical relevance.
 *
 * Both signals are scaled to [0, 1] and combined as a weighted sum, so each
 * contributes in proportion to the STRENGTH of its evidence rather than just
 * its rank position:
 *
 *   hybrid = wVector * vectorSignal + wLexical * lexicalSignal
 *
 * A chunk that shares no query term has lexicalSignal = 0 and no lexical rank
 * at all, so it is judged purely on semantic similarity; nothing about other
 * chunks' keyword matches can inflate it or invent an ordering among
 * zero-match chunks. Conversely a weak incidental keyword hit on a
 * semantically distant chunk cannot leapfrog a strong semantic match, which
 * a rank-based fusion (RRF with k=60 over a small pool) would allow.
 */
export function rerankChunksWithBM25<T extends RankableChunk>(
  question: string,
  chunks: T[],
  options: {
    vectorWeight?: number;
    lexicalWeight?: number;
  } = {},
): Array<RerankedChunk<T>> {
  if (chunks.length === 0) return [];

  const queryTerms = contentTerms(question);
  const vectorWeight = options.vectorWeight ?? DEFAULT_VECTOR_WEIGHT;
  const lexicalWeight = options.lexicalWeight ?? DEFAULT_LEXICAL_WEIGHT;

  if (
    vectorWeight < 0 ||
    lexicalWeight < 0 ||
    vectorWeight + lexicalWeight <= 0
  ) {
    throw new Error("Invalid hybrid reranking configuration.");
  }

  const normalizedWeightTotal = vectorWeight + lexicalWeight;
  const normalizedVectorWeight = vectorWeight / normalizedWeightTotal;
  const normalizedLexicalWeight = lexicalWeight / normalizedWeightTotal;

  const documentTerms = chunks.map((chunk) => contentTerms(chunk.text));
  const documentFrequencies = new Map<string, number>();

  for (const terms of documentTerms) {
    for (const term of new Set(terms)) {
      documentFrequencies.set(
        term,
        (documentFrequencies.get(term) ?? 0) + 1,
      );
    }
  }

  const averageDocumentLength =
    documentTerms.reduce((total, terms) => total + terms.length, 0) /
    Math.max(1, documentTerms.length);

  const k1 = 1.2;
  const b = 0.75;
  const totalDocuments = documentTerms.length;

  const lexicalScores = documentTerms.map((terms) => {
    if (queryTerms.length === 0 || terms.length === 0) return 0;

    const frequencies = new Map<string, number>();
    for (const term of terms) {
      frequencies.set(term, (frequencies.get(term) ?? 0) + 1);
    }

    let score = 0;

    for (const term of new Set(queryTerms)) {
      const termFrequency = frequencies.get(term) ?? 0;
      if (termFrequency === 0) continue;

      const documentFrequency = documentFrequencies.get(term) ?? 0;
      const inverseDocumentFrequency = Math.log(
        1 +
        (totalDocuments - documentFrequency + 0.5) /
        (documentFrequency + 0.5),
      );

      const lengthNormalization =
        k1 *
        (1 - b + b * (terms.length / Math.max(1, averageDocumentLength)));

      score +=
        inverseDocumentFrequency *
        ((termFrequency * (k1 + 1)) /
          (termFrequency + lengthNormalization));
    }

    return score;
  });

  // Competition ranking over matching chunks only: equal scores share a rank
  // and zero-score chunks get no rank at all.
  const lexicalRanks = lexicalScores.map((score) => {
    if (score <= 0) return null;

    let betterCount = 0;
    for (const other of lexicalScores) {
      if (other > score) betterCount++;
    }

    return betterCount + 1;
  });

  const vectorSignal = vectorSignals(chunks);
  const maxLexicalScore = Math.max(0, ...lexicalScores);

  return chunks
    .map((chunk, index) => {
      const lexicalSignal =
        maxLexicalScore > 0 ? lexicalScores[index] / maxLexicalScore : 0;

      return {
        chunk,
        vectorRank: index + 1,
        lexicalRank: lexicalRanks[index],
        lexicalScore: lexicalScores[index],
        hybridScore:
          normalizedVectorWeight * vectorSignal[index] +
          normalizedLexicalWeight * lexicalSignal,
      };
    })
    .sort(
      (a, b) =>
        b.hybridScore - a.hybridScore ||
        a.vectorRank - b.vectorRank,
    );
}
