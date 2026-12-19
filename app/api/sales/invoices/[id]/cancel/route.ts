import { salesHandle } from "@/lib/sales-api";
import { cancelSalesInvoice } from "@/lib/sales-invoices";

export const dynamic = "force-dynamic";

// Отмена неоплаченного счёта из CRM продаж (клиент передумал, счёт Kaspi истёк). С оплатой — 409.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return salesHandle(req, () => cancelSalesInvoice(id));
}
