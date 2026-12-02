import Anthropic from "@anthropic-ai/sdk";
import type { ClaudeStatus } from "../../shared/api.ts";
import { MODELS } from "../../shared/models.ts";
import { UserError } from "../budget.ts";
import type { Platform } from "../platform.ts";

/** A client from the environment, else the key saved in Settings; null when Claude is not connected. */
export function anthropicClient(platform: Platform): Anthropic | null {
  if (platform.envCredential) return platform.anthropic();
  const apiKey = platform.keys.get();
  return apiKey ? platform.anthropic(apiKey) : null;
}

export function claudeStatus(platform: Platform): ClaudeStatus {
  const source = platform.envCredential ? "env" : platform.keys.get() ? "saved" : "none";
  return { connected: source !== "none", source, models: { ...MODELS } };
}

/** Checks a key with the cheapest call there is. */
export async function verifyKey(platform: Platform, apiKey: string): Promise<void> {
  try {
    await platform.anthropic(apiKey).models.list({ limit: 1 });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError) throw new UserError("Anthropic did not accept this key.");
    const message = claudeErrorMessage(err);
    if (message) throw new UserError(message);
    throw err;
  }
}

/** A friendly sentence for an Anthropic API failure, or null when it is not one. */
export function claudeErrorMessage(err: unknown): string | null {
  if (err instanceof Anthropic.AuthenticationError) return "Anthropic did not accept the API key. Check it in Settings.";
  if (err instanceof Anthropic.PermissionDeniedError) return "This API key is not allowed to use that model. Check the key's permissions in the Anthropic Console.";
  if (err instanceof Anthropic.RateLimitError) return "Claude is rate limited right now. Wait a minute and try again.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach Anthropic. Check your internet connection and try again.";
  if (err instanceof Anthropic.APIError) return `Claude returned an error (${err.status ?? "unknown"}). Try again in a moment.`;
  return null;
}

/** Rethrow an API failure as a UserError with a friendly message; other errors pass through. */
export function asUserError(err: unknown): never {
  const message = claudeErrorMessage(err);
  throw message ? new UserError(message) : err;
}
