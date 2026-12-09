import Anthropic from "@anthropic-ai/sdk";
import { ZodError } from "zod";

export type LlmFailureReason =
  | "llm_disabled"
  | "no_credentials"
  | "rate_limited"
  | "overloaded"
  | "timeout"
  | "network"
  | "refusal"
  | "truncated"
  | "invalid_output"
  | "bad_request"
  | "unexpected";

/** A failure we detected ourselves after the API answered (refusal, truncation, unusable output). */
export class LlmFailure extends Error {
  readonly reason: LlmFailureReason;

  constructor(reason: LlmFailureReason, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "LlmFailure";
    this.reason = reason;
  }
}

/** Maps any error from an LLM call to a reason we can show and test. Most specific classes first. */
export function classifyLlmError(error: unknown): LlmFailureReason {
  if (error instanceof LlmFailure) return error.reason;
  // Thrown before any request is sent, when the SDK finds no key, token or profile.
  if (error instanceof Anthropic.CredentialsError) return "no_credentials";
  if (error instanceof Anthropic.APIConnectionTimeoutError) return "timeout";
  if (error instanceof Anthropic.APIConnectionError) return "network";
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "no_credentials";
  }
  if (error instanceof Anthropic.RateLimitError) return "rate_limited";
  if (error instanceof Anthropic.InternalServerError) return "overloaded";
  if (error instanceof Anthropic.BadRequestError) return "bad_request";
  if (error instanceof Anthropic.APIError) return "unexpected";
  if (error instanceof ZodError || error instanceof SyntaxError) return "invalid_output";
  return "unexpected";
}
