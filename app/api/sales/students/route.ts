import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { botKeyOk } from "@/lib/bot-phones";
import { lessonsLeftAll } from "@/lib/payroll";
import { exportStudent, lessonsByStudent, salesSnapshot } from "@/lib/sales-students";

export const dynamic = "force-dynamic";

// Для CRM продаж (sales.matacademy.kz): все ученики школы, включая ушедших, с историей счетов,
// движениями денег и остатком оплаченных занятий. Только чтение, только с ключом SALES_CRM_API_KEY
// в заголовке x-bot-key. Отдаёт снимок целиком — CRM сама сверяет, что изменилось или удалено.
export async function GET(req: NextRequest) {
  if (!botKeyOk(req.headers.get("x-bot-key"), process.env.SALES_CRM_API_KEY)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Счётчики берём независимо от вложенной выборки. Все запросы читают одну версию базы.
  const snapshot = await prisma.$transaction(async (tx) => {
    const [stamp] = await tx.$queryRaw<{ version: bigint }[]>`
      SELECT (EXTRACT(EPOCH FROM statement_timestamp()) * 1000000)::bigint AS version`;
    const [students, subjects, pupils, invoices, transactions] = await Promise.all([
      tx.student.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true, name: true, phone: true, parentName: true, parentPhone: true, grade: true, status: true, personalDiscount: true, createdAt: true,
          groups: { select: { name: true, subject: { select: { name: true } } } },
          payments: {
            select: {
              id: true, purpose: true, method: true, amount: true, paidAmount: true, refundedAmount: true, status: true, date: true, months: true, studyMonth: true,
              items: { select: { subjectId: true, subjectName: true, amount: true, lessonsPerMonth: true } },
              txs: { select: { id: true, kind: true, amount: true, method: true, date: true, note: true, createdBy: true } },
            },
          },
        },
      }),
      tx.subject.findMany({ select: { id: true, name: true } }),
      tx.student.count(), tx.payment.count(), tx.paymentTx.count(),
    ]);
    const lessons = lessonsByStudent(
      await lessonsLeftAll(students.map((s) => s.id), tx),
      new Map(subjects.map((s) => [s.id, s.name])),
    );
    return salesSnapshot(
      students.map((s) => exportStudent(s, lessons.get(s.id) ?? [])),
      { students: pupils, invoices, transactions },
      Number(stamp.version),
    );
  }, { isolationLevel: "RepeatableRead", timeout: 45_000 });
  if (!snapshot) return Response.json({ error: "Incomplete snapshot" }, { status: 503 });
  return Response.json(snapshot, { headers: { "Cache-Control": "private, no-store" } });
}
