export type RetryErrorOptions = {
  retryAfter?: number | null,
  pauseQueue?: boolean,
  message?: string,
};

/**
 * `Symbol.for` returns the same symbol in the ES module and CommonJS copies of this library,
 * so the brand still matches when an app loads both copies.
 */
const RETRY_ERROR_BRAND = Symbol.for('throttled-queue.RetryError');

export class RetryError extends Error {
  public readonly options: RetryErrorOptions;

  constructor(options: RetryErrorOptions = {}) {
    super(options.message ?? 'Maximum retry limit reached.');
    this.name = 'RetryError';
    this.options = options;
    Object.defineProperty(this, RETRY_ERROR_BRAND, { value: true });
  }

  static isRetryError(err: unknown): err is RetryError {
    return typeof err === 'object' && err !== null && (err as Record<symbol, unknown>)[RETRY_ERROR_BRAND] === true;
  }
}
