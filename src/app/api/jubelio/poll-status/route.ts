import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getJubelioOrder, getJubelioSettings } from "@/lib/jubelio";

export const maxDuration = 60;

/**
 * Polling status order Jubelio → website.
 * Dipanggil Vercel Cron (Authorization: Bearer CRON_SECRET) atau manual via x-secret.
 * - Jubelio punya tracking_no & website belum → set resi + status SHIPPED
 * - Jubelio canceled & website belum → set CANCELLED
 */
export async function GET(req: NextRequest) {
  const bearer = req.headers.get("authorization");
  const xSecret = req.headers.get("x-secret");
  const cronOk = process.env.CRON_SECRET && bearer === `Bearer ${process.env.CRON_SECRET}`;
  const secretOk = process.env.MIGRATE_SECRET && xSecret === process.env.MIGRATE_SECRET;
  if (!cronOk && !secretOk) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await getJubelioSettings();
  if (!settings.email || !settings.password) {
    return NextResponse.json({ ok: true, skipped: "Jubelio belum dikonfigurasi" });
  }

  // Order yang sudah tersinkron dan masih berjalan
  const orders = await prisma.order.findMany({
    where: {
      jubelioSalesorderId: { not: null },
      status: { in: ["PAID", "PROCESSING"] },
    },
    select: {
      id: true,
      orderNumber: true,
      status: true,
      awbNumber: true,
      jubelioSalesorderId: true,
    },
    take: 50,
    orderBy: { updatedAt: "asc" },
  });

  const changes: { orderNumber: string; change: string }[] = [];

  for (const order of orders) {
    try {
      const jub = await getJubelioOrder(order.jubelioSalesorderId!);
      if (!jub) continue;

      if (jub.isCanceled && order.status !== "CANCELLED") {
        await prisma.order.update({
          where: { id: order.id },
          data: { status: "CANCELLED", updatedBy: "Jubelio Sync" },
        });
        changes.push({ orderNumber: order.orderNumber, change: "CANCELLED (dibatalkan di Jubelio)" });
        continue;
      }

      if (jub.trackingNo && !order.awbNumber) {
        await prisma.order.update({
          where: { id: order.id },
          data: {
            awbNumber: jub.trackingNo,
            awbCourier: jub.shipper ?? undefined,
            status: "SHIPPED",
            updatedBy: "Jubelio Sync",
          },
        });
        changes.push({ orderNumber: order.orderNumber, change: `SHIPPED (resi ${jub.trackingNo})` });
      }
    } catch (e) {
      console.error(`[jubelio poll] order ${order.orderNumber}:`, e);
    }
  }

  return NextResponse.json({ ok: true, checked: orders.length, changes });
}
