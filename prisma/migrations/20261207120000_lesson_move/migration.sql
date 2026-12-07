-- Перенос занятия на другую дату: исходная дата отменяется с movedTo, новая получает movedFrom (+ время).
ALTER TABLE "LessonSession" ADD COLUMN "movedTo" TIMESTAMP(3);
ALTER TABLE "LessonSession" ADD COLUMN "movedFrom" TIMESTAMP(3);
ALTER TABLE "LessonSession" ADD COLUMN "movedTime" TEXT;
CREATE INDEX "LessonSession_date_idx" ON "LessonSession"("date");
