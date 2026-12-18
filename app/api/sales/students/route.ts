import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { botKeyOk } from "@/lib/bot-phones";
import { lessonsLeftAll } from "@/lib/payroll";
import { exportStudent, lessonsByStudent } from "@/lib/sales-students";

export const dynamic = "force-dynamic";

// Для CRM продаж (sales.matacademy.kz): все ученики школы, включая ушедших, с историей счетов,
// движениями денег и остатком оплаченных занятий. Только чтение, только с ключом SALES_CRM_API_KEY
// в заголовке x-bot-key. Отдаёт снимок целиком — CRM сама сверяет, что изменилось или удалено.
export async function GET(req: NextRequest) {
  if (!botKeyOk(req.headers.get("x-bot-key"), process.env.SALES_CRM_API_KEY)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [students, subjects] = await Promise.all([
    prisma.student.findMany({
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
    prisma.subject.findMany({ select: { id: true, name: true } }),
  ]);
  const lessons = lessonsByStudent(await lessonsLeftAll(students.map((s) => s.id)), new Map(subjects.map((s) => [s.id, s.name])));
  return Response.json({
    students: students.map((s) => exportStudent(s, lessons.get(s.id) ?? [])),
    generatedAt: new Date().toISOString(),
  });
}
