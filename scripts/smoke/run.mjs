/**
 * Checks the built package in any runtime. Node.js, the browser page, and the Worker call this with the loaded module.
 */
export async function runSmoke({ throttledQueue, RetryError, seconds }) {
  const passed = [];
  const check = (name, ok) => {
    if (!ok) {
      throw new Error(`Smoke check failed: ${name}`);
    }
    passed.push(name);
  };

  const throttle = throttledQueue({ maxPerInterval: 2, interval: 100 });
  const start = Date.now();
  const results = await Promise.all([1, 2, 3, 4].map((n) => throttle(() => n)));
  check('resolves results in order', results.join(',') === '1,2,3,4');
  check('waits for the next interval', Date.now() - start >= 95);

  const intervalStart = await throttle(({ intervalStart: time }) => time);
  check('reports intervalStart since the epoch', Math.abs(intervalStart - Date.now()) < 1000);

  const contextSignal = await throttle(({ signal }) => signal);
  check('passes an AbortSignal in the context', contextSignal instanceof AbortSignal && !contextSignal.aborted);

  const slow = throttledQueue({ maxPerInterval: 1, interval: seconds(60 * 60) });
  await slow(() => {});
  const controller = new AbortController();
  const waiting = slow(() => 'never', { signal: controller.signal });
  controller.abort(new Error('stop'));
  const reason = await waiting.then(() => null, (err) => err);
  check('rejects a cancelled execution with the reason', reason instanceof Error && reason.message === 'stop');
  check('removes a cancelled execution from the queue', slow.size === 0);
  await slow.onIdle();

  let attempts = 0;
  const retried = await throttledQueue()(() => {
    attempts++;
    if (attempts === 1) {
      throw new RetryError({ retryAfter: 1 });
    }
    return 'ok';
  });
  check('retries after a RetryError', retried === 'ok' && attempts === 2);
  check('recognizes a RetryError', RetryError.isRetryError(new RetryError()));

  let longAttempts = 0;
  const longController = new AbortController();
  const longRetry = throttledQueue()(() => {
    longAttempts++;
    throw new RetryError({ retryAfter: 2 ** 32 });
  }, { signal: longController.signal });
  await new Promise((resolve) => setTimeout(resolve, 50));
  longController.abort(new Error('stop'));
  await longRetry.catch(() => {});
  check('waits for a retryAfter longer than the timer limit', longAttempts === 1);

  return passed;
}
