// Какие занятия у групп были (или будут) в конкретные даты: слоты расписания плюс
// разовые занятия, на которые перенесли урок. Чистые функции без БД, тесты — lesson-occurrences.test.ts.
// Отсюда же — «незаполненные» занятия: прошли, но учитель не отметил учеников и не отменил/перенёс.
import { slotRunsOn, type SlotSpan } from "./payroll-calc.ts";

export type OccSlot = SlotSpan & { id: string; startTime: string; groupId: string };
export type OccGroup = { id: string; startDate?: Date | null };
// Разовое занятие после переноса: запись LessonSession с movedFrom
export type MovedIn = { lessonId: string; date: Date; movedFrom: Date; movedTime: string | null };

export type Occurrence = {
  lessonId: string;
  groupId: string;
  date: Date; // UTC-полночь
  iso: string; // YYYY-MM-DD
  time: string; // HH:MM
  movedFrom: string | null; // iso исходной даты, если это перенесённое занятие
};

export const isoOf = (d: Date) => d.toISOString().slice(0, 10);
export const dowOf = (d: Date) => d.getUTCDay() || 7; // 1 = Пн … 7 = Вс
export const occKey = (lessonId: string, iso: string) => `${lessonId}|${iso}`;

// Все занятия в полуинтервале [from, to) (даты — UTC-полночь).
export function occurrencesBetween(
  slots: OccSlot[],
  groups: OccGroup[],
  moved: MovedIn[],
  from: Date,
  to: Date
): Occurrence[] {
  const start = new Map(groups.map((g) => [g.id, g.startDate ?? null]));
  const slotById = new Map(slots.map((s) => [s.id, s]));
  const out: Occurrence[] = [];
  const d = new Date(from);
  while (d < to) {
    const dow = dowOf(d);
    for (const s of slots) {
      if (s.dayOfWeek !== dow || !slotRunsOn(d, s, start.get(s.groupId))) continue;
      out.push({ lessonId: s.id, groupId: s.groupId, date: new Date(d), iso: isoOf(d), time: s.startTime, movedFrom: null });
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  for (const m of moved) {
    if (m.date < from || m.date >= to) continue;
    const s = slotById.get(m.lessonId);
    if (!s) continue;
    // На день, где у слота и так занятие, перенос запрещён — но если такое есть, не дублируем столбец
    if (out.some((o) => o.lessonId === m.lessonId && o.iso === isoOf(m.date))) continue;
    out.push({
      lessonId: m.lessonId,
      groupId: s.groupId,
      date: new Date(m.date),
      iso: isoOf(m.date),
      time: m.movedTime || s.startTime,
      movedFrom: isoOf(m.movedFrom),
    });
  }
  out.sort((a, b) => a.date.getTime() - b.date.getTime() || a.time.localeCompare(b.time));
  return out;
}

// Занятие уже началось (по часам школы): сегодняшнее — с времени начала.
export function isPast(o: { iso: string; time: string }, todayIso: string, nowHHMM: string): boolean {
  return o.iso < todayIso || (o.iso === todayIso && o.time <= nowHHMM);
}

// Прошедшие занятия, по которым нет ни отметок, ни отмены/переноса.
export function unfilled(occ: Occurrence[], marked: Set<string>, closed: Set<string>, todayIso: string, nowHHMM: string): Occurrence[] {
  return occ.filter((o) => isPast(o, todayIso, nowHHMM) && !marked.has(occKey(o.lessonId, o.iso)) && !closed.has(occKey(o.lessonId, o.iso)));
}

// Можно ли перенести занятие слота на эту дату: не на саму себя и не на день,
// где у этого слота и так идёт занятие (там свои отметки — они бы смешались).
export function moveTargetProblem(slot: OccSlot, group: OccGroup, fromIso: string, toIso: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(toIso)) return "Укажите новую дату";
  const to = new Date(toIso + "T00:00:00.000Z");
  if (Number.isNaN(to.getTime())) return "Укажите новую дату";
  if (toIso === fromIso) return "Новая дата совпадает с исходной";
  if (dowOf(to) === slot.dayOfWeek && slotRunsOn(to, slot, group.startDate ?? null))
    return "В этот день у группы и так занятие по расписанию — выберите другой день";
  return null;
}
