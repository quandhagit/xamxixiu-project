import type OpenAI from "openai";
import {
  type ChatTarget,
  getAiLabel,
  getChatClient,
  getChatModel
} from "./client.js";
import {
  AiCancelledError,
  cancellableDelay,
  throwIfCancelled
} from "./cancel.js";

/** Busy, rate-limited, or a gateway/proxy timeout: worth another try. */
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504, 524]);

export async function generateJsonWithRetry(
  /** Text, or text plus images/audio for a model that accepts them. */
  prompt: string | OpenAI.Chat.ChatCompletionContentPart[],
  system = "Return only valid JSON.",
  options?: {
    signal?: AbortSignal;
    /** Another model than the configured one, e.g. getVisionChat(). */
    chat?: ChatTarget;
  }
): Promise<string> {
  const signal = options?.signal;
  const maxAttempts = 3;
  const label = options?.chat?.label ?? getAiLabel();
  // Cancelled before starting: stop before even building a client.
  throwIfCancelled(signal);
  const client = options?.chat?.client ?? getChatClient();
  const model = options?.chat?.model ?? getChatModel();

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    throwIfCancelled(signal);
    try {
      // Streamed: a long answer otherwise sends nothing until the end, and a
      // proxy in front of the AI drops the request (Cloudflare 524).
      const stream = await client.chat.completions.create(
        {
          model,
          stream: true,
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt }
          ]
        },
        signal ? { signal } : undefined
      );
      let text = "";
      for await (const chunk of stream) {
        text += chunk.choices[0]?.delta?.content ?? "";
      }
      text = text.trim();
      if (!text) {
        throw new Error(`${label} returned an empty response.`);
      }
      return text
        .replace(/^```json\s*/i, "")
        .replace(/^```\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim();
    } catch (error) {
      if (signal?.aborted) {
        throw new AiCancelledError();
      }
      const status =
        error instanceof Error &&
        "status" in error &&
        typeof error.status === "number"
          ? error.status
          : undefined;
      const retryable =
        status !== undefined && RETRYABLE_STATUSES.has(status);
      if (!retryable || attempt === maxAttempts) {
        throw error;
      }
      await cancellableDelay(attempt * 3000, signal);
    }
  }

  throw new Error(`${label} request failed after retries.`);
}

export function parseModelJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(
      `Failed to parse ${getAiLabel()} response as JSON.`
    );
  }
}
