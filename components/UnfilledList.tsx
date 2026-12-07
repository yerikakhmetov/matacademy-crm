import Link from "next/link";
import type { UnfilledItem } from "@/lib/unfilled";

const fmt = (iso: string) =>
  new Date(iso + "T00:00:00.000Z").toLocaleDateString("ru-RU", { day: "numeric", month: "short", weekday: "short", timeZone: "UTC" });

// Строки «не заполнено»: каждая открывает занятие на нужной дате — там отметка, перенос или отмена.
export function UnfilledList({ items, showTeacher }: { items: UnfilledItem[]; showTeacher: boolean }) {
  return (
    <div style={{ padding: "6px 0" }}>
      {items.map((o) => (
        <Link
          key={`${o.lessonId}|${o.iso}`}
          href={`/schedule/${o.lessonId}?date=${o.iso}`}
          className="list-row"
          style={{ textDecoration: "none" }}
        >
          <div style={{ width: 92, fontSize: 13, fontWeight: 600 }} className="num">
            {fmt(o.iso)}
            <div className="mut" style={{ fontSize: 11.5, fontWeight: 500 }}>{o.time}</div>
          </div>
          <div className="gtag" style={{ background: o.groupColor, width: 30, height: 30, borderRadius: 8, fontSize: 12 }}>
            {o.groupName[0]}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 600 }}>{o.groupName}</div>
            <div className="mut" style={{ fontSize: 12 }}>
              {o.movedFrom ? "перенесённое занятие · " : ""}
              {o.room}
              {showTeacher ? ` · ${o.teacherName ?? "без преподавателя"}` : ""}
            </div>
          </div>
          <span className="chip c-warn">
            <span className="d" />
            Заполнить
          </span>
        </Link>
      ))}
    </div>
  );
}
