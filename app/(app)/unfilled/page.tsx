import Link from "next/link";
import { auth } from "@/auth";
import { getTeacherIdForUser, isTeacher } from "@/lib/teacher";
import { curatorGroupIds, groupWhereFor, isCurator } from "@/lib/curator";
import { loadUnfilled, UNFILLED_DAYS } from "@/lib/unfilled";
import { UnfilledList } from "@/components/UnfilledList";

export const dynamic = "force-dynamic";

// Прошедшие занятия, по которым преподаватель ничего не заполнил: ни отметок учеников,
// ни переноса, ни отмены. Преподаватель видит свои, куратор — свои группы, админ — всех.
export default async function UnfilledPage({ searchParams }: { searchParams: Promise<{ teacher?: string }> }) {
  const sp = await searchParams;
  const session = await auth();
  const teacher = isTeacher(session?.user?.role);
  const curator = isCurator(session?.user?.role);
  const teacherId = teacher ? await getTeacherIdForUser(session?.user?.id) : null;
  const groupIds = curator ? await curatorGroupIds(session?.user?.id) : [];

  const all = (await loadUnfilled(groupWhereFor({ teacher, teacherId, curator, groupIds }))).reverse(); // свежие сверху
  const showTeacher = !teacher;

  // сводка по преподавателям — для админа и куратора
  const byTeacher = new Map<string, { id: string; name: string; count: number }>();
  for (const o of all) {
    const k = o.teacherId ?? "none";
    const cur = byTeacher.get(k) ?? { id: k, name: o.teacherName ?? "Без преподавателя", count: 0 };
    cur.count++;
    byTeacher.set(k, cur);
  }
  const summary = [...byTeacher.values()].sort((a, b) => b.count - a.count);
  const filter = showTeacher && sp.teacher && byTeacher.has(sp.teacher) ? sp.teacher : null;
  const items = filter ? all.filter((o) => (o.teacherId ?? "none") === filter) : all;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Незаполненные занятия</h1>
          <p>
            За последние {UNFILLED_DAYS} дней: занятие прошло, а учеников не отметили и не указали, что урок перенесён или не состоялся.
          </p>
        </div>
      </div>

      {showTeacher && summary.length > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          <Link href="/unfilled" className={`chip ${filter ? "c-mut" : "c-warn"}`} style={{ textDecoration: "none" }}>
            Все · {all.length}
          </Link>
          {summary.map((t) => (
            <Link
              key={t.id}
              href={`/unfilled?teacher=${t.id}`}
              className={`chip ${filter === t.id ? "c-warn" : "c-mut"}`}
              style={{ textDecoration: "none" }}
            >
              {t.name} · {t.count}
            </Link>
          ))}
        </div>
      )}

      <div className="card">
        {items.length === 0 ? (
          <div className="empty">Все прошедшие занятия заполнены 👍</div>
        ) : (
          <UnfilledList items={items} showTeacher={showTeacher} />
        )}
      </div>
    </>
  );
}
