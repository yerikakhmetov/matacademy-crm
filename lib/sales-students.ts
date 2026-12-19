import { kzPhone } from "./bot-phones.ts";
import { outstanding } from "./payments.ts";

// Полная выгрузка учеников для CRM продаж (sales.matacademy.kz): кто учился, по каким предметам,
// все счета, все движения денег (приходы и возвраты) и остаток оплаченных занятий.
// Только чтение. CRM забирает снимок целиком и сверяет у себя: в школе счета и движения
// можно править и удалять без следа, поэтому «изменения с даты» отдать нельзя.
// Секреты ученика (токены кабинета, Telegram) сюда не попадают.

export type ExportStudentRow = {
  id: string; name: string; phone: string | null; parentName: string | null; parentPhone: string | null;
  grade: string | null; status: string; personalDiscount: number; createdAt: Date;
  groups: { name: string; subject: { name: string } | null }[];
  payments: {
    id: string; purpose: string; method: string | null; amount: number; paidAmount: number; refundedAmount: number;
    status: string; date: Date; months: number; studyMonth: number | null;
    items: { subjectId: string | null; subjectName: string; amount: number; lessonsPerMonth: number | null }[];
    txs: { id: string; kind: string; amount: number; method: string | null; date: Date; note: string | null; createdBy: string | null }[];
  }[];
};
export type ExportLessons = { subjectId: string; subject: string; left: number; total: number; unpaid: number };

const iso = (d: Date) => d.toISOString();
const byDate = <T extends { date: Date; id: string }>(a: T, b: T) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id);

/** Один ученик для CRM: телефоны — как в школе и ключом 7XXXXXXXXXX; долг — остатки по неоплаченным счетам. */
export function exportStudent(s: ExportStudentRow, lessons: ExportLessons[]) {
  const payments = [...s.payments].sort(byDate).map((p) => ({
    id: p.id, purpose: p.purpose, method: p.method, amount: p.amount, paidAmount: p.paidAmount, refundedAmount: p.refundedAmount,
    status: p.status, date: iso(p.date), months: Math.max(1, p.months), studyMonth: p.studyMonth,
    items: p.items.map((i) => ({ subjectId: i.subjectId, subject: i.subjectName, amount: i.amount, lessonsPerMonth: i.lessonsPerMonth })),
    // способ движения, иначе — способ счёта: так же считает сводка
    txs: [...p.txs].sort(byDate).map((t) => ({
      id: t.id, kind: t.kind === "REFUND" ? "REFUND" as const : "PAYMENT" as const, amount: t.amount,
      method: (t.method ?? p.method ?? "").trim() || null, date: iso(t.date), note: t.note, createdBy: t.createdBy,
    })),
  }));
  const debt = s.payments.reduce((a, p) => a + (["PENDING", "OVERDUE", "PARTIAL"].includes(p.status) ? outstanding(p.amount, p.paidAmount) : 0), 0);
  return {
    id: s.id, name: s.name, grade: s.grade, status: s.status, personalDiscount: s.personalDiscount, createdAt: iso(s.createdAt),
    phone: s.phone, phoneKey: kzPhone(s.phone), parentName: s.parentName, parentPhone: s.parentPhone, parentPhoneKey: kzPhone(s.parentPhone),
    groups: s.groups.map((g) => ({ name: g.name, subject: g.subject?.name ?? null })),
    debt, payments,
    lessons: [...lessons].sort((a, b) => a.subject.localeCompare(b.subject)),
  };
}
export type ExportStudent = ReturnType<typeof exportStudent>;

/** Остатки занятий по ученикам из общей карты «ученик|предмет» (ключ leftKey). Предмет удалён — строки нет. */
export function lessonsByStudent(left: Map<string, { left: number; total: number; unpaid: number }>, subjects: Map<string, string>): Map<string, ExportLessons[]> {
  const out = new Map<string, ExportLessons[]>();
  for (const [k, v] of left) {
    const i = k.indexOf("|");
    const subjectId = k.slice(i + 1);
    const subject = subjects.get(subjectId);
    if (i < 0 || !subject) continue;
    const studentId = k.slice(0, i);
    const list = out.get(studentId) ?? [];
    list.push({ subjectId, subject, left: Math.max(0, v.left), total: v.total, unpaid: v.unpaid });
    out.set(studentId, list);
  }
  return out;
}

/** Версия — микросекунды по часам PostgreSQL в начале чтения снимка. */
export function salesSnapshot(
  students: ExportStudent[],
  counts: { students: number; invoices: number; transactions: number },
  version: number,
) {
  const invoices = students.flatMap(s => s.payments);
  const transactions = invoices.reduce((sum, p) => sum + p.txs.length, 0);
  if (!Number.isSafeInteger(version) || version <= 0 || counts.students !== students.length ||
      counts.invoices !== invoices.length || counts.transactions !== transactions) return null;
  return { students, generatedAt: new Date(Math.floor(version / 1000)).toISOString(), complete: true, version, counts };
}
