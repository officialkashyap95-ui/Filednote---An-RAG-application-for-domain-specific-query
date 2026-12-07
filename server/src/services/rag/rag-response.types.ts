
export type RAGAnswerStatus =
  | "answered"
  | "partially_answered"
  | "insufficient_evidence";

export interface RAGAnswerClaim {
  text: string;
  citationIds: string[];
}

export interface StructuredRAGResponse {
  status: RAGAnswerStatus;
  claims: RAGAnswerClaim[];
  missingInformation: string[];
}

export interface LLMUsageMetrics {
  promptTokens: number | null;
  completionTokens: number | null;
  totalDurationNs: number | null;
}
