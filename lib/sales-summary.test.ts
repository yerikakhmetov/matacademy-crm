import { test } from "node:test";
import assert from "node:assert/strict";
import { debt, money, parseRange } from "./sales-summary.ts";

const tx = (kind: string, amount: number, method: string | null, invoiceMethod: string | null = null) => ({ kind, amount, method, payment: { method: invoiceMethod } });

test("деньги: приходы минус возвраты, способ движения важнее способа счёта", () => {
  const m = money([tx("PAYMENT", 50_000, "Kaspi"), tx("PAYMENT", 30_000, null, "Наличные"), tx("REFUND", 10_000, "Kaspi"), tx("PAYMENT", 5_000, null)]);
  assert.deepEqual({ paid: m.paid, refunded: m.refunded, net: m.net, payments: m.payments, refunds: m.refunds }, { paid: 85_000, refunded: 10_000, net: 75_000, payments: 3, refunds: 1 });
  assert.deepEqual(m.byMethod, [
    { method: "Kaspi", paid: 50_000, refunded: 10_000 },
    { method: "Наличные", paid: 30_000, refunded: 0 },
    { method: "Не указан", paid: 5_000, refunded: 0 },
  ]);
  assert.deepEqual(money([]), { paid: 0, refunded: 0, net: 0, payments: 0, refunds: 0, byMethod: [] });
});

test("долги: остаток по счёту, по ученикам, просрочка отдельно", () => {
  const due = (studentId: string, name: string, amount: number, paidAmount: number, status: string) => ({ studentId, amount, paidAmount, status, student: { name } });
  const d = debt([
    due("a", "Айдана", 40_000, 0, "OVERDUE"), due("a", "Айдана", 40_000, 15_000, "PARTIAL"),
    due("b", "Бекзат", 20_000, 0, "PENDING"), due("c", "Оплатил", 20_000, 20_000, "PARTIAL"),
  ], 1);
  assert.deepEqual({ total: d.total, overdue: d.overdue, students: d.students }, { total: 85_000, overdue: 40_000, students: 2 });
  assert.deepEqual(d.top, [{ name: "Айдана", debt: 65_000, overdue: 40_000 }]);
});

test("период: обе даты, по порядку, не длиннее 400 дней", () => {
  assert.ok(parseRange("2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z"));
  assert.equal(parseRange(null, "2027-01-01"), null);
  assert.equal(parseRange("2027-01-01", "2026-12-01"), null);
  assert.equal(parseRange("абв", "2027-01-01"), null);
  assert.equal(parseRange("2020-01-01", "2027-01-01"), null);
});
