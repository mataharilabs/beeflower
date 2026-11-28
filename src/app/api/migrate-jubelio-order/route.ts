import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  if (req.headers.get("x-secret") !== process.env.MIGRATE_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await prisma.$executeRawUnsafe(`
    ALTER TABLE orders
    ADD COLUMN IF NOT EXISTS "jubelioSalesorderId" INTEGER,
    ADD COLUMN IF NOT EXISTS "jubelioSyncStatus" TEXT,
    ADD COLUMN IF NOT EXISTS "jubelioSyncError" TEXT,
    ADD COLUMN IF NOT EXISTS "jubelioSyncedAt" TIMESTAMP(3);
  `);

  await prisma.$executeRawUnsafe(`
    ALTER TABLE jubelio_settings
    ADD COLUMN IF NOT EXISTS "autoCreateOrder" BOOLEAN NOT NULL DEFAULT false;
  `);

  return NextResponse.json({
    ok: true,
    message: "jubelio order sync columns added to orders + autoCreateOrder to jubelio_settings",
  });
}
