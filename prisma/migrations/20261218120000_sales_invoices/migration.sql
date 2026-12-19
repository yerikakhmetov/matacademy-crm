-- Счета из CRM продаж: ключ счёта и ключи приходов/возвратов (защита от дублей)
ALTER TABLE "Payment" ADD COLUMN "salesRef" TEXT;
ALTER TABLE "PaymentTx" ADD COLUMN "extRef" TEXT;
CREATE UNIQUE INDEX "Payment_salesRef_key" ON "Payment"("salesRef");
CREATE UNIQUE INDEX "PaymentTx_extRef_key" ON "PaymentTx"("extRef");
