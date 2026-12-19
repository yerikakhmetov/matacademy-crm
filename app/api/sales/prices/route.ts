import { salesHandle } from "@/lib/sales-api";
import { salesPrices } from "@/lib/sales-invoices";

export const dynamic = "force-dynamic";

// Для CRM продаж: прайс предметов и спец-скидки школы — из них менеджер собирает счёт офлайн-ученику.
export async function GET(req: Request) {
  return salesHandle(req, () => salesPrices());
}
