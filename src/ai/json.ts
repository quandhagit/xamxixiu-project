import { getAiLabel, getChatClient, getChatModel } from "./client.js";
import {
  AiCancelledError,
  cancellableDelay,
  throwIfCancelled
} from "./cancel.js";

export async function generateJsonWithRetry(
  prompt: string,
  system = "Return only valid JSON.",
  options?: { signal?: AbortSignal }
): Promise<string> {
  const signal = options?.signal;
  const maxAttempts = 3;
  const label = getAiLabel();

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    throwIfCancelled(signal);
    try {
      const response = await getChatClient().chat.completions.create(
        {
          model: getChatModel(),
          messages: [
            { role: "system", content: system },
            { role: "user", content: prompt }
          ]
        },
        signal ? { signal } : undefined
      );
      const text = response.choices[0]?.message.content?.trim();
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
        status === 503 || status === 429 || status === 500;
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
