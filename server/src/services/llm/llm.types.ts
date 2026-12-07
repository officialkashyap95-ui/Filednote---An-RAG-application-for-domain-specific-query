
export type LLMResponseFormat =
  | "json"
  | Record<string, unknown>;

export interface GenerateTextInput {
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  maxTokens?: number;
  responseFormat?: LLMResponseFormat;
}

export interface GenerateTextResult {
  text: string;
  model: string;
  promptTokens: number | null;
  completionTokens: number | null;
  totalDurationNs: number | null;

  /** Why generation stopped ("stop" or "length"), when the provider says. */
  doneReason?: string | null;

  /**
   * Provider-side timing breakdown (nanoseconds). Separates model loading,
   * prompt processing and token generation, which is what you need to tell a
   * model reload from a slow prompt from a slow generation.
   */
  loadDurationNs?: number | null;
  promptEvalDurationNs?: number | null;
  evalDurationNs?: number | null;
}

export interface LLMProvider {
  generateText(
    input: GenerateTextInput,
  ): Promise<GenerateTextResult>;
}
