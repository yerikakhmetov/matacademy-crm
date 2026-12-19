// Разбор тел запросов CRM продаж к счетам школы (app/api/sales/invoices). Чистые функции без БД,
// тесты — sales-invoice-input.test.ts. Ошибка — строка для менеджера (возвращается как 400).
import { MAX_PERIOD_MONTHS } from "./period.ts";

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

// amount — своя сумма счёта (ученик платит не по прайсу): скидки и промокод тогда не применяются.
export type QuoteInput = { studentId: string | null; subjectIds: string[]; months: number; discount?: string; promo?: string; amount?: number };
export type NewStudent = { name: string; phone: string | null; parentName: string | null; parentPhone: string | null };
export type CreateInput = QuoteInput & { ref: string; student: NewStudent | null; by: string };
export type MoneyInput = { ref: string; amount: number; date: Date; method: string | null; note: string | null };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => !!x && typeof x === "object" && !Array.isArray(x);
const text = (x: unknown, max: number) => (typeof x === "string" ? x.trim().slice(0, max) : "");
const opt = (x: unknown, max: number) => text(x, max) || null;
const REF = /^[\w:.\-]{6,120}$/;
const METHODS = ["Kaspi", "Халық банк", "Карта", "Наличные"];

export function parseQuote(body: unknown): Parsed<QuoteInput> {
  if (!isObj(body)) return { ok: false, error: "Пустой запрос" };
  const ids = Array.isArray(body.subjectIds) ? body.subjectIds.filter((v): v is string => typeof v === "string" && v.length > 0 && v.length < 64) : [];
  const subjectIds = [...new Set(ids)];
  if (subjectIds.length === 0) return { ok: false, error: "Выберите хотя бы один предмет" };
  const months = typeof body.months === "number" && Number.isInteger(body.months) ? body.months : 1;
  if (months < 1 || months > MAX_PERIOD_MONTHS) return { ok: false, error: `Месяцев — от 1 до ${MAX_PERIOD_MONTHS}` };
  const custom = body.amount;
  if (custom !== undefined && custom !== null && (typeof custom !== "number" || !Number.isSafeInteger(custom) || custom <= 0 || custom > 50_000_000))
    return { ok: false, error: "Некорректная сумма счёта" };
  const amount = typeof custom === "number" ? custom : undefined;
  return {
    ok: true,
    value: {
      studentId: opt(body.studentId, 64),
      subjectIds,
      months,
      // своя сумма окончательная: скидка и промокод не нужны и не списываются
      discount: amount ? undefined : text(body.discount, 80) || undefined,
      promo: amount ? undefined : text(body.promo, 40) || undefined,
      ...(amount ? { amount } : {}),
    },
  };
}

export function parseCreate(body: unknown): Parsed<CreateInput> {
  const q = parseQuote(body);
  if (!q.ok) return q;
  const b = body as Obj;
  const ref = text(b.ref, 200);
  if (!REF.test(ref)) return { ok: false, error: "Некорректный ключ счёта (ref)" };
  let student: NewStudent | null = null;
  if (!q.value.studentId) {
    const s = isObj(b.student) ? b.student : {};
    const name = text(s.name, 120);
    if (name.length < 2) return { ok: false, error: "Укажите имя ученика" };
    student = { name, phone: opt(s.phone, 40), parentName: opt(s.parentName, 120), parentPhone: opt(s.parentPhone, 40) };
    if (!student.phone && !student.parentPhone) return { ok: false, error: "Нужен телефон ученика или родителя" };
  }
  return { ok: true, value: { ...q.value, ref, student, by: text(b.by, 120) || "менеджер" } };
}

// Приход или возврат: сумма в тенге, дата — момент оплаты из LMS.
export function parseMoney(body: unknown): Parsed<MoneyInput> {
  if (!isObj(body)) return { ok: false, error: "Пустой запрос" };
  const ref = text(body.ref, 200);
  if (!REF.test(ref)) return { ok: false, error: "Некорректный ключ операции (ref)" };
  const amount = body.amount;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount <= 0 || amount > 50_000_000) return { ok: false, error: "Некорректная сумма" };
  const raw = text(body.paidAt, 40);
  const date = raw ? new Date(raw) : new Date();
  if (Number.isNaN(date.getTime())) return { ok: false, error: "Некорректная дата" };
  const m = text(body.method, 40);
  return { ok: true, value: { ref, amount, date, method: METHODS.includes(m) ? m : null, note: opt(body.note, 300) } };
}

// Своя сумма счёта делится между предметами в той же пропорции, что и цена по прайсу (weight);
// остаток от округления уходит последнему предмету — сумма долей всегда равна total.
export function splitCustom<T extends { weight: number }>(items: T[], total: number): (T & { amount: number })[] {
  const sum = items.reduce((a, i) => a + Math.max(0, i.weight), 0);
  let left = total;
  return items.map((it, i) => {
    const last = i === items.length - 1;
    const share = last ? left : Math.min(left, sum > 0 ? Math.floor((total * Math.max(0, it.weight)) / sum) : Math.floor(total / items.length));
    left -= share;
    return { ...it, amount: share };
  });
}
