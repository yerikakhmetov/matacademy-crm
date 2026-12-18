// Знак движения денег: возврат уменьшает доход. Отдельный файл без Prisma — для чистых расчётов и тестов.
export function txSign(kind: string): 1 | -1 {
  return kind === "REFUND" ? -1 : 1;
}
