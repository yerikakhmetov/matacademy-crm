import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { netRevenue } from "@/lib/revenue";
import { auth } from "@/auth";
import { isTeacher } from "@/lib/teacher";
import { isCurator } from "@/lib/curator";
import { CuratorDashboard } from "./CuratorDashboard";
import { getAccess } from "@/lib/access";
import { Icon } from "@/components/Icon";
import { money, initials, avatarColor, LEAD_STAGES, formatDate } from "@/lib/format";
import { markOverdue } from "@/lib/overdue";
import { ReminderActions } from "@/components/ReminderActions";
import { TeacherDashboard } from "./TeacherDashboard";
import { getSettings } from "@/lib/settings";
import { cachedPackageAlerts } from "@/lib/reminders";
import { schoolClock, schoolMonthStart } from "@/lib/school-time";
import { loadUnfilled } from "@/lib/unfilled";

export const dynamic = "force-dynamic";


export default async function DashboardPage() {
  const session = await auth();
  // Школа целиком куратору не по роли — у него свой главный экран: его группы и ученики
  if (isCurator(session?.user?.role) && session?.user?.id) {
    return <CuratorDashboard userId={session.user.id} name={session.user.name} />;
  }
  if (isTeacher(session?.user?.role) && session?.user?.id) {
    return <TeacherDashboard userId={session.user.id} name={session.user.name} />;
  }

  const { can } = await getAccess();
  const showMoney = can("finance"); // менеджер без права «finance» не видит суммы

  await markOverdue(); // автопометка просроченных счетов

  // месяц и «сегодня» — по часам школы, а не сервера (он в UTC)
  const tz = (await getSettings()).tzOffsetHours;
  const now = schoolClock(tz);
  const monthFrom = schoolMonthStart(now.getUTCFullYear(), now.getUTCMonth(), tz);
  const jsDay = now.getUTCDay(); // 0=Вс..6=Сб
  const today = jsDay === 0 ? 0 : jsDay; // 1..6 = Пн..Сб

  const [activeStudents, revenue, newLeads, debtStudents, todayLessons, stageCounts, recentPays, overdue, pausedStudents] =
    await Promise.all([
      prisma.student.count({ where: { status: "ACTIVE" } }),
      netRevenue(monthFrom),
      prisma.lead.count({ where: { createdAt: { gte: monthFrom } } }),
      prisma.student.findMany({ where: { balance: { lt: 0 } }, select: { balance: true } }),
      prisma.lesson.findMany({ where: { dayOfWeek: today, archivedAt: null }, include: { group: { include: { teacher: true, students: true } } }, orderBy: { startTime: "asc" } }),
      prisma.lead.groupBy({ by: ["stage"], _count: true }),
      prisma.payment.findMany({ where: { paidAmount: { gt: 0 } }, include: { student: true }, orderBy: { date: "desc" }, take: 5 }),
      // самые старые долги — первыми; телефон родителя нужен для «Напомнить»
      prisma.payment.findMany({
        where: { status: "OVERDUE" },
        include: { student: { select: { id: true, name: true, parentPhone: true } } },
        orderBy: { date: "asc" },
        take: 12,
      }),
      prisma.student.findMany({ where: { status: "PAUSED" }, take: 3 }),
    ]);

  // Кто из преподавателей не заполнил прошедшие занятия (отметки, перенос или отмена)
  const unfilledAll = await loadUnfilled({});
  const unfilledByTeacher = new Map<string, { id: string; name: string; count: number }>();
  for (const o of unfilledAll) {
    const k = o.teacherId ?? "none";
    const cur = unfilledByTeacher.get(k) ?? { id: k, name: o.teacherName ?? "Без преподавателя", count: 0 };
    cur.count++;
    unfilledByTeacher.set(k, cur);
  }
  const unfilledTop = [...unfilledByTeacher.values()].sort((a, b) => b.count - a.count);

  const totalDebt = debtStudents.reduce((a, s) => a + s.balance, 0);
  const countByStage = (k: string) => stageCounts.find((s) => s.stage === k)?._count ?? 0;
  const totalLeadsAll = stageCounts.reduce((a, s) => a + s._count, 0);
  const wonCount = countByStage("WON");
  const conv = totalLeadsAll > 0 ? Math.round((wonCount / totalLeadsAll) * 100) : 0;

  const funnel = LEAD_STAGES.filter((s) => s.key !== "LOST").map((s) => ({ ...s, v: countByStage(s.key) }));
  const funnelMax = Math.max(1, ...funnel.map((f) => f.v));

  // Заканчиваются оплаченные занятия — пора напомнить об оплате следующего месяца
  const packageEnding = showMoney ? (await cachedPackageAlerts()).length : 0;
  const attention = (showMoney ? overdue.length : 0) + pausedStudents.length + (packageEnding > 0 ? 1 : 0);

  const kpis = [
    { l: "Активных учеников", v: String(activeStudents), t: "учатся сейчас", icon: "students", col: "var(--accent)", bg: "var(--accent-soft)" },
    ...(showMoney ? [{ l: "Доход за месяц", v: money(revenue), t: "оплачено", icon: "money", col: "var(--ok)", bg: "var(--ok-soft)" }] : []),
    { l: "Новых лидов", v: String(newLeads), t: `конверсия ${conv}%`, icon: "leads", col: "var(--violet)", bg: "var(--violet-soft)" },
    // Долг показываем положительной суммой: баланс отрицательный, но «−486 000 ₸» читается как ошибка
    ...(showMoney ? [{ l: "Долги", v: money(Math.abs(totalDebt)), t: `${debtStudents.length} учеников`, icon: "alert", col: "var(--bad)", bg: "var(--bad-soft)" }] : []),
  ];

  const greeting = now.getUTCHours() < 12 ? "Доброе утро" : now.getUTCHours() < 18 ? "Добрый день" : "Добрый вечер";
  const dateStr = now.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{greeting} 👋</h1>
          <p>Сводка по школе на {dateStr}</p>
        </div>
      </div>

      <div className="grid kpis">
        {kpis.map((k) => (
          <div className="card kpi" key={k.l}>
            <div className="klabel">
              <span className="kico" style={{ background: k.bg, color: k.col }}>
                <Icon name={k.icon} size={16} />
              </span>
              {k.l}
            </div>
            <div className="kval num">{k.v}</div>
            <div className="ktrend">{k.t}</div>
          </div>
        ))}
      </div>

      {unfilledAll.length > 0 && (
        <div className="card" style={{ marginTop: 16, borderColor: "var(--warn)" }}>
          <div className="card-h">
            <h3>Не заполнено преподавателями · {unfilledAll.length}</h3>
            <Link className="link" href="/unfilled">
              Подробнее →
            </Link>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", padding: "4px 18px 16px" }}>
            {unfilledTop.map((t) => (
              <Link key={t.id} href={`/unfilled?teacher=${t.id}`} className="chip c-warn" style={{ textDecoration: "none" }}>
                <span className="d" />
                {t.name} · {t.count}
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="two-col" style={{ marginTop: 16 }}>
        <div className="card">
          <div className="card-h">
            <h3>Занятия сегодня</h3>
            <Link className="link" href="/schedule">
              Всё расписание →
            </Link>
          </div>
          <div style={{ padding: "6px 0" }}>
            {todayLessons.length === 0 && <div className="empty">Сегодня занятий нет 🎉</div>}
            {todayLessons.map((l) => (
              <div className="list-row" key={l.id}>
                <div style={{ width: 46, fontWeight: 700, fontSize: 13 }} className="num">
                  {l.startTime}
                </div>
                <div className="pay-ico" style={{ background: (l.group.color || "#3A5AE0") + "1f", color: l.group.color || "#3A5AE0" }}>
                  <Icon name="book" size={16} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{l.group.name}</div>
                  <div className="mut" style={{ fontSize: 12 }}>
                    {l.group.teacher?.name ?? "—"} · {l.room}
                  </div>
                </div>
                <span className="chip c-mut">
                  <span className="d" />
                  {l.group.students.length} чел.
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-h">
            <h3>Воронка продаж</h3>
            <Link className="link" href="/leads">
              Канбан →
            </Link>
          </div>
          <div className="funnel">
            {funnel.map((f) => (
              <div className="frow" key={f.key}>
                <div className="fl">{f.label}</div>
                <div className="ftrack">
                  <div className="ffill" style={{ width: `${Math.round((f.v / funnelMax) * 100)}%`, background: f.color }}>
                    {f.v}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="two-col" style={{ marginTop: 16 }}>
        {showMoney && (
        <div className="card">
          <div className="card-h">
            <h3>Последние оплаты</h3>
            <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
              <Link className="link" href="/payments/daily">
                По дням
              </Link>
              <Link className="link" href="/payments">
                Все оплаты →
              </Link>
            </div>
          </div>
          <div style={{ padding: "6px 0" }}>
            {recentPays.length === 0 && <div className="empty">Пока нет оплат</div>}
            {recentPays.map((p) => (
              <div className="list-row" key={p.id}>
                <div className="av2" style={{ background: avatarColor(p.student.name) }}>
                  {initials(p.student.name)}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{p.student.name}</div>
                  <div className="mut" style={{ fontSize: 12 }}>
                    {p.purpose} · {p.method ?? "—"}
                  </div>
                </div>
                <div className="money num" style={{ color: "var(--ok)" }}>
                  +{money(p.amount)}
                </div>
              </div>
            ))}
          </div>
        </div>
        )}

        <div className="card">
          <div className="card-h">
            <h3>Требуют внимания</h3>
            <span className="chip c-bad">
              <span className="d" />
              {attention} задач
            </span>
          </div>
          <div style={{ padding: "6px 0" }}>
            {packageEnding > 0 && (
              <Link href="/reminders" className="list-row" style={{ textDecoration: "none", color: "inherit" }}>
                <div className="pay-ico" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
                  <Icon name="bell" size={16} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>Заканчиваются оплаченные занятия: {packageEnding}</div>
                  <div className="mut" style={{ fontSize: 12 }}>Осталось ≤ 2 занятий или ходят без оплаты — напомнить родителям →</div>
                </div>
              </Link>
            )}
            {showMoney && overdue.map((p) => {
              const left = Math.max(0, p.amount - p.paidAmount);
              const msg = `Здравствуйте! Напоминаем об оплате обучения (ученик: ${p.student.name}): ${p.purpose} — ${money(left)}. Пожалуйста, оплатите при возможности. Спасибо!`;
              return (
                <div className="list-row attn-row" key={p.id}>
                  <div className="pay-ico" style={{ background: "var(--bad-soft)", color: "var(--bad)" }}>
                    <Icon name="alert" size={16} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link href={`/students/${p.student.id}`} style={{ fontWeight: 600, fontSize: 13, color: "inherit" }}>
                      {p.student.name} — долг {money(left)}
                    </Link>
                    <div className="mut" style={{ fontSize: 12 }}>
                      {p.purpose} · с {formatDate(p.date)}
                    </div>
                  </div>
                  <ReminderActions phone={p.student.parentPhone} message={msg} />
                </div>
              );
            })}
            {pausedStudents.map((s) => (
              <div className="list-row" key={s.id}>
                <div className="pay-ico" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
                  <Icon name="students" size={16} />
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{s.name} на паузе</div>
                  <div className="mut" style={{ fontSize: 12 }}>Связаться с родителями</div>
                </div>
              </div>
            ))}
            {attention === 0 && <div className="empty">Всё под контролем ✅</div>}
          </div>
        </div>
      </div>
    </>
  );
}
