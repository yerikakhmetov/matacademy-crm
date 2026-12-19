// Цена счёта за обучение по предметам: прайс + все скидки (спец-скидка, пакет предметов,
// персональная, брат/сестра, промокод). Один расчёт для формы «Счёт за обучение» и для
// счетов, которые выставляет CRM продаж (app/api/sales/invoices).
import { prisma } from "./prisma";
import { UserError } from "@/app/actions/_shared";
import { getSettings, parseDiscounts, parseMultiTiers, multiTierFor, computePricing, isDiscountMode } from "./settings";

export type InvoiceItem = { subjectId: string; subjectName: string; base: number; amount: number; lessonsPerMonth: number | null };
export type InvoicePrice = {
  plan: string; // «Алгебра + Геометрия»
  base: number;
  total: number;
  items: InvoiceItem[];
  promo: { id: string; maxUses: number } | null; // промокод списывается при создании счёта
};

const normPromo = (code: string) => code.trim().toUpperCase().replace(/\s+/g, "");

// studentId = null — новый ученик: персональной скидки нет; «брат/сестра» — по siblingParentPhone.
export async function priceInvoice(opts: {
  studentId: string | null;
  subjectIds: string[];
  months: number;
  discountName?: string;
  promoCode?: string;
  siblingParentPhone?: string | null;
}): Promise<InvoicePrice> {
  const settings = await getSettings();
  const subs = await prisma.subject.findMany({ where: { id: { in: opts.subjectIds } } });
  // сохранить порядок выбора
  const chosen = opts.subjectIds.map((id) => subs.find((s) => s.id === id)).filter(Boolean) as typeof subs;
  if (chosen.length === 0) throw new UserError("Предметы не найдены");

  const disc = opts.discountName ? parseDiscounts(settings.discounts).find((d) => d.name === opts.discountName) : undefined;
  const discountPct = disc ? disc.percent : 0;
  // Порог за количество предметов: либо процент, либо фиксированная цена пакета.
  const tier = multiTierFor(chosen.length, parseMultiTiers(settings.multiDiscount));
  const packagePrice = tier?.fixed ?? null;
  // если пакет задан ценой, процентной мульти-скидки быть не должно — иначе двойной счёт
  const multiTierPct = packagePrice != null ? 0 : (tier?.percent ?? 0);

  // Персональная скидка ученика и авто-скидка «брат/сестра» (по телефону родителя)
  const student = opts.studentId
    ? await prisma.student.findUnique({ where: { id: opts.studentId }, select: { personalDiscount: true, parentPhone: true } })
    : null;
  const personalPct = Math.max(0, student?.personalDiscount ?? 0);
  const parentPhone = student?.parentPhone ?? opts.siblingParentPhone ?? null;
  let siblingPct = 0;
  if (settings.siblingDiscount > 0 && parentPhone) {
    const sib = await prisma.student.count({
      where: { ...(opts.studentId ? { id: { not: opts.studentId } } : {}), status: "ACTIVE", parentPhone },
    });
    if (sib > 0) siblingPct = settings.siblingDiscount;
  }

  // Промокод (если введён и действителен)
  let promoPct = 0;
  let promo: InvoicePrice["promo"] = null;
  if (opts.promoCode?.trim()) {
    const p = await prisma.promoCode.findUnique({ where: { code: normPromo(opts.promoCode) } });
    if (!p || !p.active) throw new UserError("Промокод не найден или отключён");
    if (p.maxUses > 0 && p.usedCount >= p.maxUses) throw new UserError("Промокод исчерпан");
    if (p.expiresAt && p.expiresAt < new Date()) throw new UserError("Срок действия промокода истёк");
    promoPct = p.percent;
    promo = { id: p.id, maxUses: p.maxUses };
  }

  const mode = isDiscountMode(settings.discountMode) ? settings.discountMode : "add";
  const pricing = computePricing({
    subjects: chosen.map((s) => ({ id: s.id, name: s.name, price: s.price, lessonsPerMonth: s.lessonsPerMonth })),
    months: opts.months,
    discountParts: [discountPct, multiTierPct, personalPct, siblingPct, promoPct],
    mode,
    packagePrice,
  });
  return {
    plan: chosen.map((s) => s.name).join(" + "),
    base: pricing.base,
    total: pricing.total,
    items: pricing.items.map((it) => ({
      subjectId: it.id,
      subjectName: it.name,
      base: it.base,
      amount: it.amount,
      lessonsPerMonth: chosen.find((s) => s.id === it.id)?.lessonsPerMonth ?? null,
    })),
    promo,
  };
}

// Списать использование промокода внутри транзакции создания счёта: лимит проверяется
// в той же записи, два одновременных счёта не превысят maxUses.
export async function usePromoInTx(tx: Pick<typeof prisma, "promoCode">, promo: InvoicePrice["promo"]) {
  if (!promo) return;
  const used = await tx.promoCode.updateMany({
    where: promo.maxUses > 0 ? { id: promo.id, usedCount: { lt: promo.maxUses } } : { id: promo.id },
    data: { usedCount: { increment: 1 } },
  });
  if (used.count === 0) throw new UserError("Промокод исчерпан");
}
