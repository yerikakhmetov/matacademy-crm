import { need, salesHandle } from "@/lib/sales-api";
import { salesQuote } from "@/lib/sales-invoices";
import { parseQuote } from "@/lib/sales-invoice-input";

export const dynamic = "force-dynamic";

// Сумма счёта по прайсу и скидкам школы — без записи. parentPhone — для скидки «брат/сестра» нового ученика.
export async function POST(req: Request) {
  return salesHandle(req, (body) => {
    const q = need(parseQuote(body));
    const parentPhone = typeof (body as { parentPhone?: unknown }).parentPhone === "string" ? (body as { parentPhone: string }).parentPhone : null;
    return salesQuote(q, parentPhone);
  });
}
