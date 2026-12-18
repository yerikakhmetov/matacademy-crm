import { outstanding } from "./payments.ts";
import { txSign } from "./revenue-sign.ts";

// Сводка офлайн-школы для CRM продаж (sales.matacademy.kz): деньги за период, долги, ученики.
// Только чтение. Доход — по движениям денег (PaymentTx), как на «Финансах»; долг — остатки
// по неоплаченным счетам, как в карточке ученика.

export type SummaryTx = { kind: string; amount: number; method: string | null; payment: { method: string | null } };
export type SummaryDue = { studentId: string; amount: number; paidAmount: number; status: string; student: { name: string } };

export type Money = { paid: number; refunded: number; net: number; payments: number; refunds: number;
  byMethod: { method: string; paid: number; refunded: number }[] };
export type Debt = { total: number; overdue: number; students: number; top: { name: string; debt: number; overdue: number }[] };

/** Приходы и возвраты за период, с разбивкой по способу оплаты (способ движения, иначе — счёта). */
export function money(txs: SummaryTx[]): Money {
  const by = new Map<string, { paid: number; refunded: number }>();
  let paid = 0, refunded = 0, payments = 0, refunds = 0;
  for (const t of txs) {
    const method = (t.method ?? t.payment.method ?? "").trim() || "Не указан";
    const row = by.get(method) ?? { paid: 0, refunded: 0 };
    if (txSign(t.kind) < 0) { refunded += t.amount; refunds++; row.refunded += t.amount; }
    else { paid += t.amount; payments++; row.paid += t.amount; }
    by.set(method, row);
  }
  return { paid, refunded, net: paid - refunded, payments, refunds,
    byMethod: [...by].map(([method, r]) => ({ method, ...r })).sort((a, b) => b.paid - a.paid || a.method.localeCompare(b.method)) };
}

/** Долги: остатки по счетам PENDING / OVERDUE / PARTIAL. overdue — только по просроченным. */
export function debt(rows: SummaryDue[], top = 20): Debt {
  const by = new Map<string, { name: string; debt: number; overdue: number }>();
  for (const p of rows) {
    const left = outstanding(p.amount, p.paidAmount);
    if (left <= 0) continue;
    const s = by.get(p.studentId) ?? { name: p.student.name, debt: 0, overdue: 0 };
    s.debt += left;
    if (p.status === "OVERDUE") s.overdue += left;
    by.set(p.studentId, s);
  }
  const all = [...by.values()].sort((a, b) => b.debt - a.debt || a.name.localeCompare(b.name));
  return { total: all.reduce((a, s) => a + s.debt, 0), overdue: all.reduce((a, s) => a + s.overdue, 0), students: all.length, top: all.slice(0, top) };
}

/** Период из запроса: обе даты обязательны, from < to, не длиннее 400 дней. */
export function parseRange(from: string | null, to: string | null): { from: Date; to: Date } | null {
  if (!from || !to) return null;
  const a = new Date(from), b = new Date(to);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime()) || a >= b) return null;
  if (b.getTime() - a.getTime() > 400 * 86_400_000) return null;
  return { from: a, to: b };
}
