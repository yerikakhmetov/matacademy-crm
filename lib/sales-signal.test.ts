import assert from "node:assert/strict";
import { test } from "node:test";
import { sendSalesSignal } from "./sales-signal.ts";

const env = { SALES_CRM_API_KEY: "k".repeat(32), VERCEL_ENV: "production" };

test("сигнал уходит с ключом и без данных об оплате", async () => {
  let sent: [string, RequestInit] | null = null;
  assert.equal(await sendSalesSignal(env, (async (u: string, i: RequestInit) => { sent = [u, i]; return new Response("{}"); }) as typeof fetch), true);
  const [url, init] = sent!;
  assert.equal(url, "https://sales.matacademy.kz/api/school/changed");
  assert.equal((init.headers as Record<string, string>).authorization, `Bearer ${"k".repeat(32)}`);
  assert.equal(init.body, undefined);
});

test("вне рабочего сайта и без ключа не уходит, сбой CRM не ломает оплату", async () => {
  let calls = 0;
  const f = (async () => { calls++; throw new Error("нет сети"); }) as typeof fetch;
  assert.equal(await sendSalesSignal({ ...env, VERCEL_ENV: "preview" }, f), false);
  assert.equal(await sendSalesSignal({ VERCEL_ENV: "production" }, f), false);
  assert.equal(calls, 0);
  assert.equal(await sendSalesSignal(env, f), false);
  assert.equal(calls, 1);
});
