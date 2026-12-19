// Общая обвязка API для CRM продаж: ключ SALES_CRM_API_KEY в x-bot-key, JSON-ответы, ошибки → HTTP-коды.
import { botKeyOk } from "./bot-phones";
import { SalesError } from "./sales-invoices";
import { UserError } from "@/app/actions/_shared";

export const salesAuthorized = (req: Request) => botKeyOk(req.headers.get("x-bot-key"), process.env.SALES_CRM_API_KEY);

export async function salesHandle(req: Request, fn: (body: unknown) => Promise<unknown>) {
  if (!salesAuthorized(req)) return Response.json({ error: "Unauthorized" }, { status: 401 });
  let body: unknown = null;
  if (req.method !== "GET") {
    try { body = await req.json(); } catch { return Response.json({ error: "Тело запроса — JSON" }, { status: 400 }); }
  }
  try {
    return Response.json(await fn(body));
  } catch (e) {
    if (e instanceof SalesError) return Response.json({ error: e.message, ...e.extra }, { status: e.status });
    if (e instanceof UserError) return Response.json({ error: e.message }, { status: 400 });
    console.error("sales api", e);
    return Response.json({ error: "Внутренняя ошибка школьной CRM" }, { status: 500 });
  }
}

// Разобранный вход или 400
export function need<T>(r: { ok: true; value: T } | { ok: false; error: string }): T {
  if (!r.ok) throw new UserError(r.error);
  return r.value;
}
