import type { ProviderId } from '../debate/types';

/** Minimal JSON-schema subset understood by both Ollama (`format`) and Gemini (`responseSchema`). */
export interface JsonSchema {
  type: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  description?: string;
}

export interface LLMRequest {
  system: string;
  prompt: string;
  schema: JsonSchema;
  temperature?: number;
  maxTokens?: number;
  /** Field that must be present in the parsed JSON for the answer to count (default "speech"). */
  requiredKey?: string;
}

export interface LLMRawResult {
  text: string;
}

export type LLMErrorKind =
  | 'deprecated'   // model not found / retired / unsupported → mark dead
  | 'rate_limited' // 429 / overloaded → cooldown
  | 'offline'      // provider unreachable
  | 'auth'         // bad / missing API key
  | 'bad_output'   // unparsable output
  | 'other';

export class LLMError extends Error {
  constructor(
    public readonly kind: LLMErrorKind,
    message: string,
    public readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export interface LLMProvider {
  readonly id: ProviderId;
  generate(model: string, req: LLMRequest, signal?: AbortSignal): Promise<LLMRawResult>;
  listModels(): Promise<string[]>;
}
