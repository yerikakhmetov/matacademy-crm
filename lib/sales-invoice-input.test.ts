import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCreate, parseMoney, parseQuote, splitCustom } from "./sales-invoice-input.ts";

test("расчёт: предметы без повторов, месяцы в пределах", () => {
  const r = parseQuote({ subjectIds: ["a", "b", "a", 5, ""], months: 3, discount: " Отличник ", promo: "" });
  assert.deepEqual(r, { ok: true, value: { studentId: null, subjectIds: ["a", "b"], months: 3, discount: "Отличник", promo: undefined } });
  assert.equal(parseQuote({ subjectIds: [], months: 1 }).ok, false);
  assert.equal(parseQuote({ subjectIds: ["a"], months: 13 }).ok, false);
  assert.equal(parseQuote({ subjectIds: ["a"], months: 0 }).ok, false);
  assert.equal(parseQuote(null).ok, false);
  // месяцы не указаны — один
  const one = parseQuote({ subjectIds: ["a"] });
  assert.ok(one.ok && one.value.months === 1);
});

test("создание: ключ обязателен, новый ученик — имя и хотя бы один телефон", () => {
  const base = { subjectIds: ["a"], months: 1 };
  assert.equal(parseCreate({ ...base, studentId: "s1" }).ok, false); // нет ref
  assert.equal(parseCreate({ ...base, studentId: "s1", ref: "bad ref!" }).ok, false);
  const known = parseCreate({ ...base, studentId: "s1", ref: "sales:deal1:abc", by: "Айгерим" });
  assert.ok(known.ok && known.value.student === null && known.value.by === "Айгерим");
  assert.equal(parseCreate({ ...base, ref: "sales:deal1:abc", student: { name: "А" } }).ok, false);
  assert.equal(parseCreate({ ...base, ref: "sales:deal1:abc", student: { name: "Алия" } }).ok, false); // без телефонов
  const fresh = parseCreate({ ...base, ref: "sales:deal1:abc", student: { name: " Алия ", parentPhone: "+7 701 000 00 00" } });
  assert.ok(fresh.ok);
  if (fresh.ok) {
    assert.deepEqual(fresh.value.student, { name: "Алия", phone: null, parentName: null, parentPhone: "+7 701 000 00 00" });
    assert.equal(fresh.value.by, "менеджер");
  }
});

test("приход/возврат: целая положительная сумма, дата, способ из списка", () => {
  const ok = parseMoney({ ref: "offline:123e4567", amount: 60000, paidAt: "2026-12-18T10:00:00Z", method: "Kaspi" });
  assert.ok(ok.ok && ok.value.amount === 60000 && ok.value.method === "Kaspi" && ok.value.date.toISOString() === "2026-12-18T10:00:00.000Z");
  const odd = parseMoney({ ref: "offline:123e4567", amount: 100, method: "Биткоин" });
  assert.ok(odd.ok && odd.value.method === null);
  for (const amount of [0, -5, 10.5, "100", 60_000_000]) assert.equal(parseMoney({ ref: "offline:123e4567", amount }).ok, false);
  assert.equal(parseMoney({ ref: "offline:123e4567", amount: 1, paidAt: "вчера" }).ok, false);
  assert.equal(parseMoney({ amount: 1 }).ok, false);
});

test("своя сумма: целая положительная, скидка и промокод при ней не действуют", () => {
  const r = parseQuote({ subjectIds: ["a"], months: 1, amount: 42500, discount: "Отличник", promo: "NEW" });
  assert.deepEqual(r, { ok: true, value: { studentId: null, subjectIds: ["a"], months: 1, discount: undefined, promo: undefined, amount: 42500 } });
  for (const amount of [0, -1, 10.5, "42500", 60_000_000]) assert.equal(parseQuote({ subjectIds: ["a"], amount }).ok, false);
  const none = parseQuote({ subjectIds: ["a"], amount: null, promo: "NEW" });
  assert.ok(none.ok && none.value.amount === undefined && none.value.promo === "NEW");
});

test("своя сумма делится по предметам пропорционально прайсу, без потери тенге", () => {
  const two = splitCustom([{ id: "a", weight: 24000 }, { id: "b", weight: 18000 }], 42500);
  assert.deepEqual(two.map((i) => i.amount), [24285, 18215]);
  assert.equal(two.reduce((a, i) => a + i.amount, 0), 42500);
  assert.deepEqual(splitCustom([{ weight: 30000 }], 42500).map((i) => i.amount), [42500]);
  assert.deepEqual(splitCustom([{ weight: 0 }, { weight: 0 }], 101).map((i) => i.amount), [50, 51]);
});
