// Счета, которые выставляет CRM продаж (sales.matacademy.kz) офлайн-ученикам: счёт создаётся здесь,
// деньги приходят через Kaspi/Halyk (LMS), CRM продаж сообщает об оплате и возврате.
// Каждая запись идемпотентна по ключу CRM продаж: Payment.salesRef, PaymentTx.extRef.
// Разбор входа — sales-invoice-input.ts, цена — invoice-pricing.ts (как у формы «Счёт за обучение»).
import { prisma } from "./prisma";
import { logAudit } from "./audit";
import { money } from "./format";
import { recalc } from "./overdue";
import { invalidatePackageAlerts } from "./reminders";
import { notifySales } from "./sales-notify";
import { kzPhone } from "./bot-phones";
import { normalizePhoneOrNull } from "./phone";
import { getSettings, parseDiscounts } from "./settings";
import { schoolToday } from "./school-time";
import { nextStudyMonth, studyMonthLabel } from "./packages";
import { maxRefundable, outstanding, paymentStatus } from "./payments";
import { priceInvoice, usePromoInTx } from "./invoice-pricing";
import { UserError } from "@/app/actions/_shared";
import { splitCustom, type CreateInput, type MoneyInput, type NewStudent, type QuoteInput } from "./sales-invoice-input";
import type { InvoicePrice } from "./invoice-pricing";

// Своя сумма менеджера заменяет расчёт по прайсу; доли предметов — в пропорции прайса (для зарплаты и занятий).
function withCustomTotal(priced: InvoicePrice, amount?: number): InvoicePrice {
  if (!amount) return priced;
  const shares = splitCustom(priced.items.map((i) => ({ weight: i.base })), amount);
  const items = priced.items.map((it, i) => ({ ...it, amount: shares[i].amount }));
  return { ...priced, total: amount, items, promo: null };
}

// Ошибка с HTTP-кодом для API: 404 — нет счёта, 409 — конфликт (выбрать ученика, счёт уже изменился).
export class SalesError extends Error {
  constructor(message: string, readonly status: number, readonly extra?: Record<string, unknown>) {
    super(message);
  }
}

export async function salesPrices() {
  const [subjects, settings] = await Promise.all([
    prisma.subject.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, price: true, lessonsPerMonth: true } }),
    getSettings(),
  ]);
  return { subjects: subjects.filter((s) => s.price > 0), discounts: parseDiscounts(settings.discounts) };
}

async function nextMonthOf(studentId: string | null) {
  if (!studentId) return 1;
  const prev = await prisma.payment.findMany({ where: { studentId }, select: { studyMonth: true, months: true } });
  return nextStudyMonth(prev);
}

export async function salesQuote(q: QuoteInput, parentPhone?: string | null) {
  if (q.studentId && !(await prisma.student.findUnique({ where: { id: q.studentId }, select: { id: true } })))
    throw new SalesError("Ученик не найден в школе", 404);
  const priced = withCustomTotal(await priceInvoice({ studentId: q.studentId, subjectIds: q.subjectIds, months: q.months, discountName: q.discount, promoCode: q.promo, siblingParentPhone: parentPhone }), q.amount);
  const studyMonth = await nextMonthOf(q.studentId);
  return {
    amount: priced.total,
    base: priced.base,
    title: `${priced.plan} · ${studyMonthLabel(studyMonth, q.months)}`,
    items: priced.items.map((i) => ({ subjectId: i.subjectId, subjectName: i.subjectName, amount: i.amount })),
    studyMonth,
  };
}

// Ученик по телефонам нового ученика: ровно один — он; несколько — менеджер выбирает; нет — создаём.
async function resolveStudent(s: NewStudent): Promise<{ id: string; created: boolean }> {
  const want = new Set([kzPhone(s.phone), kzPhone(s.parentPhone)].filter((p): p is string => !!p));
  const all = await prisma.student.findMany({ select: { id: true, name: true, phone: true, parentPhone: true, status: true } });
  const hits = all.filter((x) => [kzPhone(x.phone), kzPhone(x.parentPhone)].some((p) => p && want.has(p)));
  // у родителя может быть несколько детей — выбрать по имени, если оно совпало точно
  const byName = hits.filter((x) => x.name.trim().toLowerCase() === s.name.trim().toLowerCase());
  if (byName.length === 1) return { id: byName[0].id, created: false };
  if (hits.length === 1 && !s.parentPhone) return { id: hits[0].id, created: false };
  if (hits.length > 0)
    throw new SalesError("По этому номеру в школе уже есть ученики — выберите ученика или подтвердите нового", 409, {
      candidates: hits.map((x) => ({ id: x.id, name: x.name, status: x.status })),
    });
  return { id: "", created: true };
}

type SalesInvoice = { paymentId: string; studentId: string; studentCreated: boolean; amount: number; title: string };

async function existing(ref: string): Promise<SalesInvoice | null> {
  const p = await prisma.payment.findUnique({ where: { salesRef: ref }, select: { id: true, studentId: true, amount: true, purpose: true } });
  return p && { paymentId: p.id, studentId: p.studentId, studentCreated: false, amount: p.amount, title: p.purpose };
}

// newStudentConfirmed — менеджер видел кандидатов и всё равно заводит нового (брат/сестра с другим именем).
export async function createSalesInvoice(input: CreateInput, newStudentConfirmed = false): Promise<SalesInvoice> {
  const again = await existing(input.ref);
  if (again) return again;

  let studentId = input.studentId;
  let created = false;
  if (studentId) {
    if (!(await prisma.student.findUnique({ where: { id: studentId }, select: { id: true } }))) throw new SalesError("Ученик не найден в школе", 404);
  } else {
    const r = newStudentConfirmed ? { id: "", created: true } : await resolveStudent(input.student!);
    studentId = r.id || null;
    created = r.created;
  }

  const parentPhone = input.student ? normalizePhoneOrNull(input.student.parentPhone) : null;
  const priced = withCustomTotal(await priceInvoice({
    studentId, subjectIds: input.subjectIds, months: input.months, discountName: input.discount, promoCode: input.promo, siblingParentPhone: parentPhone,
  }), input.amount);
  if (priced.total <= 0) throw new UserError("Сумма счёта должна быть больше нуля");
  const studyMonth = await nextMonthOf(studentId);
  const purpose = `${priced.plan} · ${studyMonthLabel(studyMonth, input.months)}`;
  const date = schoolToday((await getSettings()).tzOffsetHours);

  let payment: { id: string; studentId: string };
  try {
    payment = await prisma.$transaction(async (tx) => {
      let sid = studentId;
      if (!sid) {
        const s = input.student!;
        sid = (await tx.student.create({ data: {
          name: s.name, phone: normalizePhoneOrNull(s.phone), parentName: s.parentName, parentPhone,
          status: "ACTIVE", portalToken: crypto.randomUUID().replace(/-/g, ""),
        } })).id;
      }
      await usePromoInTx(tx, priced.promo);
      return tx.payment.create({
        data: {
          studentId: sid, purpose, amount: priced.total, status: "PENDING", date, months: input.months, studyMonth, salesRef: input.ref,
          items: { create: priced.items.map((it) => ({ subjectId: it.subjectId, subjectName: it.subjectName, amount: it.amount, lessonsPerMonth: it.lessonsPerMonth })) },
        },
        select: { id: true, studentId: true },
      });
    });
  } catch (e) {
    // тот же ref прислали дважды одновременно — второй получает уже созданный счёт
    const dup = (e as { code?: string })?.code === "P2002" ? await existing(input.ref) : null;
    if (dup) return dup;
    throw e;
  }
  await recalc(payment.studentId);
  invalidatePackageAlerts();
  const name = (await prisma.student.findUnique({ where: { id: payment.studentId }, select: { name: true } }))?.name ?? "";
  await logAudit("CREATE", "Счёт", `${name} · ${purpose} · ${money(priced.total)} · CRM продаж (${input.by})${input.amount ? " · своя сумма" : ""}${created ? " · новый ученик" : ""}`);
  return { paymentId: payment.id, studentId: payment.studentId, studentCreated: created, amount: priced.total, title: purpose };
}

async function salesPayment(paymentId: string) {
  const p = await prisma.payment.findUnique({ where: { id: paymentId }, include: { student: { select: { name: true } } } });
  if (!p || !p.salesRef) throw new SalesError("Счёт не найден", 404);
  return p;
}

const STALE = "Счёт изменился во время записи — повторите";

export async function paySalesInvoice(paymentId: string, m: MoneyInput) {
  const done = await prisma.paymentTx.findUnique({ where: { extRef: m.ref }, select: { paymentId: true, kind: true } });
  const p = await salesPayment(paymentId);
  if (done) {
    if (done.paymentId !== paymentId || done.kind !== "PAYMENT") throw new SalesError("Этот ключ уже использован для другой операции", 409);
    return { paidAmount: p.paidAmount, status: p.status };
  }
  // Сумму, больше остатка, не урезаем молча: пусть менеджеры разберутся (счёт правили в школе?)
  if (m.amount > outstanding(p.amount, p.paidAmount))
    throw new SalesError(`Оплата ${money(m.amount)} больше остатка по счёту ${money(outstanding(p.amount, p.paidAmount))} — счёт изменили в школе`, 409);
  const paidAmount = p.paidAmount + m.amount;
  const method = m.method ?? "Kaspi";
  const status = paymentStatus(p.amount, paidAmount, p.date);
  await prisma.$transaction(async (tx) => {
    const upd = await tx.payment.updateMany({ where: { id: p.id, paidAmount: p.paidAmount }, data: { paidAmount, method, status } });
    if (upd.count === 0) throw new SalesError(STALE, 409);
    await tx.paymentTx.create({ data: { paymentId: p.id, kind: "PAYMENT", amount: m.amount, method, date: m.date, note: m.note, createdBy: "CRM продаж", extRef: m.ref } });
  });
  await recalc(p.studentId);
  invalidatePackageAlerts();
  await logAudit("UPDATE", "Оплата", `${p.student.name} · принято ${money(m.amount)} (${method}) · CRM продаж`);
  notifySales();
  return { paidAmount, status };
}

export async function refundSalesInvoice(paymentId: string, m: MoneyInput) {
  const done = await prisma.paymentTx.findUnique({ where: { extRef: m.ref }, select: { paymentId: true, kind: true } });
  const p = await salesPayment(paymentId);
  if (done) {
    if (done.paymentId !== paymentId || done.kind !== "REFUND") throw new SalesError("Этот ключ уже использован для другой операции", 409);
    return { refundedAmount: p.refundedAmount };
  }
  if (m.amount > maxRefundable(p.paidAmount, p.refundedAmount)) throw new SalesError("Возврат больше полученной суммы", 409);
  const refundedAmount = p.refundedAmount + m.amount;
  await prisma.$transaction(async (tx) => {
    const upd = await tx.payment.updateMany({ where: { id: p.id, paidAmount: p.paidAmount, refundedAmount: p.refundedAmount }, data: { refundedAmount } });
    if (upd.count === 0) throw new SalesError(STALE, 409);
    await tx.paymentTx.create({ data: { paymentId: p.id, kind: "REFUND", amount: m.amount, method: m.method ?? p.method, date: m.date, note: m.note, createdBy: "CRM продаж", extRef: m.ref } });
  });
  await recalc(p.studentId);
  invalidatePackageAlerts();
  await logAudit("UPDATE", "Возврат", `${p.student.name} · ${money(m.amount)} · CRM продаж`);
  notifySales();
  return { refundedAmount };
}

// Счёт, по которому денег не было, удаляется (клиент передумал, счёт Kaspi истёк). Использованный промокод не возвращаем:
// так же поступает удаление счёта в самой школе.
export async function cancelSalesInvoice(paymentId: string) {
  const p = await salesPayment(paymentId);
  const moved = await prisma.paymentTx.count({ where: { paymentId: p.id } });
  if (moved > 0 || p.paidAmount > 0) throw new SalesError("По счёту уже есть оплата — отменить нельзя", 409);
  const del = await prisma.payment.deleteMany({ where: { id: p.id, paidAmount: 0 } });
  if (del.count === 0) throw new SalesError(STALE, 409);
  await recalc(p.studentId);
  invalidatePackageAlerts();
  await logAudit("DELETE", "Счёт", `${p.student.name} · ${p.purpose} · ${money(p.amount)} · отменён в CRM продаж`);
  return { ok: true as const };
}
