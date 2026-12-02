import { describe, expect, it } from 'vitest';
import { RetryError } from './RetryError';

describe('RetryError.isRetryError', () => {

  it('returns true for a RetryError', () => {
    expect(RetryError.isRetryError(new RetryError())).toBe(true);
  });

  it('returns true for an error with the brand from another copy of the library', () => {
    const errorFromOtherCopy = Object.defineProperty(
      new Error('retry'),
      Symbol.for('throttled-queue.RetryError'),
      { value: true },
    );

    expect(RetryError.isRetryError(errorFromOtherCopy)).toBe(true);
  });

  it('returns false for other values', () => {
    expect(RetryError.isRetryError(new Error('retry'))).toBe(false);
    expect(RetryError.isRetryError(null)).toBe(false);
    expect(RetryError.isRetryError('retry')).toBe(false);
  });
});
