import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  if (req.headers.get("x-secret") !== process.env.MIGRATE_SECRET) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS jubelio_settings (
      "id" TEXT PRIMARY KEY DEFAULT 'singleton',
      "baseUrl" TEXT NOT NULL DEFAULT 'https://api2.jubelio.com',
      "email" TEXT,
      "password" TEXT,
      "token" TEXT,
      "tokenExpiresAt" TIMESTAMP(3),
      "locationId" TEXT,
      "locationName" TEXT,
      "storeId" TEXT,
      "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
  `);

  return NextResponse.json({ ok: true, message: "jubelio_settings table created" });
}
