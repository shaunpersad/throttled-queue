import { describe, expect, it } from 'vitest';
import { createLinkedList } from './linkedList';

const drainAll = <Value>(list: ReturnType<typeof createLinkedList<Value>>) => {
  const values: Value[] = [];
  let value = list.shift();
  while (value !== undefined) {
    values.push(value);
    value = list.shift();
  }
  return values;
};

describe('createLinkedList', () => {

  it('shifts values in the order that push added them', () => {
    const list = createLinkedList<number>();
    list.push(1);
    list.push(2);
    list.push(3);

    expect(drainAll(list)).toEqual([1, 2, 3]);
  });

  it('inserts a value before the first value that goes after it', () => {
    const list = createLinkedList<number>();
    list.push(1);
    list.push(3);

    list.insertBeforeFirst((other) => other > 2, 2);

    expect(drainAll(list)).toEqual([1, 2, 3]);
  });

  it('inserts a value at the end when no value goes after it', () => {
    const list = createLinkedList<number>();
    list.push(1);

    list.insertBeforeFirst(() => false, 2);

    expect(drainAll(list)).toEqual([1, 2]);
  });

  it('removes a node from the middle', () => {
    const list = createLinkedList<number>();
    list.push(1);
    const middle = list.push(2);
    list.push(3);

    list.remove(middle);

    expect(list.size()).toBe(2);
    expect(drainAll(list)).toEqual([1, 3]);
  });

  it('returns undefined and keeps a size of 0 when it shifts an empty list', () => {
    const list = createLinkedList<number>();

    expect(list.shift()).toBeUndefined();
    expect(list.size()).toBe(0);
  });
});
