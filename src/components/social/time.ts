// Posting times. The evening is when most people scroll, so 8 PM is one tap.
const EVENING = 20;

/** The next 8 PM that is at least 15 minutes away, which leaves Instagram time to get ready. */
export function nextEvening(now: Date): Date {
  const at = new Date(now);
  at.setHours(EVENING, 0, 0, 0);
  if (at.getTime() - now.getTime() < 15 * 60_000) at.setDate(at.getDate() + 1);
  return at;
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

export function whenLabel(at: Date, now: Date): string {
  const time = at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase().replace(":00", "");
  const day = (n: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + n);
  if (sameDay(at, now)) return `Today, ${time}`;
  if (sameDay(at, day(1))) return `Tomorrow, ${time}`;
  if (sameDay(at, day(-1))) return `Yesterday, ${time}`;
  return `${at.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })}, ${time}`;
}

/** The value a datetime-local field wants: this phone's own time, without a zone. */
export function fieldValue(at: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}T${p(at.getHours())}:${p(at.getMinutes())}`;
}

/** The two lines inside a postmark: "8 PM" and "25 DEC". */
export function markTime(at: Date): { time: string; day: string } {
  return {
    time: at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true }).toUpperCase().replace(":00", ""),
    day: at.toLocaleDateString("en-GB", { day: "numeric", month: "short" }).toUpperCase().replace("SEPT", "SEP"),
  };
}
