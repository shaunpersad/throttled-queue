import { createLinkedList } from './linkedList';
import type { ListNode } from './linkedList';
import { RetryError } from './RetryError';
import type { RetryErrorOptions } from './RetryError';
import { createSignalGroup } from './signalGroup';
import { now, setTimer } from './timer';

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

/**
 * Retries go to the front of the queue, and a lower rank goes first.
 * The function that paused the queue retries before other retries.
 */
const PAUSE_RANK = 0;
const RETRY_RANK = 1;

type Execution = {
  /**
   * The order in which the execution was first enqueued. Retries with the same rank go in this order.
   */
  seq: number,
  retryRank?: number,
  run: (context: QueueItemContext<object>) => unknown,
  state: object,
  signals: AbortSignal[],
  controller: AbortController,
  retriesLeft: number,
  retriesWithPausesLeft: number,
  /**
   * The execution's place in the queue, while it waits there.
   */
  node?: ListNode<Execution>,
  cancelRetryTimer?: () => void,
  settled: boolean,
  resolve: (value: unknown) => void,
  reject: (reason: unknown) => void,
};

type NumericOption = 'maxPerInterval' | 'interval' | 'maxRetries' | 'maxRetriesWithPauses';
type NumericOptions = Required<Pick<ThrottledQueueOptions, NumericOption>>;

const isCount = (value: number, min: number) => value === Infinity || (Number.isInteger(value) && value >= min);

function validateOptions(options: NumericOptions) {
  const problems: Array<[boolean, string]> = [
    [!isCount(options.maxPerInterval, 1), '"maxPerInterval" must be a positive integer or Infinity.'],
    [
      !(Number.isFinite(options.interval) && options.interval >= 0),
      '"interval" must be a finite number that is not negative.',
    ],
    [!isCount(options.maxRetries, 0), '"maxRetries" must be a non-negative integer or Infinity.'],
    [!isCount(options.maxRetriesWithPauses, 0), '"maxRetriesWithPauses" must be a non-negative integer or Infinity.'],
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
  /**
   * Converts a time on the monotonic clock to milliseconds since the epoch.
   */
  const epochOffset = Date.now() - now();

  const queue = createLinkedList<Execution>();
  let numWaitingToRetry = 0;
  let nextSeq = 0;
  let numUnsettled = 0;
  let intervalStart = -Infinity;
  let numStartedInInterval = 0;
  let pausedUntil = -Infinity;
  let cancelTimer: (() => void) | undefined;
  let idleResolvers: Array<() => void> = [];

  const clearTimer = () => {
    cancelTimer?.();
    cancelTimer = undefined;
  };

  const startNext = () => {
    const execution = queue.shift() as Execution;
    execution.node = undefined;
    execution.retryRank = undefined;
    numStartedInInterval++;
    start(execution);
  };

  const drain = () => {
    clearTimer();
    if (!queue.size()) {
      return;
    }
    const time = now();
    if (time < pausedUntil) {
      cancelTimer = setTimer(drain, pausedUntil);
      return;
    }
    // The same sum as the timer's target, so floating-point rounding cannot make the two disagree.
    if (time >= intervalStart + interval) {
      intervalStart = time;
      numStartedInInterval = 0;
    }
    while (queue.size() && numStartedInInterval < maxPerInterval) {
      startNext();
    }
    if (queue.size()) {
      cancelTimer = setTimer(drain, intervalStart + interval);
    }
  };

  /**
   * After every drain, a non-empty queue has a timer. So without a timer, nothing else will start the queue.
   */
  const drainIfIdle = () => {
    if (cancelTimer === undefined) {
      drain();
    }
  };

  const enqueue = (execution: Execution) => {
    execution.node = queue.push(execution);
  };

  const isRetryAhead = (other: Execution, rank: number, seq: number) => other.retryRank !== undefined
    && (other.retryRank < rank || (other.retryRank === rank && other.seq < seq));

  const enqueueRetry = (execution: Execution, rank: number) => {
    execution.retryRank = rank;
    execution.node = queue.insertBeforeFirst((other) => !isRetryAhead(other, rank, execution.seq), execution);
  };

  const removeFromQueue = (execution: Execution) => {
    if (!execution.node) {
      return;
    }
    queue.remove(execution.node);
    execution.node = undefined;
    if (!queue.size()) {
      clearTimer();
    }
  };

  const stopRetryTimer = (execution: Execution) => {
    if (!execution.cancelRetryTimer) {
      return;
    }
    execution.cancelRetryTimer();
    execution.cancelRetryTimer = undefined;
    numWaitingToRetry--;
  };

  const resolveIdle = () => {
    const resolvers = idleResolvers;
    idleResolvers = [];
    resolvers.forEach((resolve) => resolve());
  };

  /**
   * Settles the promise before `onIdle` resolves, so the promise's handlers run first.
   */
  const settle = (execution: Execution, settlePromise: () => void) => {
    execution.settled = true;
    signalGroup.remove(execution.signals, execution);
    settlePromise();
    numUnsettled--;
    if (!numUnsettled) {
      resolveIdle();
    }
  };

  const cancel = (execution: Execution, reason: unknown) => {
    if (execution.settled) {
      return;
    }
    removeFromQueue(execution);
    stopRetryTimer(execution);
    settle(execution, () => {
      execution.controller.abort(reason);
      execution.reject(reason);
    });
  };

  const signalGroup = createSignalGroup(cancel);

  /**
   * The queue pauses even when the execution has no retries left, because the server still asked for the wait.
   */
  const pauseAndRetry = (execution: Execution, wait: number) => {
    pausedUntil = Math.max(pausedUntil, now() + wait);
    if (execution.retriesWithPausesLeft-- <= 0) {
      return false;
    }
    enqueueRetry(execution, PAUSE_RANK);
    drain();
    return true;
  };

  const retryAfterWait = (execution: Execution, wait: number) => {
    if (execution.retriesLeft-- <= 0) {
      return false;
    }
    numWaitingToRetry++;
    execution.cancelRetryTimer = setTimer(() => {
      execution.cancelRetryTimer = undefined;
      numWaitingToRetry--;
      enqueueRetry(execution, RETRY_RANK);
      drainIfIdle();
    }, now() + wait);
    return true;
  };

  /**
   * A `retryAfter` that is not a number, such as `NaN` from a missing header, uses the default wait.
   */
  const getRetryWait = ({ retryAfter }: RetryErrorOptions) => (
    typeof retryAfter === 'number' && !Number.isNaN(retryAfter) ? Math.max(retryAfter, 0) : defaultRetryWait
  );

  const retry = (execution: Execution, err: RetryError) => {
    // An error with the brand from another copy of the library can lack `options`.
    const retryOptions: RetryErrorOptions = err.options ?? {};
    const wait = getRetryWait(retryOptions);
    return retryOptions.pauseQueue ? pauseAndRetry(execution, wait) : retryAfterWait(execution, wait);
  };

  const succeed = (execution: Execution, value: unknown) => {
    if (execution.settled) {
      return;
    }
    settle(execution, () => execution.resolve(value));
  };

  /**
   * A cancelled execution is already settled, so it ignores errors, including a `RetryError`.
   */
  const fail = (execution: Execution, err: unknown) => {
    if (execution.settled || (RetryError.isRetryError(err) && retry(execution, err))) {
      return;
    }
    settle(execution, () => execution.reject(err));
  };

  const start = (execution: Execution) => {
    const context = {
      intervalStart: epochOffset + intervalStart,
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
      seq: nextSeq++,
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
    enqueue(execution);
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
    size: { get: () => queue.size() + numWaitingToRetry },
    onIdle: { value: onIdle },
  }) as Throttle;
}
