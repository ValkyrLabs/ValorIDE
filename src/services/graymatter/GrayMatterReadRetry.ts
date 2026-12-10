import { performance } from "node:perf_hooks";
import { ValkyrLabsApiError } from "../valkyrai/ValkyrLabsRtkApi";

/**
 * Only bounded, idempotent reads may be replayed. POST receipt/compile calls
 * can create durable records and must never be retried implicitly.
 */
export async function withGrayMatterReadRetry<T>(
  operation: (timeoutMs: number | undefined) => Promise<T>,
  timeoutMs: number | undefined,
  method = "GET",
): Promise<T> {
  if (method !== "GET" || timeoutMs === undefined ||
      !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    return operation(timeoutMs);
  }

  const deadline = performance.now() + timeoutMs;
  try {
    // Reserve half the original budget for one recovery attempt.
    return await operation(Math.max(1, Math.floor(timeoutMs / 2)));
  } catch (error) {
    const remainingMs = Math.floor(deadline - performance.now());
    const retryable = error instanceof ValkyrLabsApiError &&
      (error.status === "TIMEOUT_ERROR" ||
        error.status === 502 || error.status === 503 || error.status === 504);
    const backoffMs = Math.min(100, Math.floor(timeoutMs / 10));
    if (!retryable || remainingMs <= backoffMs + 1) throw error;
    await new Promise(resolve => setTimeout(resolve, backoffMs));
    const retryTimeoutMs = Math.floor(deadline - performance.now());
    if (retryTimeoutMs <= 0) throw error;
    return operation(retryTimeoutMs);
  }
}