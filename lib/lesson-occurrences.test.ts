import { test } from "node:test";
import assert from "node:assert/strict";
import { isPast, moveTargetProblem, occKey, occurrencesBetween, unfilled, type OccSlot } from "./lesson-occurrences.ts";

const D = (iso: string) => new Date(iso + "T00:00:00.000Z");
// 2026-12-07 — понедельник
const mon: OccSlot = { id: "L1", groupId: "G", dayOfWeek: 1, startTime: "16:00" };
const wed: OccSlot = { id: "L2", groupId: "G", dayOfWeek: 3, startTime: "18:00" };
const G = [{ id: "G", startDate: null }];

test("слоты по расписанию в интервале", () => {
  const occ = occurrencesBetween([mon, wed], G, [], D("2026-12-07"), D("2026-12-14"));
  assert.deepEqual(occ.map((o) => `${o.lessonId} ${o.iso} ${o.time}`), ["L1 2026-12-07 16:00", "L2 2026-12-09 18:00"]);
});

test("перенесённое занятие появляется на новой дате со своим временем", () => {
  const moved = [{ lessonId: "L1", date: D("2026-12-12"), movedFrom: D("2026-12-07"), movedTime: "11:00" }];
  const occ = occurrencesBetween([mon], G, moved, D("2026-12-07"), D("2026-12-14"));
  assert.equal(occ.length, 2);
  assert.deepEqual(occ[1], { lessonId: "L1", groupId: "G", date: D("2026-12-12"), iso: "2026-12-12", time: "11:00", movedFrom: "2026-12-07" });
});

test("перенос вне интервала и без времени", () => {
  const moved = [{ lessonId: "L1", date: D("2026-12-20"), movedFrom: D("2026-12-07"), movedTime: null }];
  assert.equal(occurrencesBetween([mon], G, moved, D("2026-12-07"), D("2026-12-14")).length, 1);
  const occ = occurrencesBetween([mon], G, moved, D("2026-12-15"), D("2026-12-22"));
  assert.deepEqual(occ.map((o) => `${o.iso} ${o.time}`), ["2026-12-20 16:00", "2026-12-21 16:00"]);
});

test("начало группы и архив слота", () => {
  const occ = occurrencesBetween([{ ...mon, archivedAt: D("2026-12-14") }], [{ id: "G", startDate: D("2026-12-08") }], [], D("2026-12-01"), D("2026-12-22"));
  assert.equal(occ.length, 0); // 07.12 — до начала группы, 14.12 — слот уже убран
});

test("незаполненные: прошли, без отметок и без отмены", () => {
  const occ = occurrencesBetween([mon, wed], G, [], D("2026-11-30"), D("2026-12-10"));
  // 30.11, 02.12, 07.12, 09.12
  const marked = new Set([occKey("L1", "2026-11-30")]);
  const closed = new Set([occKey("L2", "2026-12-02")]);
  const res = unfilled(occ, marked, closed, "2026-12-09", "17:00");
  assert.deepEqual(res.map((o) => o.iso), ["2026-12-07"]); // 09.12 в 18:00 ещё не началось
  assert.equal(isPast({ iso: "2026-12-09", time: "18:00" }, "2026-12-09", "18:00"), true);
});

test("куда можно перенести", () => {
  assert.equal(moveTargetProblem(mon, G[0], "2026-12-07", "2026-12-12"), null);
  assert.match(moveTargetProblem(mon, G[0], "2026-12-07", "2026-12-07")!, /совпадает/);
  assert.match(moveTargetProblem(mon, G[0], "2026-12-07", "2026-12-14")!, /по расписанию/);
  assert.equal(moveTargetProblem({ ...mon, archivedAt: D("2026-12-10") }, G[0], "2026-12-07", "2026-12-14"), null);
  assert.match(moveTargetProblem(mon, G[0], "2026-12-07", "")!, /дату/);
});
