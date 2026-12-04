import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { botKeyOk, offlinePhones } from "@/lib/bot-phones";

export const dynamic = "force-dynamic";

// Для WhatsApp-бота MatAcademy: номера всех учеников офлайн-школы и их родителей (и ушедших тоже),
// чтобы бот не слал им напоминания об онлайн-оплате. Только с ключом BOT_API_KEY в заголовке x-bot-key.
export async function GET(req: NextRequest) {
  if (!botKeyOk(req.headers.get("x-bot-key"), process.env.BOT_API_KEY)) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const students = await prisma.student.findMany({ select: { phone: true, parentPhone: true } });
  return Response.json({ phones: offlinePhones(students), students: students.length });
}
