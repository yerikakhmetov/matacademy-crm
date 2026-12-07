// Незаполненные занятия: прошли, а преподаватель не отметил учеников и не отменил/не перенёс урок.
// Арифметика дат — в ./lesson-occurrences.ts (покрыта тестами), здесь только выборки из БД.
import { prisma } from "./prisma";
import { getSettings } from "./settings";
import { occKey, occurrencesBetween, unfilled, type Occurrence } from "./lesson-occurrences.ts";

export type UnfilledItem = Occurrence & {
  groupName: string;
  groupColor: string;
  room: string;
  teacherId: string | null;
  teacherName: string | null;
};

// Сколько дней назад смотреть по умолчанию: дальше — уже «история», её правит администратор
export const UNFILLED_DAYS = 30;

const DAY = 86_400_000;

// Часы школы: «сегодня» и время сейчас
export async function schoolNowParts() {
  const tz = (await getSettings()).tzOffsetHours;
  const iso = new Date(Date.now() + tz * 3_600_000).toISOString();
  return { todayIso: iso.slice(0, 10), nowHHMM: iso.slice(11, 16) };
}

// groupWhere — условие выборки групп (см. groupWhereFor в lib/curator.ts)
export async function loadUnfilled(groupWhere: Record<string, unknown>, days = UNFILLED_DAYS): Promise<UnfilledItem[]> {
  const { todayIso, nowHHMM } = await schoolNowParts();
  const to = new Date(new Date(todayIso + "T00:00:00.000Z").getTime() + DAY); // включая сегодня
  const from = new Date(to.getTime() - (days + 1) * DAY);

  const groups = await prisma.group.findMany({
    where: groupWhere,
    select: {
      id: true,
      name: true,
      color: true,
      startDate: true,
      teacher: { select: { id: true, name: true } },
      lessons: { select: { id: true, dayOfWeek: true, startTime: true, activeFrom: true, archivedAt: true, room: true } },
    },
  });
  const slots = groups.flatMap((g) => g.lessons.map((l) => ({ ...l, groupId: g.id })));
  if (slots.length === 0) return [];
  const lessonIds = slots.map((s) => s.id);

  const [sessions, marks] = await Promise.all([
    prisma.lessonSession.findMany({
      where: { lessonId: { in: lessonIds }, date: { gte: from, lt: to }, OR: [{ cancelled: true }, { movedFrom: { not: null } }] },
      select: { lessonId: true, date: true, cancelled: true, movedFrom: true, movedTime: true },
    }),
    prisma.attendance.findMany({
      where: { lessonId: { in: lessonIds }, date: { gte: from, lt: to } },
      select: { lessonId: true, date: true },
      distinct: ["lessonId", "date"],
    }),
  ]);

  const moved = sessions
    .filter((s) => s.movedFrom && !s.cancelled)
    .map((s) => ({ lessonId: s.lessonId, date: s.date, movedFrom: s.movedFrom!, movedTime: s.movedTime }));
  const closed = new Set(sessions.filter((s) => s.cancelled).map((s) => occKey(s.lessonId, s.date.toISOString().slice(0, 10))));
  const marked = new Set(marks.map((m) => occKey(m.lessonId, m.date.toISOString().slice(0, 10))));

  const occ = occurrencesBetween(slots, groups, moved, from, to);
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const roomOf = new Map(slots.map((s) => [s.id, s.room]));
  return unfilled(occ, marked, closed, todayIso, nowHHMM).map((o) => {
    const g = byGroup.get(o.groupId)!;
    return {
      ...o,
      groupName: g.name,
      groupColor: g.color,
      room: roomOf.get(o.lessonId) ?? "",
      teacherId: g.teacher?.id ?? null,
      teacherName: g.teacher?.name ?? null,
    };
  });
}

// Разовые занятия (после переноса) в интервале — для экранов, которые строят даты сами
export async function loadMovedIn(lessonIds: string[], from: Date, to: Date) {
  if (lessonIds.length === 0) return [];
  const rows = await prisma.lessonSession.findMany({
    where: { lessonId: { in: lessonIds }, date: { gte: from, lt: to }, movedFrom: { not: null }, cancelled: false },
    select: { lessonId: true, date: true, movedFrom: true, movedTime: true },
  });
  return rows.map((r) => ({ lessonId: r.lessonId, date: r.date, movedFrom: r.movedFrom!, movedTime: r.movedTime }));
}
