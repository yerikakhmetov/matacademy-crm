import { timingSafeEqual } from "node:crypto";

/** A Kazakh mobile number as 7XXXXXXXXXX (11 digits), or null. */
export function kzPhone(raw: string | null | undefined): string | null {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d[0] === "8") d = "7" + d.slice(1);
  if (d.length === 10) d = "7" + d;
  return /^7\d{10}$/.test(d) ? d : null;
}

/** Every number (student's and parent's) of the offline students the WhatsApp sales bot must never bill. */
export function offlinePhones(students: { phone: string | null; parentPhone: string | null }[]): string[] {
  const out = new Set<string>();
  for (const s of students) {
    for (const p of [s.phone, s.parentPhone]) {
      const d = kzPhone(p);
      if (d) out.add(d);
    }
  }
  return [...out].sort();
}

/** The bot's key from the x-bot-key header: off (false) unless BOT_API_KEY is set and long. */
export function botKeyOk(given: string | null, expected: string | undefined): boolean {
  if (!expected || expected.length < 32 || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
