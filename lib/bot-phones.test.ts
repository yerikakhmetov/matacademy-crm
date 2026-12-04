import { test } from "node:test";
import assert from "node:assert/strict";
import { botKeyOk, kzPhone, offlinePhones } from "./bot-phones.ts";

test("номер в любом виде приводится к 7XXXXXXXXXX", () => {
  assert.equal(kzPhone("+7 (776) 078-25-76"), "77760782576");
  assert.equal(kzPhone("87760782576"), "77760782576");
  assert.equal(kzPhone("7760782576"), "77760782576");
  assert.equal(kzPhone("12345"), null);
  assert.equal(kzPhone(null), null);
});

test("номера ученика и родителя, без повторов и пустых", () => {
  assert.deepEqual(offlinePhones([
    { phone: "+7 776 078 25 76", parentPhone: "8 (701) 000-00-01" },
    { phone: null, parentPhone: "+77010000001" },
    { phone: "", parentPhone: null },
  ]), ["77010000001", "77760782576"]);
});

test("ключ бота: без BOT_API_KEY или с чужим ключом — отказ", () => {
  const key = "k".repeat(40);
  assert.equal(botKeyOk(key, undefined), false);
  assert.equal(botKeyOk(key, "short"), false);
  assert.equal(botKeyOk(null, key), false);
  assert.equal(botKeyOk("x".repeat(40), key), false);
  assert.equal(botKeyOk(key, key), true);
});
