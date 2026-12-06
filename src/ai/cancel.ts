/** Message of the error a cancelled AI step rejects with. */
export const AI_CANCELLED_MESSAGE = "Đã hủy yêu cầu AI.";

export class AiCancelledError extends Error {
  constructor() {
    super(AI_CANCELLED_MESSAGE);
    this.name = "AiCancelledError";
  }
}

export function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AiCancelledError();
  }
}

/** Waits, but stops early (with AiCancelledError) when the signal aborts. */
export function cancellableDelay(ms: number, signal?: AbortSignal): Promise<void> {
  throwIfCancelled(signal);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort(): void {
      clearTimeout(timer);
      reject(new AiCancelledError());
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
