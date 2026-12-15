export type CommitmentScheduleType = 'monthly' | 'every_30_days';

export interface CommitmentSchedule {
  scheduleType?: CommitmentScheduleType;
  startDate?: string;
  dayOfMonth?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const THIRTY_DAYS_MS = 30 * DAY_MS;

function parseDateOnly(value: string): number | null {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const timestamp = Date.UTC(year, month - 1, day);
  const parsed = new Date(timestamp);
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    return null;
  }
  return timestamp;
}

function formatDateOnly(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function parseMonthStart(monthStr: string): { year: number; month: number; timestamp: number; lastDay: number } | null {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return {
    year,
    month,
    timestamp: Date.UTC(year, month - 1, 1),
    lastDay: new Date(Date.UTC(year, month, 0)).getUTCDate(),
  };
}

export function isValidCommitmentStartDate(value: string): boolean {
  return parseDateOnly(value) !== null;
}

export function getCommitmentDueDatesInMonth(
  schedule: CommitmentSchedule,
  monthStr: string
): string[] {
  const month = parseMonthStart(monthStr);
  if (!month) return [];

  if (schedule.scheduleType !== 'every_30_days') {
    const day = Math.max(1, Math.min(31, Number(schedule.dayOfMonth) || 1));
    return [`${monthStr}-${String(Math.min(day, month.lastDay)).padStart(2, '0')}`];
  }

  const start = parseDateOnly(String(schedule.startDate || ''));
  if (start === null) return [];
  const monthEnd = Date.UTC(month.year, month.month - 1, month.lastDay);
  if (start > monthEnd) return [];

  const firstIndex = Math.max(0, Math.ceil((month.timestamp - start) / THIRTY_DAYS_MS));
  const dueDates: string[] = [];
  for (let due = start + firstIndex * THIRTY_DAYS_MS; due <= monthEnd; due += THIRTY_DAYS_MS) {
    dueDates.push(formatDateOnly(due));
  }
  return dueDates;
}

export function isCommitmentDueOnDate(
  schedule: CommitmentSchedule,
  dateStr: string
): boolean {
  return getCommitmentDueDatesInMonth(schedule, dateStr.slice(0, 7)).includes(dateStr);
}

export function getNextCommitmentDueDateOnOrAfter(
  schedule: CommitmentSchedule,
  dateStr: string
): string | null {
  const target = parseDateOnly(dateStr);
  if (target === null) return null;

  if (schedule.scheduleType === 'every_30_days') {
    const start = parseDateOnly(String(schedule.startDate || ''));
    if (start === null) return null;
    const cycle = Math.max(0, Math.ceil((target - start) / THIRTY_DAYS_MS));
    return formatDateOnly(start + cycle * THIRTY_DAYS_MS);
  }

  const day = Math.max(1, Math.min(31, Number(schedule.dayOfMonth) || 1));
  const targetDate = new Date(target);
  for (let offset = 0; offset <= 120; offset++) {
    const monthStart = Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth() + offset, 1);
    const year = new Date(monthStart).getUTCFullYear();
    const monthIndex = new Date(monthStart).getUTCMonth();
    const lastDay = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
    const dueDate = Date.UTC(year, monthIndex, Math.min(day, lastDay));
    if (dueDate >= target) return formatDateOnly(dueDate);
  }
  return null;
}
