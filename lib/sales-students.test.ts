import { test } from "node:test";
import assert from "node:assert/strict";
import { exportStudent, lessonsByStudent, salesSnapshot, type ExportStudentRow } from "./sales-students.ts";

const d = (s: string) => new Date(s);
const student = (over: Partial<ExportStudentRow> = {}): ExportStudentRow => ({
  id: "s1", name: "Айдана", phone: "+7 (701) 111-22-33", parentName: "Гульнар", parentPhone: "8 702 444 55 66", grade: "9 класс",
  status: "ACTIVE", personalDiscount: 10, createdAt: d("2026-09-01T05:00:00Z"),
  groups: [{ name: "Алгебра 9А", subject: { name: "Алгебра" } }, { name: "Без предмета", subject: null }],
  payments: [], ...over,
});

test("ученик: телефоны ключом 7XXXXXXXXXX, группы с предметом, без секретов", () => {
  const s = exportStudent(student(), []);
  assert.equal(s.phoneKey, "77011112233");
  assert.equal(s.parentPhoneKey, "77024445566");
  assert.deepEqual(s.groups, [{ name: "Алгебра 9А", subject: "Алгебра" }, { name: "Без предмета", subject: null }]);
  assert.equal(s.createdAt, "2026-09-01T05:00:00.000Z");
  assert.equal(exportStudent(student({ phone: "abc", parentPhone: null }), []).phoneKey, null);
  assert.deepEqual(Object.keys(s).filter((k) => /token|telegram|secret/i.test(k)), []);
});

test("счета по дате, движения по дате; способ движения — свой, иначе счёта; долг — остатки неоплаченных", () => {
  const s = exportStudent(student({ payments: [
    { id: "p2", purpose: "Алгебра · 2-й месяц", method: "Kaspi", amount: 40_000, paidAmount: 15_000, refundedAmount: 0, status: "PARTIAL",
      date: d("2026-11-10T00:00:00Z"), months: 1, studyMonth: 2, items: [{ subjectId: "a", subjectName: "Алгебра", amount: 40_000, lessonsPerMonth: 12 }],
      txs: [{ id: "t3", kind: "PAYMENT", amount: 15_000, method: null, date: d("2026-11-11T07:00:00Z"), note: null, createdBy: "Қырмызы" }] },
    { id: "p1", purpose: "Абонемент · Алгебра", method: null, amount: 40_000, paidAmount: 40_000, refundedAmount: 40_000, status: "PAID",
      date: d("2026-10-01T00:00:00Z"), months: 0, studyMonth: null, items: [],
      txs: [
        { id: "t2", kind: "REFUND", amount: 40_000, method: "Наличные", date: d("2026-10-20T00:00:00Z"), note: "ушёл", createdBy: "Админ" },
        { id: "t1", kind: "PAYMENT", amount: 40_000, method: " ", date: d("2026-10-01T00:00:00Z"), note: null, createdBy: null },
      ] },
    { id: "p3", purpose: "Обучение", method: null, amount: 20_000, paidAmount: 0, refundedAmount: 0, status: "OVERDUE",
      date: d("2026-12-01T00:00:00Z"), months: 1, studyMonth: 3, items: [], txs: [] },
  ] }), []);
  assert.deepEqual(s.payments.map((p) => p.id), ["p1", "p2", "p3"]);
  assert.equal(s.payments[0].months, 1); // 0 месяцев не бывает
  assert.deepEqual(s.payments[0].txs.map((t) => [t.id, t.kind, t.method]), [["t1", "PAYMENT", null], ["t2", "REFUND", "Наличные"]]);
  assert.equal(s.payments[1].txs[0].method, "Kaspi");
  assert.equal(s.payments[1].txs[0].createdBy, "Қырмызы");
  assert.deepEqual(s.payments[1].items, [{ subjectId: "a", subject: "Алгебра", amount: 40_000, lessonsPerMonth: 12 }]);
  assert.equal(s.debt, 25_000 + 20_000); // полностью возвращённый счёт долгом не становится
});

test("остатки занятий: по ученикам, с названием предмета; удалённый предмет пропускается, минус не отдаём", () => {
  const m = lessonsByStudent(new Map([
    ["s1|a", { left: 5, total: 12, unpaid: 0 }], ["s1|g", { left: -1, total: 8, unpaid: 2 }], ["s2|a", { left: 12, total: 12, unpaid: 0 }], ["s2|gone", { left: 1, total: 1, unpaid: 0 }],
  ]), new Map([["a", "Алгебра"], ["g", "Геометрия"]]));
  assert.deepEqual(m.get("s1"), [{ subjectId: "a", subject: "Алгебра", left: 5, total: 12, unpaid: 0 }, { subjectId: "g", subject: "Геометрия", left: 0, total: 8, unpaid: 2 }]);
  assert.equal(m.get("s2")?.length, 1);
  const s = exportStudent(student(), [...(m.get("s1") ?? [])].reverse());
  assert.deepEqual(s.lessons.map((l) => l.subject), ["Алгебра", "Геометрия"]);
});

test("снимок CRM подтверждает только полную выборку по независимым счётчикам", () => {
  const list = [exportStudent(student(), [])];
  const version = 1800000000000123;
  const counts = { students: 1, invoices: 0, transactions: 0 };
  const result = salesSnapshot(list, counts, version);
  assert.equal(result?.complete, true);
  assert.equal(result?.version, version);
  assert.equal(result?.generatedAt, new Date(1800000000000).toISOString());
  assert.deepEqual(result?.counts, counts);
  for (const key of ["students", "invoices", "transactions"] as const) {
    assert.equal(salesSnapshot(list, { ...counts, [key]: counts[key] + 1 }, version), null);
  }
  assert.equal(salesSnapshot(list, counts, NaN), null);
});
