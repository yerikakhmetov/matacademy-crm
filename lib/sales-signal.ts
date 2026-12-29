// Сигнал CRM продаж (sales.matacademy.kz): в школе записали оплату, возврат или исправили счёт. Данных в нём нет —
// CRM сама забирает /api/sales/students и сразу открывает оплаченные предметы в LMS.
// Не дошёл — не страшно: та же выгрузка забирается раз в час. Приём оплаты он не задерживает и не ломает.
type Env = { SALES_CRM_API_KEY?: string; SALES_CRM_URL?: string; VERCEL_ENV?: string };

export async function sendSalesSignal(env: Env = process.env as Env, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const key = env.SALES_CRM_API_KEY ?? "";
  // только рабочий сайт: проверочные сборки и локальный запуск рабочую CRM не трогают
  if (key.length < 32 || env.VERCEL_ENV !== "production") return false;
  try {
    const res = await fetchImpl(`${env.SALES_CRM_URL ?? "https://sales.matacademy.kz"}/api/school/changed`, {
      method: "POST", headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(5_000), redirect: "error",
    });
    if (!res.ok) console.error("sales signal", res.status);
    return res.ok;
  } catch (e) {
    console.error("sales signal", e instanceof Error ? e.message : e);
    return false;
  }
}
