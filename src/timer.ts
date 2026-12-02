/**
 * `setTimeout` fires at once when the delay does not fit in a signed 32-bit integer.
 */
const MAX_DELAY = 2 ** 31 - 1;

/**
 * A monotonic clock in milliseconds. It does not move when the system clock changes.
 */
export const now = () => performance.now();

/**
 * Calls `callback` when `now()` reaches `time`, and returns a function that cancels the call.
 * A wait longer than `MAX_DELAY` uses a chain of timers.
 */
export function setTimer(callback: () => void, time: number): () => void {
  let handle: ReturnType<typeof setTimeout>;
  const wait = () => {
    const remaining = time - now();
    if (remaining > 0) {
      handle = setTimeout(wait, Math.min(remaining, MAX_DELAY));
      return;
    }
    callback();
  };
  handle = setTimeout(wait, Math.min(Math.max(time - now(), 0), MAX_DELAY));
  return () => clearTimeout(handle);
}
