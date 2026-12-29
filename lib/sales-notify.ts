import { after } from "next/server";
import { sendSalesSignal } from "./sales-signal";

/** После ответа менеджеру сообщить CRM продаж, что деньги по счетам изменились. */
export const notifySales = () => after(() => sendSalesSignal());
