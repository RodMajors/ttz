import { TZDate } from "@date-fns/tz";
import { addDays, addMilliseconds, addMinutes, compareAsc, differenceInMinutes, format, type Locale } from "date-fns";
import { zhCN } from "date-fns/locale";

/** Canonical civil time zone for TTZ activities, schedules, and UI date rendering. */
export const TTZ_TIME_ZONE = "Asia/Shanghai";

/** Formats an instant using TTZ's fixed UTC+8 time zone, independent of host/browser settings. */
export function formatTtzDateTime(
  value: string | Date | number,
  pattern = "yyyy-MM-dd HH:mm:ss",
  locale: Locale = zhCN,
) {
  const zonedDate = asTtzDate(value);
  return format(zonedDate, pattern, { locale });
}

/** Converts a datetime-local field value into an ISO instant interpreted as Asia/Shanghai wall time. */
export function ttzDateTimeInputToIso(value: string): string | null {
  const date = parseTtzDateTimeInput(value);
  return date ? new Date(date.getTime()).toISOString() : null;
}

/** Formats an ISO instant for a datetime-local input in Asia/Shanghai. */
export function isoToTtzDateTimeInput(value: string | Date): string {
  return formatTtzDateTime(value, "yyyy-MM-dd'T'HH:mm");
}

/** Formats an Asia/Shanghai wall-clock date without interpreting it as host-local time. */
export function formatTtzDateTimeInput(
  value: string,
  pattern = "yyyy年M月d日 EEEE HH:mm",
  locale: Locale = zhCN,
): string {
  const date = parseTtzDateTimeInput(value);
  return date ? format(date, pattern, { locale }) : "";
}

/** Adds elapsed minutes to a datetime-local value while keeping its Asia/Shanghai wall-clock representation. */
export function shiftTtzDateTimeInput(value: string, minutes: number): string {
  const date = parseTtzDateTimeInput(value);
  return date ? format(addMinutes(date, minutes), "yyyy-MM-dd'T'HH:mm") : "";
}

/** Adds elapsed minutes to an instant and returns the resulting ISO timestamp. */
export function addMinutesToIso(value: string | Date, minutes: number): string {
  return new Date(addMinutes(asTtzDate(value), minutes).getTime()).toISOString();
}

/** Adds elapsed minutes to a date and preserves the resulting instant. */
export function addMinutesToDate(value: string | Date, minutes: number): Date {
  return new Date(addMinutes(asTtzDate(value), minutes).getTime());
}

/** Adds elapsed milliseconds to an instant and returns a native Date for APIs such as Prisma. */
export function addMillisecondsToDate(value: string | Date | number, milliseconds: number): Date {
  return new Date(addMilliseconds(asTtzDate(value), milliseconds).getTime());
}

/** Returns today's date in the TTZ civil time zone. */
export function todayTtzDate(): string {
  return formatTtzDateTime(new Date(), "yyyy-MM-dd");
}

/** Shifts a date-only value by calendar days in the TTZ civil time zone. */
export function shiftTtzDate(value: string, days: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day] = match;
  const date = new TZDate(Number(year), Number(month) - 1, Number(day), 12, 0, TTZ_TIME_ZONE);
  if (date.getFullYear() !== Number(year) || date.getMonth() !== Number(month) - 1 || date.getDate() !== Number(day)) {
    return null;
  }
  return format(addDays(date, days), "yyyy-MM-dd");
}

/** Compares two instants without relying on the host machine's local time zone. */
export function isSameOrAfter(left: string | Date, right: string | Date): boolean {
  return compareAsc(new Date(left), new Date(right)) >= 0;
}

/** Compares two instants without relying on the host machine's local time zone. */
export function isAfter(left: string | Date, right: string | Date): boolean {
  return compareAsc(new Date(left), new Date(right)) > 0;
}

/** Returns elapsed whole minutes between two instants. */
export function minutesBetween(later: string | Date, earlier: string | Date): number {
  return differenceInMinutes(new Date(later), new Date(earlier));
}

/** Parses a datetime-local value as an Asia/Shanghai wall-clock date. */
export function parseTtzDateTimeInput(value: string): TZDate | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const date = new TZDate(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    0,
    0,
    TTZ_TIME_ZONE,
  );
  if (
    date.getFullYear() !== Number(year) ||
    date.getMonth() !== Number(month) - 1 ||
    date.getDate() !== Number(day) ||
    date.getHours() !== Number(hour) ||
    date.getMinutes() !== Number(minute)
  ) {
    return null;
  }
  return date;
}

function asTtzDate(value: string | Date | number) {
  const instant =
    typeof value === "string" ? new Date(value).getTime() : value instanceof Date ? value.getTime() : value;
  const date = new TZDate(instant, TTZ_TIME_ZONE);
  if (Number.isNaN(date.getTime())) throw new RangeError("Invalid date value");
  return date;
}
