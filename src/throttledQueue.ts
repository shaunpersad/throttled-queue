import { RetryError } from './RetryError';
import { createSignalGroup } from './signalGroup';

export { RetryError } from './RetryError';
export type { RetryErrorOptions } from './RetryError';
export { seconds, minutes, hours } from './time';

export type QueueItemContext<State> = {
  /**
   * The time that the current interval started, in milliseconds since the epoch.
   */
  intervalStart: number,
  /**
   * The `state` option, or an empty object. It stays the same across retries.
   */
  state: State,
  /**
   * Aborts when the execution's signal or the queue's signal aborts.
   */
  signal: AbortSignal,
};

export type QueueItem<State, Return> = (context: QueueItemContext<State>) => Promise<Return> | Return;

export type ThrottledQueueOptions = {
  /**
   * Max number of executions for a given interval.
   */
  maxPerInterval?: number,
  /**
   * Duration in milliseconds.
   */
  interval?: number,
  /**
   * Space out the executions evenly.
   */
  evenlySpaced?: boolean,
  /**
   * How many times an execution can retry without a pause before the queue rejects it with the `RetryError`.
   */
  maxRetries?: number,
  /**
   * How many times an execution can retry with a pause before the queue rejects it with the `RetryError`.
   */
  maxRetriesWithPauses?: number,
  /**
   * Cancels every execution in the queue, and every later call.
   */
  signal?: AbortSignal,
};

export type EnqueueOptions<State> = {
  /**
   * Cancels this execution.
   */
  signal?: AbortSignal,
  /**
   * An object that the function gets in its context. It stays the same across retries.
   */
  state?: State,
};

export type Throttle = {
  <Return, State extends object = Record<string, unknown>>(
    fn: QueueItem<State, Return>,
    options?: EnqueueOptions<State>,
  ): Promise<Return>,
  /**
   * The number of functions that wait in the queue, including functions that wait for a pause or a retry.
   */
  readonly size: number,
  /**
   * Resolves when no functions wait in the queue and every promise from the queue has settled.
   */
  onIdle(): Promise<void>,
};

export const DEFAULT_WAIT = 500;
export const DEFAULT_RETRY_LIMIT = 30;

type Execution = {
  run: (context: QueueItemContext<object>) => unknown,
  state: object,
  signals: AbortSignal[],
  controller: AbortController,
  retriesLeft: number,
  retriesWithPausesLeft: number,
  retryTimer?: ReturnType<typeof setTimeout>,
  settled: boolean,
  resolve: (value: unknown) => void,
  reject: (reason: unknown) => void,
};

type NumericOption = 'maxPerInterval' | 'interval' | 'maxRetries' | 'maxRetriesWithPauses';
type NumericOptions = Required<Pick<ThrottledQueueOptions, NumericOption>>;

function validateOptions(options: NumericOptions) {
  const problems: Array<[boolean, string]> = [
    [options.maxPerInterval < 1, '"maxPerInterval" must be a positive integer.'],
    [options.interval < 0, '"interval" cannot be negative.'],
    [options.maxRetries < 0, '"maxRetries" cannot be negative.'],
    [options.maxRetriesWithPauses < 0, '"maxRetriesWithPauses" cannot be negative.'],
  ];
  const problem = problems.find(([invalid]) => invalid);
  if (problem) {
    throw new Error(problem[1]);
  }
}

export function throttledQueue(options: ThrottledQueueOptions = {}): Throttle {
  const {
    evenlySpaced = false,
    maxRetries = DEFAULT_RETRY_LIMIT,
    maxRetriesWithPauses = DEFAULT_RETRY_LIMIT,
    signal: queueSignal,
  } = options;
  let { interval = 0, maxPerInterval = Infinity } = options;
  validateOptions({ maxPerInterval, interval, maxRetries, maxRetriesWithPauses });
  if (evenlySpaced) {
    interval = Math.ceil(interval / maxPerInterval);
    maxPerInterval = 1;
  }
  const defaultRetryWait = options.interval ?? DEFAULT_WAIT;

  const queue: Execution[] = [];
  let numWaitingToRetry = 0;
  let numUnsettled = 0;
  let intervalStart = 0;
  let numStartedInInterval = 0;
  let pausedUntil = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let idleResolvers: Array<() => void> = [];

  const clearTimer = () => {
    clearTimeout(timer);
    timer = undefined;
  };

  const drain = () => {
    clearTimer();
    if (!queue.length) {
      return;
    }
    const now = Date.now();
    if (now < pausedUntil) {
      timer = setTimeout(drain, pausedUntil - now);
      return;
    }
    if (now - intervalStart >= interval) {
      intervalStart = now;
      numStartedInInterval = 0;
    }
    while (queue.length && numStartedInInterval < maxPerInterval) {
      numStartedInInterval++;
      start(queue.shift() as Execution);
    }
    if (queue.length) {
      timer = setTimeout(drain, Math.max(intervalStart + interval - now, 0));
    }
  };

  /**
   * After every drain, a non-empty queue has a timer. So without a timer, nothing else will start the queue.
   */
  const drainIfIdle = () => {
    if (timer === undefined) {
      drain();
    }
  };

  const settle = (execution: Execution) => {
    execution.settled = true;
    signalGroup.remove(execution.signals, execution);
    numUnsettled--;
    if (numUnsettled) {
      return;
    }
    const resolvers = idleResolvers;
    idleResolvers = [];
    resolvers.forEach((resolve) => resolve());
  };

  const removeFromQueue = (execution: Execution) => {
    const index = queue.indexOf(execution);
    if (index === -1) {
      return;
    }
    queue.splice(index, 1);
    if (!queue.length) {
      clearTimer();
    }
  };

  const stopRetryTimer = (execution: Execution) => {
    if (execution.retryTimer === undefined) {
      return;
    }
    clearTimeout(execution.retryTimer);
    execution.retryTimer = undefined;
    numWaitingToRetry--;
  };

  const cancel = (execution: Execution, reason: unknown) => {
    if (execution.settled) {
      return;
    }
    removeFromQueue(execution);
    stopRetryTimer(execution);
    settle(execution);
    execution.controller.abort(reason);
    execution.reject(reason);
  };

  const signalGroup = createSignalGroup(cancel);

  const pauseAndRetry = (execution: Execution, wait: number) => {
    if (execution.retriesWithPausesLeft-- <= 0) {
      return false;
    }
    pausedUntil = Math.max(pausedUntil, Date.now() + wait);
    queue.unshift(execution);
    drain();
    return true;
  };

  const retryAfterWait = (execution: Execution, wait: number) => {
    if (execution.retriesLeft-- <= 0) {
      return false;
    }
    numWaitingToRetry++;
    execution.retryTimer = setTimeout(() => {
      execution.retryTimer = undefined;
      numWaitingToRetry--;
      queue.unshift(execution);
      drainIfIdle();
    }, wait);
    return true;
  };

  const retry = (execution: Execution, err: RetryError) => {
    const wait = err.options.retryAfter ?? defaultRetryWait;
    return err.options.pauseQueue ? pauseAndRetry(execution, wait) : retryAfterWait(execution, wait);
  };

  const succeed = (execution: Execution, value: unknown) => {
    if (execution.settled) {
      return;
    }
    settle(execution);
    execution.resolve(value);
  };

  /**
   * A cancelled execution is already settled, so it ignores errors, including a `RetryError`.
   */
  const fail = (execution: Execution, err: unknown) => {
    if (execution.settled || (RetryError.isRetryError(err) && retry(execution, err))) {
      return;
    }
    settle(execution);
    execution.reject(err);
  };

  const start = (execution: Execution) => {
    const context = {
      intervalStart,
      state: execution.state,
      signal: execution.controller.signal,
    };
    Promise.resolve()
      .then(() => execution.run(context))
      .then((value) => succeed(execution, value), (err) => fail(execution, err));
  };

  const throttle = <Return, State extends object = Record<string, unknown>>(
    fn: QueueItem<State, Return>,
    { signal, state }: EnqueueOptions<State> = {},
  ) => new Promise<Return>((resolve, reject) => {
    const signals = [queueSignal, signal].filter((s): s is AbortSignal => s !== undefined);
    const aborted = signals.find((s) => s.aborted);
    if (aborted) {
      // An abort reason can be any value, and the promise rejects with it unchanged.
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      reject(aborted.reason);
      return;
    }
    const execution: Execution = {
      run: fn as Execution['run'],
      state: state ?? {},
      signals,
      controller: new AbortController(),
      retriesLeft: maxRetries,
      retriesWithPausesLeft: maxRetriesWithPauses,
      settled: false,
      resolve: resolve as (value: unknown) => void,
      reject,
    };
    numUnsettled++;
    signalGroup.add(signals, execution);
    queue.push(execution);
    drainIfIdle();
  });

  const onIdle = () => new Promise<void>((resolve) => {
    if (!numUnsettled) {
      resolve();
      return;
    }
    idleResolvers.push(resolve);
  });

  return Object.defineProperties(throttle, {
    size: { get: () => queue.length + numWaitingToRetry },
    onIdle: { value: onIdle },
  }) as Throttle;
}
