import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { loadUnfilled, type UnfilledItem } from "@/lib/unfilled";
import { sendTelegram, telegramConfigured } from "@/lib/telegram";

export const dynamic = "force-dynamic";

// Вечернее напоминание преподавателям: какие занятия за последнюю неделю (включая сегодня)
// прошли, а в CRM не заполнены — ни отметок учеников, ни переноса, ни отмены.
// Пишет преподавателю в Telegram (если он входил через бота), администратору — сводку.
// Запускается Vercel Cron (vercel.json) с заголовком Authorization: Bearer $CRON_SECRET.
const DAYS = 7;

const fmt = (iso: string) =>
  new Date(iso + "T00:00:00.000Z").toLocaleDateString("ru-RU", { day: "numeric", month: "short", weekday: "short", timeZone: "UTC" });
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!telegramConfigured()) return Response.json({ ok: false, reason: "Telegram не настроен" });

  const items = await loadUnfilled({}, DAYS);
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : req.nextUrl.origin;

  const byTeacher = new Map<string, UnfilledItem[]>();
  for (const o of items) {
    if (!o.teacherId) continue;
    const list = byTeacher.get(o.teacherId) ?? [];
    list.push(o);
    byTeacher.set(o.teacherId, list);
  }

  const teachers = byTeacher.size
    ? await prisma.teacher.findMany({
        where: { id: { in: [...byTeacher.keys()] } },
        select: { id: true, name: true, user: { select: { telegramUserId: true } } },
      })
    : [];

  let sent = 0;
  const noTelegram: string[] = [];
  for (const t of teachers) {
    const list = byTeacher.get(t.id)!;
    const chat = t.user?.telegramUserId;
    if (!chat) {
      noTelegram.push(t.name);
      continue;
    }
    const lines = list.slice(0, 15).map((o) => `• ${fmt(o.iso)} ${o.time} — ${esc(o.groupName)}`);
    const more = list.length > 15 ? `\n…и ещё ${list.length - 15}` : "";
    const text =
      `📝 <b>Не заполнены занятия</b> (${list.length})\n\n${lines.join("\n")}${more}\n\n` +
      `Отметьте учеников. Если урок не проводили — укажите «Перенёс» или «Не состоялось» и причину.`;
    if (await sendTelegram(chat, text, { text: "Открыть CRM", url: `${host}/unfilled` })) sent++;
  }

  const adminChat = process.env.TELEGRAM_ADMIN_CHAT_ID;
  if (adminChat && items.length > 0) {
    const counts = new Map<string, number>();
    for (const o of items) counts.set(o.teacherName ?? "Без преподавателя", (counts.get(o.teacherName ?? "Без преподавателя") ?? 0) + 1);
    const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([n, c]) => `• ${esc(n)} — ${c}`);
    await sendTelegram(
      adminChat,
      `📝 <b>Незаполненные занятия за ${DAYS} дн.</b> (${items.length})\n\n${rows.join("\n")}` +
        (noTelegram.length ? `\n\nБез Telegram (не получили напоминание): ${esc(noTelegram.join(", "))}` : ""),
      { text: "Открыть список", url: `${host}/unfilled` }
    );
  }

  return Response.json({ ok: true, unfilled: items.length, teachers: byTeacher.size, sent, noTelegram: noTelegram.length });
}
