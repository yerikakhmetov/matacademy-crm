"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { moveLesson, saveAttendance, setLessonCancelled, undoLessonMove } from "@/app/actions/lessons";
import { initials, avatarColor } from "@/lib/format";
import { Icon } from "@/components/Icon";

type AttState = "present" | "excused" | "unexcused";
type Fault = "SCHOOL" | "TEACHER" | "OTHER";

// Чья сторона сорвала занятие. От этого зависит зарплата: по вине преподавателя
// день остаётся в делителе, то есть за него не платят.
const FAULTS: { key: Fault; label: string; hint: string }[] = [
  { key: "SCHOOL", label: "Праздник, школа, форс-мажор", hint: "день не входит в расчёт — зарплата преподавателя не уменьшается" },
  { key: "TEACHER", label: "По вине преподавателя", hint: "за это занятие преподавателю не платят" },
  { key: "OTHER", label: "Другая причина", hint: "день не входит в расчёт зарплаты" },
];
const FIELD = { background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 9, padding: "8px 10px", fontSize: 14, color: "var(--ink)" } as const;
const fmtDay = (iso: string) =>
  new Date(iso + "T00:00:00.000Z").toLocaleDateString("ru-RU", { day: "numeric", month: "long", weekday: "short", timeZone: "UTC" });

// state = null — по ученику ещё нет отметки: учитель выбирает сам, «Был» заранее не ставим
type S = { id: string; name: string; grade: string | null; state: AttState | null };

const STATES: { key: AttState; label: string; cls: string }[] = [
  { key: "present", label: "Был", cls: "c-ok" },
  { key: "excused", label: "Ув. причина", cls: "c-mut" },
  { key: "unexcused", label: "Без причины", cls: "c-bad" },
];

export function AttendanceForm({
  lessonId,
  date,
  students,
  editor,
  canCancel,
  marked,
  weekday,
  topic,
  cancelled,
  cancelReason,
  cancelFault,
  slotTime,
  movedTo,
  movedToTime,
  movedFrom,
  movedReason,
  movedTime,
}: {
  lessonId: string;
  date: string;
  students: S[];
  editor: boolean;
  /** отмена занятия влияет на зарплату, поэтому доступна не всем, кто отмечает посещаемость */
  canCancel: boolean;
  marked: boolean;
  weekday: number;
  topic: string;
  cancelled: boolean;
  cancelReason: string;
  /** "TEACHER" — сорвано по вине преподавателя, день остаётся в делителе зарплаты */
  cancelFault: string;
  /** время занятия по расписанию — по умолчанию для переноса */
  slotTime: string;
  /** занятие этой даты перенесено на movedTo (iso) в movedToTime */
  movedTo: string | null;
  movedToTime: string | null;
  /** эта дата — разовое занятие, перенесённое с movedFrom (iso) */
  movedFrom: string | null;
  movedReason: string;
  movedTime: string | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [saved, setSaved] = useState(false);
  // локальное состояние отметок
  const [state, setState] = useState<Record<string, AttState | null>>(
    Object.fromEntries(students.map((s) => [s.id, s.state]))
  );
  const [missing, setMissing] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const presentCount = Object.values(state).filter((v) => v === "present").length;
  const unmarkedCount = Object.values(state).filter((v) => v == null).length;

  function changeDate(newDate: string) {
    router.push(`/schedule/${lessonId}?date=${newDate}`);
  }

  // Форма отмены: причина влияет на зарплату, поэтому спрашиваем не только текст,
  // но и чья это сторона — по вине преподавателя день остаётся в делителе.
  const [cancelOpen, setCancelOpen] = useState(false);
  const [fault, setFault] = useState<Fault>("SCHOOL");
  const [reason, setReason] = useState("");

  function confirmCancel() {
    start(async () => {
      await setLessonCancelled(lessonId, date, true, reason, fault);
      setCancelOpen(false);
      setReason("");
      router.refresh();
    });
  }

  // Перенос: новая дата, время и обязательная причина
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveError, setMoveError] = useState<string | null>(null);
  function submitMove(formData: FormData) {
    setMoveError(null);
    start(async () => {
      const res = await moveLesson(lessonId, date, formData);
      if (res?.error) {
        setMoveError(res.error);
        return;
      }
      setMoveOpen(false);
      router.refresh();
    });
  }
  function undoMove() {
    setMoveError(null);
    start(async () => {
      const res = await undoLessonMove(lessonId, date);
      if (res?.error) {
        setMoveError(res.error);
        return;
      }
      router.refresh();
    });
  }

  function restoreLesson() {
    start(async () => {
      await setLessonCancelled(lessonId, date, false, "");
      router.refresh();
    });
  }

  // «Все пришли» отмечает только тех, кто ещё без отметки: уже выбранные пропуски не затираем
  const allPresent = () => {
    setState((prev) => Object.fromEntries(students.map((s) => [s.id, prev[s.id] ?? ("present" as AttState)])));
    setMissing(0);
  };

  function submit(formData: FormData) {
    // Неотмеченного ученика не сохраняем «по умолчанию»: это ушло бы в зарплату и в % посещаемости
    if (unmarkedCount > 0) {
      setMissing(unmarkedCount);
      return;
    }
    setMissing(0);
    setError(null);
    start(async () => {
      const res = await saveAttendance(lessonId, date, formData);
      if (res?.error) {
        setError(res.error);
        return;
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    });
  }

  return (
    <div className="two-col">
      {cancelled && movedTo ? (
        <div className="card">
          <div className="card-h">
            <h3>Посещаемость</h3>
            <span className="chip c-warn"><span className="d" />Перенесено</span>
          </div>
          <div style={{ padding: 24, textAlign: "center" }}>
            <div aria-hidden="true" style={{ fontSize: 34, marginBottom: 8 }}>📅</div>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>
              Занятие перенесено на {fmtDay(movedTo)}, {movedToTime ?? slotTime}
            </div>
            <p className="mut" style={{ fontSize: 13, margin: "0 0 16px" }}>Причина: {cancelReason || "не указана"}</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
              <Link className="btn" href={`/schedule/${lessonId}?date=${movedTo}`}>
                <Icon name="check" size={15} />
                Отметить учеников {fmtDay(movedTo)}
              </Link>
              {canCancel && (
                <button className="btn ghost" type="button" onClick={undoMove} disabled={pending}>
                  {pending ? "Отменяем…" : "Отменить перенос"}
                </button>
              )}
            </div>
            {moveError && <p role="alert" style={{ color: "var(--bad-ink)", fontWeight: 600, fontSize: 13, marginTop: 10 }}>{moveError}</p>}
          </div>
        </div>
      ) : cancelled ? (
        <div className="card">
          <div className="card-h">
            <h3>Посещаемость</h3>
            <span className="chip c-bad"><span className="d" />Занятие отменено</span>
          </div>
          <div style={{ padding: 24, textAlign: "center" }}>
            <div aria-hidden="true" style={{ fontSize: 34, marginBottom: 8 }}>🚫</div>
            <div style={{ fontWeight: 700, marginBottom: 4 }}>Занятие не состоялось</div>
            <p className="mut" style={{ fontSize: 13, margin: "0 0 4px" }}>
              {cancelReason || "Причина не указана"}
            </p>
            <p style={{ margin: "0 0 8px" }}>
              <span className={`chip ${cancelFault === "TEACHER" ? "c-bad" : "c-mut"}`}>
                <span className="d" />
                {FAULTS.find((f) => f.key === cancelFault)?.label ?? "Причина не указана"}
              </span>
            </p>
            <p className="mut" style={{ fontSize: 12, margin: "0 0 16px" }}>
              {cancelFault === "TEACHER"
                ? "День остаётся в расчёте зарплаты: за это занятие преподавателю не начисляется."
                : "Этот день не входит в расчёт зарплаты, отметки посещаемости за него удалены."}
            </p>
            {canCancel && (
              <button className="btn" type="button" onClick={restoreLesson} disabled={pending}>
                <Icon name="check" size={15} />
                {pending ? "Отмечаем…" : "Занятие состоялось"}
              </button>
            )}
          </div>
        </div>
      ) : (
        <form action={submit} className="card">
          <div className="card-h">
            <h3>Посещаемость</h3>
            <span className={`chip ${marked ? "c-ok" : "c-mut"}`}>
              <span className="d" />
              {marked ? "Отмечено" : "Не отмечено"}
            </span>
          </div>

          {movedFrom && (
            <div style={{ padding: "10px 18px", borderBottom: "1px solid var(--line-2)", background: "var(--accent-soft)", fontSize: 13 }}>
              <b>Разовое занятие{movedTime ? ` в ${movedTime}` : ""}</b> — перенесено с{" "}
              <Link className="link" href={`/schedule/${lessonId}?date=${movedFrom}`}>{fmtDay(movedFrom)}</Link>
              {movedReason ? `. Причина: ${movedReason}` : ""}
            </div>
          )}

          {/* Занятие состоялось, перенесено или нет — это решает зарплату, поэтому вынесено наверх */}
          {canCancel && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 18px", borderBottom: "1px solid var(--line-2)", flexWrap: "wrap" }}>
              <span className="mut" style={{ fontSize: 12.5 }}>Занятие:</span>
              <span className="chip c-ok"><span className="d" />Провёл</span>
              {!movedFrom && (
                <button
                  className="btn ghost"
                  type="button"
                  onClick={() => {
                    setMoveOpen((v) => !v);
                    setCancelOpen(false);
                  }}
                  disabled={pending}
                  style={{ padding: "4px 10px", fontSize: 12 }}
                >
                  Перенёс
                </button>
              )}
              <button
                className="btn ghost"
                type="button"
                onClick={() => {
                  setCancelOpen((v) => !v);
                  setMoveOpen(false);
                }}
                disabled={pending}
                style={{ padding: "4px 10px", fontSize: 12, color: "var(--bad)" }}
              >
                Не состоялось
              </button>
            </div>
          )}

          {canCancel && moveOpen && (
            // отдельная форма внутри формы недопустима — поля читаем через form атрибут
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--line-2)", background: "var(--surface-2)" }}>
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", fontWeight: 700, marginBottom: 8 }}>
                Перенос занятия {fmtDay(date)}
              </div>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
                <label style={{ fontSize: 12.5 }}>
                  <span className="mut" style={{ display: "block", marginBottom: 4 }}>Новая дата</span>
                  <input form="move-form" type="date" name="toDate" required style={FIELD} />
                </label>
                <label style={{ fontSize: 12.5 }}>
                  <span className="mut" style={{ display: "block", marginBottom: 4 }}>Время</span>
                  <input form="move-form" type="time" name="toTime" defaultValue={slotTime} style={FIELD} />
                </label>
              </div>
              <input form="move-form" name="reason" required placeholder="Причина переноса — обязательно" style={{ ...FIELD, width: "100%" }} autoComplete="off" />
              <p className="mut" style={{ fontSize: 11.5, margin: "6px 0 0" }}>
                В этот день занятие не войдёт в расчёт, а на новой дате появится разовое занятие — там отметите учеников. Родителям уйдёт уведомление, если оно включено в настройках.
              </p>
              {moveError && <p role="alert" style={{ color: "var(--bad-ink)", fontWeight: 600, fontSize: 13, margin: "8px 0 0" }}>{moveError}</p>}
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button className="btn" type="submit" form="move-form" disabled={pending}>
                  {pending ? "Переносим…" : "Перенести"}
                </button>
                <button className="btn ghost" type="button" onClick={() => setMoveOpen(false)} disabled={pending}>
                  Назад
                </button>
              </div>
            </div>
          )}

          <div style={{ padding: "12px 18px", borderBottom: "1px solid var(--line-2)" }}>
            <label style={{ display: "block", fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", fontWeight: 700, marginBottom: 6 }}>
              Тема урока
            </label>
            <input
              name="topic"
              defaultValue={topic}
              // без автоподстановки браузера: он предлагал значения из других полей «topic» (имена, оценки)
              autoComplete="off"
              disabled={!editor}
              placeholder="Что проходили на занятии"
              style={{ width: "100%", background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 9, padding: "9px 12px" }}
            />
          </div>

          {students.length === 0 && <div className="empty">В группе пока нет учеников</div>}

          {students.map((s) => {
            const cur = state[s.id];
            return (
              <div key={s.id} className="list-row att-row">
                <div className="av2" style={{ background: avatarColor(s.name) }}>
                  {initials(s.name)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{s.name}</div>
                  <div className="mut" style={{ fontSize: 12 }}>{s.grade ?? "—"}</div>
                </div>
                <input type="hidden" name={`att_${s.id}`} value={cur ?? ""} />
                <div className="att-btns" role="group" aria-label={`Отметка: ${s.name}`} style={{ display: "flex", gap: 4, flex: "none" }}>
                  {STATES.map((st) => {
                    const active = cur === st.key;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        disabled={!editor}
                        onClick={() => {
                          setState((p) => ({ ...p, [s.id]: st.key }));
                          setMissing(0);
                        }}
                        aria-pressed={active}
                        className={`chip ${active ? st.cls : "c-mut"}`}
                        style={{ minWidth: 52, justifyContent: "center", cursor: editor ? "pointer" : "default", opacity: active ? 1 : 0.55, border: "none" }}
                      >
                        {active && <span className="d" />}
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          {canCancel && cancelOpen && (
            <div style={{ padding: "14px 18px", borderTop: "1px solid var(--line-2)", background: "var(--surface-2)" }}>
              <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", fontWeight: 700, marginBottom: 8 }}>
                Почему занятие не состоялось
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
                {FAULTS.map((f) => (
                  <label key={f.key} style={{ display: "flex", alignItems: "flex-start", gap: 8, cursor: "pointer", fontSize: 13 }}>
                    <input
                      type="radio"
                      name="cancel-fault"
                      checked={fault === f.key}
                      onChange={() => setFault(f.key)}
                      style={{ marginTop: 3 }}
                    />
                    <span>
                      <span style={{ fontWeight: 600 }}>{f.label}</span>
                      <span className="mut" style={{ display: "block", fontSize: 11.5 }}>{f.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Комментарий: болезнь, праздник, авария…"
                style={{ background: "var(--surface)", border: "1px solid var(--line)", borderRadius: 9, padding: "9px 12px", fontSize: 14, color: "var(--ink)", width: "100%" }}
              />
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button className="btn" type="button" onClick={confirmCancel} disabled={pending} style={{ color: "var(--bad)" }}>
                  {pending ? "Отменяем…" : "Отменить занятие"}
                </button>
                <button className="btn ghost" type="button" onClick={() => setCancelOpen(false)} disabled={pending}>
                  Назад
                </button>
              </div>
            </div>
          )}

          {editor && students.length > 0 && (
            <div className="modal-f att-savebar" style={{ borderTop: "1px solid var(--line-2)" }}>
              <span role="status" aria-live="polite" style={{ marginRight: "auto", fontSize: 12.5 }}>
                {error ? (
                  <span role="alert" style={{ color: "var(--bad-ink)", fontWeight: 600 }}>{error}</span>
                ) : saved ? (
                  <span className="chip c-ok">
                    <span className="d" />
                    Сохранено
                  </span>
                ) : missing > 0 ? (
                  <span style={{ color: "var(--bad-ink)", fontWeight: 600 }}>Не отмечено: {missing} — выберите или «Все пришли»</span>
                ) : unmarkedCount > 0 ? (
                  <span className="mut">Осталось отметить: {unmarkedCount}</span>
                ) : null}
              </span>
              <button className="btn ghost" type="button" onClick={allPresent} disabled={pending} title="Отметить присутствующими всех, кто ещё без отметки">
                Все пришли
              </button>
              <button className="btn" type="submit" disabled={pending}>
                <Icon name="check" size={16} />
                {pending ? "Сохраняем…" : "Сохранить"}
              </button>
            </div>
          )}
        </form>
      )}
      {/* форма переноса: поля выше привязаны к ней атрибутом form */}
      {/* onSubmit, а не action: action после отправки сбрасывает поля, и при ошибке пропали бы дата и причина */}
      <form
        id="move-form"
        onSubmit={(e) => {
          e.preventDefault();
          submitMove(new FormData(e.currentTarget));
        }}
        hidden
      />

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div className="card" style={{ padding: 18 }}>
          <div style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: ".06em", color: "var(--ink-3)", fontWeight: 700, marginBottom: 12 }}>
            Дата занятия
          </div>
          <input
            type="date"
            defaultValue={date}
            onChange={(e) => e.target.value && changeDate(e.target.value)}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--line)",
              borderRadius: 9,
              padding: "9px 12px",
              fontSize: 14,
              color: "var(--ink)",
              width: "100%",
            }}
          />
          <div className="mut" style={{ fontSize: 12, marginTop: 8 }}>
            Занятие проходит по: {["", "понедельникам", "вторникам", "средам", "четвергам", "пятницам", "субботам"][weekday]}
          </div>
        </div>

        <div className="card" style={{ padding: 18 }}>
          {cancelled ? (
            <>
              <div className="kval num" style={{ fontSize: 30, color: "var(--bad)" }}>—</div>
              <div className="ktrend">занятие в этот день отменено</div>
            </>
          ) : (
            <>
              <div className="kval num" style={{ fontSize: 30 }}>
                {presentCount}/{students.length}
              </div>
              <div className="ktrend">присутствуют на этом занятии</div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
