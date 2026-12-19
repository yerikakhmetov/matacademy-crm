import { need, salesHandle } from "@/lib/sales-api";
import { refundSalesInvoice } from "@/lib/sales-invoices";
import { parseMoney } from "@/lib/sales-invoice-input";

export const dynamic = "force-dynamic";

// Возврат по счёту из CRM продаж (через кассу Kaspi). Повтор с тем же ref ничего не добавляет.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return salesHandle(req, async (body) => ({ ok: true, ...(await refundSalesInvoice(id, need(parseMoney(body)))) }));
}
