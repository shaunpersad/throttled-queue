import { afterEach, describe, expect, it, vi } from 'vitest';
import { now, setTimer } from './timer';

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe('setTimer', () => {

  it('calls the callback at the given time and not before', async () => {
    const target = now() + 50;

    const calledAt = await new Promise<number>((resolve) => {
      setTimer(() => resolve(now()), target);
    });

    expect(calledAt).toBeGreaterThanOrEqual(target);
  });

  it('calls the callback asynchronously when the time has passed', async () => {
    let called = false;

    setTimer(() => {
      called = true;
    }, now() - 1000);

    expect(called).toBe(false);
    await delay(10);
    expect(called).toBe(true);
  });

  it('does not call the callback after it is cancelled', async () => {
    let called = false;

    const cancel = setTimer(() => {
      called = true;
    }, now() + 10);
    cancel();
    await delay(50);

    expect(called).toBe(false);
  });

  describe('with fake timers', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('waits the full time when the delay is longer than the timer limit', () => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
      const delayMs = 2 ** 32;
      let called = false;

      setTimer(() => {
        called = true;
      }, now() + delayMs);
      vi.advanceTimersByTime(delayMs - 1);
      const calledEarly = called;
      vi.advanceTimersByTime(1);

      expect(calledEarly).toBe(false);
      expect(called).toBe(true);
    });
  });
});
