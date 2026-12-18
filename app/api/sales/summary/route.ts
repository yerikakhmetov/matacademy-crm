import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { botKeyOk } from "@/lib/bot-phones";
import { debt, money, parseRange } from "@/lib/sales-summary";

export const dynamic = "force-dynamic";

// Для CRM продаж (sales.matacademy.kz): сводка офлайн-школы за период — приходы и возвраты,
// долги учеников, число учеников. Только чтение, только с ключом SALES_CRM_API_KEY в заголовке x-bot-key.
// ?from=ISO&to=ISO — границы периода (to не включается).
export async function GET(req: NextRequest) {
  if (!botKeyOk(req.headers.get("x-bot-key"), process.env.SALES_CRM_API_KEY)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const q = req.nextUrl.searchParams;
  const range = parseRange(q.get("from"), q.get("to"));
  if (!range) return Response.json({ error: "from и to обязательны (ISO), период до 400 дней" }, { status: 400 });

  const [txs, due, byStatus, fresh] = await Promise.all([
    prisma.paymentTx.findMany({
      where: { date: { gte: range.from, lt: range.to } },
      select: { kind: true, amount: true, method: true, payment: { select: { method: true } } },
    }),
    prisma.payment.findMany({
      where: { status: { in: ["PENDING", "OVERDUE", "PARTIAL"] } },
      select: { studentId: true, amount: true, paidAmount: true, status: true, student: { select: { name: true } } },
    }),
    prisma.student.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.student.count({ where: { createdAt: { gte: range.from, lt: range.to } } }),
  ]);
  const count = (s: string) => byStatus.find((r) => r.status === s)?._count._all ?? 0;
  return Response.json({
    from: range.from.toISOString(), to: range.to.toISOString(),
    money: money(txs),
    debt: debt(due),
    students: { active: count("ACTIVE"), paused: count("PAUSED"), left: count("LEFT"), new: fresh },
    generatedAt: new Date().toISOString(),
  });
}
