import { need, salesHandle } from "@/lib/sales-api";
import { createSalesInvoice } from "@/lib/sales-invoices";
import { parseCreate } from "@/lib/sales-invoice-input";

export const dynamic = "force-dynamic";

// Счёт офлайн-ученику из CRM продаж (статус «Ожидает»). Повтор с тем же ref возвращает тот же счёт.
// Нет studentId — ученик ищется по телефонам; несколько совпадений → 409 с candidates;
// confirmNew: true — менеджер подтвердил, что это новый ученик.
export async function POST(req: Request) {
  return salesHandle(req, (body) => createSalesInvoice(need(parseCreate(body)), (body as { confirmNew?: unknown }).confirmNew === true));
}
