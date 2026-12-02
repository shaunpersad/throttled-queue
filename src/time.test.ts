import { describe, expect, it } from 'vitest';
import { hours, minutes, seconds } from './time';

describe('seconds, minutes, and hours', () => {

  it.each([
    [seconds, 2, 2000],
    [minutes, 2, 120_000],
    [hours, 2, 7_200_000],
    [seconds, '1.5', 1500],
  ] as const)('converts %o of %o to %i milliseconds', (convert, input, expected) => {
    expect(convert(input)).toBe(expected);
  });

  it.each(['', ' ', 'abc', 'Wed, 21 Oct 2026 07:28:00 GMT'])('throws for the string %o', (input) => {
    expect(() => seconds(input)).toThrow(`"${input}" is not a valid number.`);
  });
});
