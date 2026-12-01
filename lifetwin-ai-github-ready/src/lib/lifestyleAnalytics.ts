import type { HealthMeasurement } from '../types/lifetwin';

export type MetricKey = 'sleepHours' | 'exerciseMinutes' | 'moodScore' | 'energyScore' | 'steps' | 'waterLiters';

export interface MetricComparison {
  current: number | null;
  previous: number | null;
  delta: number | null;
  direction: 'up' | 'down' | 'steady' | 'none';
  samples: number[];
}

export interface WeeklyReport {
  current: Record<'sleepHours' | 'exerciseMinutes' | 'moodScore' | 'waterLiters', number | null>;
  previous: Record<'sleepHours' | 'exerciseMinutes' | 'moodScore' | 'waterLiters', number | null>;
}

export interface SleepMoodCorrelation {
  restedMood: number | null;
  shorterMood: number | null;
  restedDays: number;
  shorterDays: number;
}

export function mean(values: Array<number | null | undefined>): number | null {
  const valid = values.filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  return valid.length ? Number((valid.reduce((sum, value) => sum + value, 0) / valid.length).toFixed(1)) : null;
}

export function isoDay(date: Date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function shiftDay(day: string, offset: number): string {
  const date = new Date(day + 'T12:00:00');
  date.setDate(date.getDate() + offset);
  return isoDay(date);
}

export function validMeasurements(records: HealthMeasurement[]): HealthMeasurement[] {
  return records.filter((record) => !record.isRejected).slice().sort((a, b) => a.dateKey.localeCompare(b.dateKey));
}

export function measurementForDay(records: HealthMeasurement[], day: string): HealthMeasurement | undefined {
  return validMeasurements(records).filter((record) => record.dateKey === day).slice(-1)[0];
}

export function compareSevenDayMetric(
  records: HealthMeasurement[],
  key: MetricKey,
  today: string = isoDay()
): MetricComparison {
  const sorted = validMeasurements(records);
  const currentDays = Array.from({ length: 7 }, (_, index) => shiftDay(today, index - 6));
  const previousDays = Array.from({ length: 7 }, (_, index) => shiftDay(today, index - 13));
  const pick = (day: string) => sorted.filter((record) => record.dateKey === day).slice(-1)[0]?.[key] as number | null | undefined;
  const currentValues = currentDays.map(pick).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const previousValues = previousDays.map(pick).filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const current = mean(currentValues);
  const previous = mean(previousValues);
  const delta = current !== null && previous !== null ? Number((current - previous).toFixed(1)) : null;
  return { current, previous, delta, direction: delta === null ? 'none' : Math.abs(delta) < 0.05 ? 'steady' : delta > 0 ? 'up' : 'down', samples: currentValues };
}

export function getHabitStreak(records: HealthMeasurement[], habit: string, today: string = isoDay()): { current: number; best: number } {
  const byDay = new Map(validMeasurements(records).map((record) => [record.dateKey, record]));
  let current = 0;
  let cursor = byDay.has(today) ? today : shiftDay(today, -1);
  while (byDay.get(cursor)?.habits.includes(habit)) {
    current += 1;
    cursor = shiftDay(cursor, -1);
  }
  const days = Array.from(byDay.keys()).sort();
  let best = 0;
  let run = 0;
  let previous = '';
  for (const day of days) {
    if (byDay.get(day)?.habits.includes(habit)) {
      run = previous && shiftDay(previous, 1) === day ? run + 1 : 1;
      best = Math.max(best, run);
    } else run = 0;
    previous = day;
  }
  return { current, best };
}

export function getSleepMoodCorrelation(records: HealthMeasurement[]): SleepMoodCorrelation {
  const valid = validMeasurements(records);
  const rested = valid.filter((record) => (record.sleepHours ?? 0) >= 7 && record.moodScore !== null);
  const shorter = valid.filter((record) => (record.sleepHours ?? 0) < 7 && record.sleepHours !== null && record.moodScore !== null);
  return {
    restedMood: mean(rested.map((record) => record.moodScore)),
    shorterMood: mean(shorter.map((record) => record.moodScore)),
    restedDays: rested.length,
    shorterDays: shorter.length,
  };
}

export function getWeeklyReport(records: HealthMeasurement[], today: string = isoDay()): WeeklyReport {
  const valid = validMeasurements(records);
  const days = (back: number) => Array.from({ length: 7 }, (_, index) => shiftDay(today, index - (back + 6)));
  const averageFor = (key: keyof WeeklyReport['current'], range: string[]) =>
    mean(range.map((day) => valid.filter((record) => record.dateKey === day).slice(-1)[0]?.[key] as number | null | undefined));
  const currentDays = days(0);
  const previousDays = days(7);
  return {
    current: {
      sleepHours: averageFor('sleepHours', currentDays),
      exerciseMinutes: averageFor('exerciseMinutes', currentDays),
      moodScore: averageFor('moodScore', currentDays),
      waterLiters: averageFor('waterLiters', currentDays),
    },
    previous: {
      sleepHours: averageFor('sleepHours', previousDays),
      exerciseMinutes: averageFor('exerciseMinutes', previousDays),
      moodScore: averageFor('moodScore', previousDays),
      waterLiters: averageFor('waterLiters', previousDays),
    },
  };
}

export function getThirtyDaySeries(records: HealthMeasurement[], today: string = isoDay()) {
  const valid = validMeasurements(records);
  return Array.from({ length: 30 }, (_, index) => {
    const dateKey = shiftDay(today, index - 29);
    const entry = valid.filter((record) => record.dateKey === dateKey).slice(-1)[0];
    return {
      dateKey,
      date: dateKey.slice(5),
      sleepHours: entry?.sleepHours ?? null,
      moodScore: entry?.moodScore ?? null,
      energyScore: entry?.energyScore ?? null,
    };
  });
}

export function getExerciseByWeek(records: HealthMeasurement[], weeks: number = 8, today: string = isoDay()) {
  const valid = validMeasurements(records);
  return Array.from({ length: weeks }, (_, index) => {
    const end = shiftDay(today, -(weeks - index - 1) * 7);
    const start = shiftDay(end, -6);
    const values = valid.filter((record) => record.dateKey >= start && record.dateKey <= end).map((record) => record.exerciseMinutes);
    return { week: start.slice(5), minutes: mean(values) === null ? 0 : values.reduce((sum, value) => sum + (value ?? 0), 0) };
  });
}
