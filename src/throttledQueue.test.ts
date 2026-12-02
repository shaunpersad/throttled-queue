import { throttledQueue, DEFAULT_WAIT, DEFAULT_RETRY_LIMIT, RetryError } from './throttledQueue';
import type { ThrottledQueueOptions } from './throttledQueue';
import { afterEach, describe, expect, it, vi } from 'vitest';

describe.concurrent('throttled-queue', () => {

  it('should queue all fns', async () => {
    const maxPerInterval = 1;
    const interval = 50;
    const throttle = throttledQueue({ maxPerInterval, interval });
    let numRequests = 0;
    const requestLimit = 10;

    await Promise.all(
      Array.from({ length: requestLimit }).map(
        () => throttle(() => {
          numRequests++;
        }),
      ),
    );
    expect(numRequests).toEqual(requestLimit);
  });

  it('should queue the fn and honor the interval', async () => {
    const maxPerInterval = 1;
    const interval = 100;
    const throttle = throttledQueue({ maxPerInterval, interval });
    const requestLimit = 10;
    let lastIntervalStart = 0;
    let numRequests = 0;

    await Promise.all(
      Array.from({ length: requestLimit }).map(
        (_, x) => throttle(({ intervalStart }) => {
          numRequests++;
          if (x) {
            if ((intervalStart - lastIntervalStart) < interval) {
              throw new Error(`Interval not honored: ${intervalStart - lastIntervalStart} vs. ${interval}`);
            }
            lastIntervalStart = intervalStart;
          } else {
            lastIntervalStart = intervalStart;
          }
        }),
      ),
    );
    expect(numRequests).toEqual(requestLimit);
  });

  it('should queue the fn and honor the interval with multiple requests per interval', async () => {
    const maxPerInterval = 5;
    const interval = 200;
    const throttle = throttledQueue({ maxPerInterval, interval });
    const requestLimit = 20;
    let lastIntervalStart = 0;
    let numRequests = 0;
    let inInterval = 0;

    await Promise.all(
      Array.from({ length: requestLimit }).map(
        (_, x) => throttle(({ intervalStart }) => {
          numRequests++;
          if (x) {
            if ((intervalStart - lastIntervalStart) < interval) {
              inInterval++;
            } else {
              if (inInterval > maxPerInterval) {
                throw new Error(
                  `Got ${inInterval} requests per interval, expected ${maxPerInterval}.
                  ${intervalStart - lastIntervalStart} vs. ${interval}.`,
                );
              }
              lastIntervalStart = intervalStart;
              inInterval = 0;
            }
          } else {
            lastIntervalStart = intervalStart;
          }
        }),
      ),
    );
    expect(numRequests).toEqual(requestLimit);
  });

  it('should queue the fn and honor the interval with multiple evenly spaced requests per interval', async () => {
    const maxPerInterval = 5;
    const interval = 200;
    const throttle = throttledQueue({ maxPerInterval, interval, evenlySpaced: true });
    const requestLimit = 20;
    let lastIntervalStart = 0;
    let numRequests = 0;
    let inInterval = 0;

    await Promise.all(
      Array.from({ length: requestLimit }).map(
        (_, x) => throttle(({ intervalStart }) => {
          numRequests++;
          if (x) {
            if ((intervalStart - lastIntervalStart) < interval) {
              inInterval++;
            } else {
              if (inInterval > maxPerInterval) {
                throw new Error(
                  `Got ${inInterval} requests per interval, expected ${maxPerInterval}. 
                ${intervalStart - lastIntervalStart} vs. ${interval}.`,
                );
              }
              lastIntervalStart = intervalStart;
              inInterval = 0;
            }
          } else {
            lastIntervalStart = intervalStart;
          }
        }),
      ),
    );
    expect(numRequests).toEqual(requestLimit);
  });

  it('returns a promise that resolves when the fn executes', async () => {
    const maxPerInterval = 3;
    const interval = 1000;
    const throttle = throttledQueue({ maxPerInterval, interval });
    const numbers = [1, 2, 3, 4, 5];
    const results = await Promise.all(
      numbers.map(
        (number) => throttle<number>(
          () => new Promise(
            (resolve) => setTimeout(() => resolve(number), 500),
          ),
        ),
      ),
    );
    expect(numbers).toEqual(results);
  });

  it('allows for unbounded queues', async () => {
    const throttle = throttledQueue();
    const numbers = [1, 2, 3, 4, 5];
    const results = await Promise.all(
      numbers.map(
        (number) => throttle<number>(
          () => new Promise(
            (resolve) => setTimeout(() => resolve(number), 500),
          ),
        ),
      ),
    );
    expect(numbers).toEqual(results);
  });

  it('treats queues that do not specify an interval as unbounded', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1 });
    const numbers = [1, 2, 3, 4, 5];
    const results = await Promise.all(
      numbers.map(
        (number) => throttle<number>(
          () => new Promise(
            (resolve) => setTimeout(() => resolve(number), 500),
          ),
        ),
      ),
    );
    expect(numbers).toEqual(results);
  });

  describe.concurrent('retries', () => {

    it('enables a single execution to be retried after the default wait time', async () => {
      const throttle = throttledQueue();
      const numbers = [1, 2, 3, 4, 5];
      const retriedNumbers = new Set<number>();
      const executionTime = DEFAULT_WAIT / 2;
      const now = Date.now();
      const results = await Promise.all(
        numbers.map(
          (number) => throttle(
            () => {
              if (!retriedNumbers.has(number)) {
                retriedNumbers.add(number);
                throw new RetryError();
              }
              return new Promise<number>(
                (resolve) => setTimeout(() => resolve(number), executionTime),
              );
            },
          ),
        ),
      );
      const totalExecutionTime = Date.now() - now;
      expect(totalExecutionTime).toBeGreaterThanOrEqual(executionTime + DEFAULT_WAIT);
      expect(numbers).toEqual(results);
      expect(numbers).toEqual(Array.from(retriedNumbers));
    });

    it('enables a single execution to be retried with the supplied wait time', async () => {
      const throttle = throttledQueue();
      const numbers = [1, 2, 3, 4, 5];
      const retriedNumbers = new Set<number>();
      const waitTime = DEFAULT_WAIT / 2;
      const executionTime = waitTime / 2;
      const now = Date.now();
      const results = await Promise.all(
        numbers.map(
          (number) => throttle(
            () => {
              if (!retriedNumbers.has(number)) {
                retriedNumbers.add(number);
                throw new RetryError({ retryAfter: waitTime });
              }
              return new Promise<number>(
                (resolve) => setTimeout(() => resolve(number), executionTime),
              );
            },
          ),
        ),
      );
      const totalExecutionTime = Date.now() - now;
      expect(totalExecutionTime).toBeGreaterThanOrEqual(executionTime + waitTime);
      expect(numbers).toEqual(results);
      expect(numbers).toEqual(Array.from(retriedNumbers));
    });

    it('enables a single execution to be retried using interval as wait time when supplied', async () => {
      const interval = 750;
      const throttle = throttledQueue({ interval });
      const numbers = [1, 2, 3, 4, 5];
      const retriedNumbers = new Set<number>();
      const executionTime = interval / 2;
      const now = Date.now();
      const results = await Promise.all(
        numbers.map(
          (number) => throttle(
            () => {
              if (!retriedNumbers.has(number)) {
                retriedNumbers.add(number);
                throw new RetryError();
              }
              return new Promise(
                (resolve) => setTimeout(() => resolve(number), executionTime),
              );
            },
          ),
        ),
      );
      const totalExecutionTime = Date.now() - now;
      expect(totalExecutionTime).toBeGreaterThanOrEqual(executionTime + interval);
      expect(numbers).toEqual(results);
      expect(numbers).toEqual(Array.from(retriedNumbers));
    });

    it('prevents a single execution from being retried more than the default retry limit', async () => {
      const throttle = throttledQueue();
      const numbers = [1, 2, 3, 4, 5];
      const waitTime = 10;
      const numbersToTries = new Map<number, number>();
      const results = await Promise.allSettled(
        numbers.map(
          (number) => throttle(
            () => {
              numbersToTries.set(number, (numbersToTries.get(number) ?? 0) + 1);
              throw new RetryError({ retryAfter: waitTime });
            },
          ),
        ),
      );
      expect(results).toEqual(
        Array.from({ length: numbers.length }).map(
          () => ({ status: 'rejected', reason: new RetryError({ retryAfter: waitTime }) }),
        ),
      );
      expect(numbersToTries).toEqual(new Map(
        numbers.map(
          (number) => ([number, DEFAULT_RETRY_LIMIT + 1]),
        ),
      ));
    });

    it('prevents a single execution from being retried more than the supplied max retries', async () => {
      const maxRetries = 1;
      const throttle = throttledQueue({ maxRetries });
      const numbers = [1, 2, 3, 4, 5];
      const numbersToTries = new Map<number, number>();
      const results = await Promise.allSettled(
        numbers.map(
          (number) => throttle(
            () => {
              numbersToTries.set(number, (numbersToTries.get(number) ?? 0) + 1);
              throw new RetryError();
            },
          ),
        ),
      );
      expect(results).toEqual(
        Array.from({ length: numbers.length }).map(
          () => ({ status: 'rejected', reason: new RetryError() }),
        ),
      );
      expect(numbersToTries).toEqual(new Map(
        numbers.map(
          (number) => ([number, maxRetries + 1]),
        ),
      ));
    });

    it('enables the queue to pause executions not already in-flight until the default wait time', async () => {
      const throttle = throttledQueue();
      const executionTime = DEFAULT_WAIT / 2;
      const now = Date.now();
      const promises: Promise<number>[] = [];

      promises.push(
        throttle(
          async ({ state }) => {
            if (!state.retried) {
              state.retried = true;
              throw new RetryError({ pauseQueue: true });
            }
            await new Promise((resolve) => setTimeout(resolve, executionTime));
            return 1;
          },
          { state: { retried: false } },
        ),
      );
      await new Promise<void>(
        (resolve) => {
          setTimeout(
            () => {
              promises.push(
                throttle(
                  async ({ state }) => {
                    if (!state.retried) {
                      state.retried = true;
                      throw new RetryError({ pauseQueue: true });
                    }
                    await new Promise((r) => setTimeout(r, executionTime));
                    return 2;
                  },
                  { state: { retried: false } },
                ),
              );
              resolve();
            },
          );
        },
      );

      const numbers = await Promise.all(promises);
      const totalExecutionTime = Date.now() - now;
      /**
       * 1 pauses immediately,
       * then pauses the queue for the default wait time.
       * During the pause, 2 gets queued, but must wait due to the pause.
       * After the pause is over, 1 executes again and returns after executionTime.
       * 2 also executes and sets up another pause.
       * After the pause is over, 2 executes again and returns after executionTime.
       *
       * Total time is the two pauses + 2's execution time, since 1 completes its execution before that.
       */
      expect(totalExecutionTime).toBeGreaterThanOrEqual(
        DEFAULT_WAIT +
        DEFAULT_WAIT +
        executionTime,
      );
      expect(numbers).toEqual([1, 2]);
    });

    it('enables the queue to pause executions not already in-flight with the supplied wait time', async () => {
      const throttle = throttledQueue();
      const waitTime = DEFAULT_WAIT / 2;
      const executionTime = waitTime / 2;
      const now = Date.now();
      const promises: Promise<number>[] = [];

      promises.push(
        throttle(
          async ({ state }) => {
            if (!state.retried) {
              state.retried = true;
              throw new RetryError({ pauseQueue: true, retryAfter: waitTime });
            }
            await new Promise((resolve) => setTimeout(resolve, executionTime));
            return 1;
          },
          { state: { retried: false } },
        ),
      );
      // we need to add to the queue in the next tick to witness the paused execution
      await new Promise((resolve) => setTimeout(resolve, 0));
      promises.push(
        throttle(
          async ({ state }) => {
            if (!state.retried) {
              state.retried = true;
              throw new RetryError({ pauseQueue: true, retryAfter: waitTime });
            }
            await new Promise((r) => setTimeout(r, executionTime));
            return 2;
          },
          { state: { retried: false } },
        ),
      );

      const numbers = await Promise.all(promises);
      const totalExecutionTime = Date.now() - now;
      /**
       * 1 pauses immediately,
       * then pauses the queue for the default wait time.
       * During the pause, 2 gets queued, but must wait due to the pause.
       * After the pause is over, 1 executes again and returns after executionTime.
       * 2 also executes and sets up another pause.
       * After the pause is over, 2 executes again and returns after executionTime.
       *
       * Total time is the two pauses + 2's execution time, since 1 completes its execution before that.
       */
      expect(totalExecutionTime).toBeGreaterThanOrEqual(
        waitTime +
        waitTime +
        executionTime,
      );
      expect(numbers).toEqual([1, 2]);
    });

    it(
      'enables the queue to pause executions not already in-flight using interval as wait time when supplied',
      async () => {
        const interval = DEFAULT_WAIT / 2;
        const throttle = throttledQueue({ interval });
        const executionTime = interval / 2;
        const now = Date.now();
        const promises: Promise<number>[] = [];

        promises.push(
          throttle(
            async ({ state }) => {
              if (!state.retried) {
                state.retried = true;
                throw new RetryError({ pauseQueue: true });
              }
              await new Promise((resolve) => setTimeout(resolve, executionTime));
              return 1;
            },
            { state: { retried: false } },
          ),
        );
        // we need to add to the queue in the next tick to witness the paused execution
        await new Promise((resolve) => setTimeout(resolve, 0));
        promises.push(
          throttle(
            async ({ state }) => {
              if (!state.retried) {
                state.retried = true;
                throw new RetryError({ pauseQueue: true });
              }
              await new Promise((r) => setTimeout(r, executionTime));
              return 2;
            },
            { state: { retried: false } },
          ),
        );

        const numbers = await Promise.all(promises);
        const totalExecutionTime = Date.now() - now;
        /**
       * 1 pauses immediately,
       * then pauses the queue for the interval wait time.
       * During the pause, 2 gets queued, but must wait due to the pause.
       * After the pause is over, 1 executes again and returns after executionTime.
       * 2 also executes and sets up another pause.
       * After the pause is over, 2 executes again and returns after executionTime.
       *
       * Total time is the two pauses + 2's execution time, since 1 completes its execution before that.
       */
        expect(totalExecutionTime).toBeGreaterThanOrEqual(
          interval +
          interval +
          executionTime,
        );
        expect(numbers).toEqual([1, 2]);
      });

  });
});

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Node timers can fire about 1ms before the `Date.now()` time they target.
 */
const TIMER_SLACK = 5;

describe.concurrent('ordering', () => {

  it('starts functions in the order that they were enqueued', async () => {
    const throttle = throttledQueue({ maxPerInterval: 2, interval: 50 });
    const started: number[] = [];

    await Promise.all([0, 1, 2, 3, 4, 5].map((n) => throttle(() => {
      started.push(n);
    })));

    expect(started).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('puts a retried function ahead of functions that already wait', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 100 });
    const started: string[] = [];
    const retryState: { attempts?: number } = {};

    await Promise.all([
      throttle(({ state }) => {
        state.attempts = (state.attempts ?? 0) + 1;
        started.push(`A${state.attempts}`);
        if (state.attempts === 1) {
          throw new RetryError({ retryAfter: 10 });
        }
      }, { state: retryState }),
      throttle(() => {
        started.push('B');
      }),
      throttle(() => {
        started.push('C');
      }),
    ]);

    expect(started).toEqual(['A1', 'A2', 'B', 'C']);
  });
});

describe.concurrent('pauses', () => {

  it('does not cancel functions that run when the queue pauses', async () => {
    const throttle = throttledQueue();
    let pausedOnce = false;

    const running = throttle(async ({ signal }) => {
      await delay(100);
      return signal.aborted;
    });
    const pausing = throttle(() => {
      if (!pausedOnce) {
        pausedOnce = true;
        throw new RetryError({ pauseQueue: true, retryAfter: 50 });
      }
      return 'retried';
    });

    expect(await running).toBe(false);
    expect(await pausing).toBe('retried');
  });

  it('resumes at the later end time when two functions pause the queue', async () => {
    const throttle = throttledQueue();
    const start = Date.now();
    const pauseOnce = (retryAfter: number) => {
      let paused = false;
      return () => {
        if (!paused) {
          paused = true;
          throw new RetryError({ pauseQueue: true, retryAfter });
        }
      };
    };

    const long = throttle(pauseOnce(300));
    const short = throttle(pauseOnce(50));
    await delay(10);
    const laterStart = await throttle(() => Date.now() - start);
    await Promise.all([long, short]);

    expect(laterStart).toBeGreaterThanOrEqual(300 - TIMER_SLACK);
  });

  it('keeps the queue paused after the function that paused it is cancelled', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    const start = Date.now();

    const pausing = throttle(() => {
      throw new RetryError({ pauseQueue: true, retryAfter: 200 });
    }, { signal: controller.signal });
    await delay(20);
    controller.abort('stop');

    await expect(pausing).rejects.toBe('stop');
    const laterStart = await throttle(() => Date.now() - start);
    expect(laterStart).toBeGreaterThanOrEqual(200 - TIMER_SLACK);
  });

  it('ignores a pause from a function that was cancelled', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    const start = Date.now();

    const cancelled = throttle(async ({ signal }) => {
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      throw new RetryError({ pauseQueue: true, retryAfter: 500 });
    }, { signal: controller.signal });
    await delay(10);
    controller.abort('stop');
    await expect(cancelled).rejects.toBe('stop');
    await delay(10);
    const laterStart = await throttle(() => Date.now() - start);

    expect(laterStart).toBeLessThan(200);
  });
});

describe.concurrent('retries across module copies', () => {

  it('retries an error that has the RetryError brand from another copy of the library', async () => {
    const throttle = throttledQueue();
    let attempts = 0;
    const errorFromOtherCopy = Object.defineProperties(new Error('retry'), {
      options: { value: { retryAfter: 1 } },
      [Symbol.for('throttled-queue.RetryError')]: { value: true },
    });

    const result = await throttle(() => {
      attempts++;
      if (attempts === 1) {
        throw errorFromOtherCopy;
      }
      return 'done';
    });

    expect(result).toBe('done');
    expect(attempts).toBe(2);
  });
});

describe.concurrent('cancelling executions', () => {

  it('gives every function a signal that is not aborted', async () => {
    const throttle = throttledQueue();

    const contextSignal = await throttle(({ signal }) => signal);

    expect(contextSignal).toBeInstanceOf(AbortSignal);
    expect(contextSignal.aborted).toBe(false);
  });

  it('rejects without running the function when the signal is already aborted', async () => {
    const throttle = throttledQueue();
    let ran = false;

    const result = throttle(() => {
      ran = true;
    }, { signal: AbortSignal.abort('stop') });

    await expect(result).rejects.toBe('stop');
    expect(ran).toBe(false);
    expect(throttle.size).toBe(0);
  });

  it('removes a waiting function from the queue when its signal aborts', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000 });
    const controller = new AbortController();
    let ran = false;
    await throttle(() => {});

    const waiting = throttle(() => {
      ran = true;
    }, { signal: controller.signal });
    controller.abort('stop');

    await expect(waiting).rejects.toBe('stop');
    expect(ran).toBe(false);
    expect(throttle.size).toBe(0);
  });

  it('does not use an execution for a function that was cancelled while it waited', async () => {
    const interval = 150;
    const throttle = throttledQueue({ maxPerInterval: 1, interval });
    const controller = new AbortController();
    const start = Date.now();

    const first = throttle(() => {});
    const cancelled = throttle(() => {}, { signal: controller.signal });
    const next = throttle(() => Date.now() - start);
    controller.abort('stop');

    await first;
    await expect(cancelled).rejects.toBe('stop');
    const nextStart = await next;
    expect(nextStart).toBeGreaterThanOrEqual(interval - TIMER_SLACK);
    expect(nextStart).toBeLessThan(interval * 2);
  });

  it('rejects a running function immediately and aborts its context signal', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    const reason = new Error('stop');
    let contextSignal: AbortSignal | undefined;
    const start = Date.now();

    const running = throttle(async ({ signal }) => {
      contextSignal = signal;
      await delay(200);
      return 'late';
    }, { signal: controller.signal });
    await delay(10);
    controller.abort(reason);

    await expect(running).rejects.toBe(reason);
    expect(Date.now() - start).toBeLessThan(150);
    expect(contextSignal?.aborted).toBe(true);
    expect(contextSignal?.reason).toBe(reason);
  });

  it('does not retry a function whose signal aborts while it waits to retry', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    let attempts = 0;
    const start = Date.now();

    const retrying = throttle(() => {
      attempts++;
      throw new RetryError({ retryAfter: 300 });
    }, { signal: controller.signal });
    await delay(20);
    controller.abort('stop');

    await expect(retrying).rejects.toBe('stop');
    expect(Date.now() - start).toBeLessThan(200);
    await delay(400);
    expect(attempts).toBe(1);
  });

  it('ignores a RetryError from a function that was cancelled', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    let attempts = 0;

    const cancelled = throttle(async ({ signal }) => {
      attempts++;
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      throw new RetryError({ retryAfter: 10 });
    }, { signal: controller.signal });
    await delay(10);
    controller.abort('stop');

    await expect(cancelled).rejects.toBe('stop');
    await delay(50);
    expect(attempts).toBe(1);
  });

  it('rejects with the reason of the signal that aborted first', async () => {
    const queueController = new AbortController();
    const throttle = throttledQueue({ signal: queueController.signal });
    const itemController = new AbortController();

    const running = throttle(() => delay(100), { signal: itemController.signal });
    itemController.abort('item');
    queueController.abort('queue');

    await expect(running).rejects.toBe('item');
  });
});

describe.concurrent('cancelling the queue', () => {

  it('cancels waiting and running functions when the queue signal aborts', async () => {
    const controller = new AbortController();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000, signal: controller.signal });
    let contextSignal: AbortSignal | undefined;

    const running = throttle(async ({ signal }) => {
      contextSignal = signal;
      await delay(100);
    });
    const waiting = throttle(() => {});
    await delay(10);
    controller.abort('closed');

    await expect(running).rejects.toBe('closed');
    await expect(waiting).rejects.toBe('closed');
    expect(contextSignal?.reason).toBe('closed');
    expect(throttle.size).toBe(0);
  });

  it('rejects new calls after the queue signal aborts', async () => {
    const controller = new AbortController();
    const throttle = throttledQueue({ signal: controller.signal });
    let ran = false;
    controller.abort('closed');

    const result = throttle(() => {
      ran = true;
    });

    await expect(result).rejects.toBe('closed');
    expect(ran).toBe(false);
  });
});

describe.concurrent('size and onIdle', () => {

  it('counts functions that wait in the queue', () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 50 });

    void throttle(() => {});
    void throttle(() => {});
    void throttle(() => {});

    expect(throttle.size).toBe(2);
  });

  it('counts functions that wait to retry', async () => {
    const throttle = throttledQueue();
    let retried = false;

    const retrying = throttle(() => {
      if (!retried) {
        retried = true;
        throw new RetryError({ retryAfter: 50 });
      }
    });
    await delay(10);

    expect(throttle.size).toBe(1);
    await retrying;
    expect(throttle.size).toBe(0);
  });

  it('resolves onIdle immediately when the queue is idle', async () => {
    const throttle = throttledQueue();

    const first = await Promise.race([
      throttle.onIdle().then(() => 'idle'),
      delay(50).then(() => 'timeout'),
    ]);

    expect(first).toBe('idle');
  });

  it('resolves onIdle after every function settles, including retries', async () => {
    const throttle = throttledQueue();
    const events: string[] = [];
    let retried = false;

    void throttle(() => {
      if (!retried) {
        retried = true;
        throw new RetryError({ retryAfter: 50 });
      }
      events.push('done');
    });
    await throttle.onIdle();
    events.push('idle');

    expect(events).toEqual(['done', 'idle']);
  });
});

describe.concurrent('execution state', () => {

  it('passes the same state object to every retry without adding properties to it', async () => {
    const throttle = throttledQueue();
    const state = { count: 0 };

    await throttle(({ state: current }) => {
      current.count++;
      if (current.count < 3) {
        throw new RetryError({ retryAfter: 1 });
      }
    }, { state });

    expect(state).toEqual({ count: 3 });
    expect(Reflect.ownKeys(state)).toEqual(['count']);
  });

  it('passes an empty object when no state is given', async () => {
    const throttle = throttledQueue();

    const contextState = await throttle(({ state }) => state);

    expect(contextState).toEqual({});
  });
});

describe.concurrent('options', () => {

  it.each([
    [{ maxPerInterval: 0 }, '"maxPerInterval" must be a positive integer or Infinity.'],
    [{ maxPerInterval: 1.5 }, '"maxPerInterval" must be a positive integer or Infinity.'],
    [{ maxPerInterval: NaN }, '"maxPerInterval" must be a positive integer or Infinity.'],
    [{ interval: -1 }, '"interval" must be a finite number that is not negative.'],
    [{ interval: NaN }, '"interval" must be a finite number that is not negative.'],
    [{ interval: Infinity }, '"interval" must be a finite number that is not negative.'],
    [{ interval: '100' }, '"interval" must be a finite number that is not negative.'],
    [{ maxRetries: -1 }, '"maxRetries" must be a non-negative integer or Infinity.'],
    [{ maxRetries: NaN }, '"maxRetries" must be a non-negative integer or Infinity.'],
    [{ maxRetriesWithPauses: 0.5 }, '"maxRetriesWithPauses" must be a non-negative integer or Infinity.'],
  ])('rejects %o', (options, message) => {
    expect(() => throttledQueue(options as ThrottledQueueOptions)).toThrow(message);
  });

  it('accepts Infinity for maxPerInterval and the retry limits', async () => {
    const throttle = throttledQueue({ maxPerInterval: Infinity, maxRetries: Infinity, maxRetriesWithPauses: Infinity });

    expect(await throttle(() => 'ran')).toBe('ran');
  });
});

describe.concurrent('retry wait', () => {

  it('uses the default wait when retryAfter is not a number', async () => {
    const interval = 100;
    const throttle = throttledQueue({ interval });
    let attempts = 0;
    const start = Date.now();

    await throttle(() => {
      attempts++;
      if (attempts === 1) {
        throw new RetryError({ retryAfter: NaN });
      }
    });

    expect(Date.now() - start).toBeGreaterThanOrEqual(interval - TIMER_SLACK);
  });

  it('still pauses the queue after a pause with a retryAfter that is not a number', async () => {
    const throttle = throttledQueue({ interval: 10 });
    const pauseOnce = (retryAfter: number) => {
      let paused = false;
      return () => {
        if (!paused) {
          paused = true;
          throw new RetryError({ pauseQueue: true, retryAfter });
        }
      };
    };
    await throttle(pauseOnce(NaN));
    const start = Date.now();

    await throttle(pauseOnce(200));

    expect(Date.now() - start).toBeGreaterThanOrEqual(200 - TIMER_SLACK);
  });
});

describe.concurrent('onIdle ordering', () => {

  it('settles every promise before onIdle resolves', async () => {
    const throttle = throttledQueue();
    const events: string[] = [];

    void throttle(() => 'done').then(() => events.push('fulfilled'));
    void throttle(() => {
      throw new Error('failed');
    }).catch(() => events.push('rejected'));
    await throttle.onIdle();
    events.push('idle');

    expect(events).toEqual(['fulfilled', 'rejected', 'idle']);
  });

  it('settles a cancelled promise before onIdle resolves', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000 });
    const controller = new AbortController();
    const events: string[] = [];
    await throttle(() => {});

    void throttle(() => {}, { signal: controller.signal }).catch(() => events.push('rejected'));
    const idle = throttle.onIdle().then(() => events.push('idle'));
    controller.abort('stop');
    await idle;

    expect(events).toEqual(['rejected', 'idle']);
  });
});

describe.concurrent('signals', () => {

  it('rejects once when the same signal is the queue signal and the execution signal', async () => {
    const controller = new AbortController();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000, signal: controller.signal });
    await throttle(() => {}).catch(() => {});

    const waiting = throttle(() => {}, { signal: controller.signal });
    controller.abort('stop');

    await expect(waiting).rejects.toBe('stop');
    expect(throttle.size).toBe(0);
    expect(await Promise.race([throttle.onIdle().then(() => 'idle'), delay(50).then(() => 'busy')])).toBe('idle');
  });

  it('keeps running other functions after one function is cancelled', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 20 });
    const controllers = [0, 1, 2, 3].map(() => new AbortController());

    const results = Promise.allSettled(
      controllers.map((controller, n) => throttle(() => n, { signal: controller.signal })),
    );
    controllers[2].abort('stop');

    expect(await results).toEqual([
      { status: 'fulfilled', value: 0 },
      { status: 'fulfilled', value: 1 },
      { status: 'rejected', reason: 'stop' },
      { status: 'fulfilled', value: 3 },
    ]);
  });
});

describe.concurrent('interval start', () => {

  it('reports the interval start in milliseconds since the epoch', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 1000 });
    const before = Date.now();

    const intervalStart = await throttle(({ intervalStart: start }) => start);

    expect(intervalStart).toBeGreaterThanOrEqual(before - TIMER_SLACK);
    expect(intervalStart).toBeLessThanOrEqual(Date.now() + TIMER_SLACK);
  });
});

/**
 * These tests replace global functions or listen for process warnings, so they cannot run at the same time as others.
 */
describe('long waits', () => {
  type WarningListener = (warning: Error) => void;
  const nodeProcess = (globalThis as unknown as {
    process: { on(event: 'warning', l: WarningListener): void, off(event: 'warning', l: WarningListener): void },
  }).process;

  it('waits for a retryAfter that is longer than the timer limit', async () => {
    const throttle = throttledQueue();
    const controller = new AbortController();
    let attempts = 0;

    const retrying = throttle(() => {
      attempts++;
      throw new RetryError({ retryAfter: 2 ** 32 });
    }, { signal: controller.signal });
    await delay(100);
    controller.abort('stop');

    await expect(retrying).rejects.toBe('stop');
    expect(attempts).toBe(1);
  });

  it('does not overflow the timer when the interval is longer than the timer limit', async () => {
    const warnings: string[] = [];
    const onWarning = (warning: Error) => warnings.push(warning.name);
    nodeProcess.on('warning', onWarning);
    const controller = new AbortController();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 2 ** 32, signal: controller.signal });

    await throttle(() => {});
    const waiting = throttle(() => 'ran');
    await delay(100);
    controller.abort('stop');
    nodeProcess.off('warning', onWarning);

    await expect(waiting).rejects.toBe('stop');
    expect(warnings).toEqual([]);
  });

  it('does not overflow the timer when a pause is longer than the timer limit', async () => {
    const warnings: string[] = [];
    const onWarning = (warning: Error) => warnings.push(warning.name);
    nodeProcess.on('warning', onWarning);
    const controller = new AbortController();
    const throttle = throttledQueue({ signal: controller.signal });

    const pausing = throttle(() => {
      throw new RetryError({ pauseQueue: true, retryAfter: 2 ** 32 });
    });
    await delay(100);
    controller.abort('stop');
    nodeProcess.off('warning', onWarning);

    await expect(pausing).rejects.toBe('stop');
    expect(warnings).toEqual([]);
  });
});

describe('clock changes', () => {

  it('keeps running when the system clock moves back', async () => {
    const interval = 50;
    const throttle = throttledQueue({ maxPerInterval: 1, interval });
    await throttle(() => {});
    const realNow = Date.now.bind(Date);
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() - 60 * 60 * 1000);

    const result = await Promise.race([throttle(() => 'ran'), delay(interval * 5).then(() => 'stalled')]);
    clock.mockRestore();

    expect(result).toBe('ran');
  });
});

describe('memory', () => {
  const collectGarbage = (globalThis as unknown as { gc: () => void }).gc;

  /**
   * V8 keeps the target of a new WeakRef alive until the current task ends, so the check waits for a new task.
   */
  const isCollected = async (ref: WeakRef<object>) => {
    await delay(0);
    collectGarbage();
    return ref.deref() === undefined;
  };

  it('releases an execution that succeeded with long-lived signals', async () => {
    const queueController = new AbortController();
    const sharedController = new AbortController();
    const throttle = throttledQueue({ signal: queueController.signal });

    const ref = await (async () => {
      const state = {};
      await throttle(() => {}, { state, signal: sharedController.signal });
      return new WeakRef(state);
    })();

    expect(await isCollected(ref)).toBe(true);
  });

  it('releases an execution that was cancelled while it waited', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000 });
    const sharedController = new AbortController();
    await throttle(() => {});

    const ref = await (async () => {
      const state = {};
      const controller = new AbortController();
      const signal = AbortSignal.any([controller.signal, sharedController.signal]);
      const waiting = throttle(() => {}, { state, signal });
      controller.abort('stop');
      await waiting.catch(() => {});
      return new WeakRef(state);
    })();

    expect(await isCollected(ref)).toBe(true);
  });

  it('releases an execution that used up its retries', async () => {
    const sharedController = new AbortController();
    const throttle = throttledQueue({ maxRetries: 2 });

    const ref = await (async () => {
      const state = {};
      await throttle(() => {
        throw new RetryError({ retryAfter: 1 });
      }, { state, signal: sharedController.signal }).catch(() => {});
      return new WeakRef(state);
    })();

    expect(await isCollected(ref)).toBe(true);
  });
});

describe('performance', () => {

  it('cancels 100,000 waiting functions in linear time', async () => {
    const controller = new AbortController();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000, signal: controller.signal });
    const results = Array.from({ length: 100_000 }, () => throttle(() => {}).catch(() => {}));

    const start = performance.now();
    controller.abort('stop');
    const elapsed = performance.now() - start;
    await Promise.all(results);

    expect(elapsed).toBeLessThan(1000);
  });

  it('cancels 100,000 waiting functions in reverse order in linear time', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 60 * 60 * 1000 });
    const controllers = Array.from({ length: 100_000 }, () => new AbortController());
    const results = controllers.map((controller) => throttle(() => {}, { signal: controller.signal }).catch(() => {}));

    const start = performance.now();
    controllers.reverse().forEach((controller) => controller.abort('stop'));
    const elapsed = performance.now() - start;
    await Promise.all(results);

    expect(elapsed).toBeLessThan(1000);
  });

  it('runs 100,000 functions in linear time', async () => {
    const throttle = throttledQueue({ maxPerInterval: 1000, interval: 1 });
    const start = performance.now();

    await Promise.all(Array.from({ length: 100_000 }, () => throttle(() => {})));

    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe.concurrent('retry order', () => {

  it('retries the function that paused the queue before a function that retried during the pause', async () => {
    const throttle = throttledQueue();
    const started: string[] = [];
    const attempts = new Map<string, number>();
    const run = (name: string, error: RetryError, delayMs: number) => async () => {
      const attempt = (attempts.get(name) ?? 0) + 1;
      attempts.set(name, attempt);
      started.push(`${name}${attempt}`);
      if (attempt === 1) {
        await delay(delayMs);
        throw error;
      }
    };

    await Promise.all([
      throttle(run('A', new RetryError({ pauseQueue: true, retryAfter: 100 }), 0)),
      throttle(run('B', new RetryError({ retryAfter: 20 }), 10)),
    ]);

    expect(started).toEqual(['A1', 'B1', 'A2', 'B2']);
  });

  it('retries functions in the order that they were enqueued', async () => {
    const throttle = throttledQueue({ maxPerInterval: 3, interval: 100 });
    const started: string[] = [];
    const attempts = new Map<number, number>();

    await Promise.all([1, 2, 3].map((n) => throttle(() => {
      const attempt = (attempts.get(n) ?? 0) + 1;
      attempts.set(n, attempt);
      started.push(`${n}-${attempt}`);
      if (attempt === 1) {
        throw new RetryError({ retryAfter: 10 });
      }
    })));

    expect(started).toEqual(['1-1', '2-1', '3-1', '1-2', '2-2', '3-2']);
  });
});

describe.concurrent('pause limits', () => {

  it('pauses the queue when the function that paused it has no retries left', async () => {
    const throttle = throttledQueue({ maxRetriesWithPauses: 0 });
    const start = Date.now();

    const pausing = throttle(() => {
      throw new RetryError({ pauseQueue: true, retryAfter: 200 });
    });
    await expect(pausing).rejects.toBeInstanceOf(RetryError);
    const nextStart = await throttle(() => Date.now() - start);

    expect(nextStart).toBeGreaterThanOrEqual(200 - TIMER_SLACK);
  });

  it('rejects with the RetryError after maxRetriesWithPauses pauses', async () => {
    const throttle = throttledQueue({ maxRetriesWithPauses: 2 });
    let attempts = 0;

    const result = throttle(() => {
      attempts++;
      throw new RetryError({ pauseQueue: true, retryAfter: 1 });
    });

    await expect(result).rejects.toBeInstanceOf(RetryError);
    expect(attempts).toBe(3);
  });
});

describe.concurrent('branded errors without options', () => {

  it('retries an error that has the RetryError brand but no options', async () => {
    const throttle = throttledQueue({ interval: 10 });
    let attempts = 0;

    const result = await throttle(() => {
      attempts++;
      if (attempts === 1) {
        throw Object.defineProperty(new Error('retry'), Symbol.for('throttled-queue.RetryError'), { value: true });
      }
      return 'done';
    });

    expect(result).toBe('done');
    expect(attempts).toBe(2);
  });
});

/**
 * Fake timers make start times exact. They replace global timers, so these tests cannot run at the same time as others.
 */
describe('timing with fake timers', () => {
  const useFakeClock = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });

  const recordStarts = (throttle: ReturnType<typeof throttledQueue>, count: number) => {
    const origin = performance.now();
    const starts: number[] = [];
    const done = Promise.all(Array.from({ length: count }, () => throttle(() => {
      starts.push(performance.now() - origin);
    })));
    return { starts, done };
  };

  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts at most maxPerInterval functions in each interval', async () => {
    useFakeClock();
    const { starts, done } = recordStarts(throttledQueue({ maxPerInterval: 2, interval: 100 }), 6);

    await vi.advanceTimersByTimeAsync(500);
    await done;

    expect(starts).toEqual([0, 0, 100, 100, 200, 200]);
  });

  it('starts every function at once when there is no interval', async () => {
    useFakeClock();
    const { starts, done } = recordStarts(throttledQueue(), 5);

    await vi.advanceTimersByTimeAsync(0);
    await done;

    expect(starts).toEqual([0, 0, 0, 0, 0]);
  });

  it('spaces evenly spaced functions by an equal share of the interval', async () => {
    useFakeClock();
    const { starts, done } = recordStarts(throttledQueue({ maxPerInterval: 4, interval: 100, evenlySpaced: true }), 5);

    await vi.advanceTimersByTimeAsync(500);
    await done;

    expect(starts).toEqual([0, 25, 50, 75, 100]);
  });

  it('holds functions that were enqueued during a pause until the pause ends', async () => {
    useFakeClock();
    const throttle = throttledQueue();
    let paused = false;
    const origin = performance.now();

    const pausing = throttle(() => {
      if (!paused) {
        paused = true;
        throw new RetryError({ pauseQueue: true, retryAfter: 100 });
      }
    });
    await vi.advanceTimersByTimeAsync(10);
    const waiting = throttle(() => performance.now() - origin);
    await vi.advanceTimersByTimeAsync(200);

    await pausing;
    expect(await waiting).toBe(100);
  });

  it('starts the next function when the timer fires at the end of a fractional interval', async () => {
    useFakeClock();
    await vi.advanceTimersByTimeAsync(0.4);
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 0.3 });
    let ran = 0;

    void throttle(() => {
      ran++;
    });
    void throttle(() => {
      ran++;
    });
    await vi.advanceTimersByTimeAsync(0.3);

    expect(ran).toBe(2);
  });

  it('waits for the next interval when functions arrive after the queue empties', async () => {
    useFakeClock();
    const throttle = throttledQueue({ maxPerInterval: 2, interval: 100 });
    const origin = performance.now();
    await Promise.all([throttle(() => {}), throttle(() => {})]);

    await vi.advanceTimersByTimeAsync(60);
    const late = throttle(() => performance.now() - origin);
    await vi.advanceTimersByTimeAsync(100);

    expect(await late).toBe(100);
  });

  it('starts one function per tick when maxPerInterval is set without an interval', async () => {
    useFakeClock();
    const { starts, done } = recordStarts(throttledQueue({ maxPerInterval: 1 }), 3);

    await vi.advanceTimersByTimeAsync(10);
    await done;

    expect(starts).toEqual([0, 0, 0]);
  });

  it('holds functions that already wait when a function pauses the queue', async () => {
    useFakeClock();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 10 });
    const origin = performance.now();
    const starts: string[] = [];
    let paused = false;

    const pausing = throttle(() => {
      starts.push(`A@${performance.now() - origin}`);
      if (!paused) {
        paused = true;
        throw new RetryError({ pauseQueue: true, retryAfter: 100 });
      }
    });
    const waiting = throttle(() => {
      starts.push(`B@${performance.now() - origin}`);
    });
    await vi.advanceTimersByTimeAsync(200);
    await Promise.all([pausing, waiting]);

    expect(starts).toEqual(['A@0', 'A@100', 'B@110']);
  });

  it('leaves no timers after cancelling every waiting function', async () => {
    useFakeClock();
    const controller = new AbortController();
    const throttle = throttledQueue({ maxPerInterval: 1, interval: 1000, signal: controller.signal });
    const results = [throttle(() => {}), throttle(() => {}), throttle(() => {})].map((p) => p.catch(() => {}));
    await vi.advanceTimersByTimeAsync(0);

    controller.abort('stop');
    await Promise.all(results);

    expect(vi.getTimerCount()).toBe(0);
  });
});
