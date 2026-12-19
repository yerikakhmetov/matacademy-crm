import { need, salesHandle } from "@/lib/sales-api";
import { paySalesInvoice } from "@/lib/sales-invoices";
import { parseMoney } from "@/lib/sales-invoice-input";

export const dynamic = "force-dynamic";

// Оплата счёта из CRM продаж (Kaspi/Halyk через LMS). Повтор с тем же ref ничего не добавляет.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return salesHandle(req, async (body) => ({ ok: true, ...(await paySalesInvoice(id, need(parseMoney(body)))) }));
}
