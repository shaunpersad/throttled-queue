function getNumber(num: number | string): number {
  if (typeof num === 'number') {
    return num;
  }
  const numFromStr = Number(num);
  if (!Number.isFinite(numFromStr)) {
    throw new Error(`"${num}" is not a valid number.`);
  }
  return numFromStr;
}

export function seconds(numSeconds: number | string): number {
  return getNumber(numSeconds) * 1000;
}

export function minutes(numMinutes: number | string): number {
  return getNumber(numMinutes) * seconds(60);
}

export function hours(numHours: number | string): number {
  return getNumber(numHours) * minutes(60);
}
