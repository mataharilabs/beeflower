import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getJubelioSettings } from "@/lib/jubelio";

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const s = await getJubelioSettings();
  // Password tidak pernah dikirim ke client — hanya penanda terisi
  return NextResponse.json({
    baseUrl: s.baseUrl,
    email: s.email,
    hasPassword: !!s.password,
    locationId: s.locationId,
    locationName: s.locationName,
    storeId: s.storeId,
    autoCreateOrder: s.autoCreateOrder,
    connected: !!(s.email && s.password),
  });
}

export async function PUT(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json();

  const credChanged = body.email !== undefined || body.password;

  const settings = await prisma.jubelioSettings.upsert({
    where: { id: "singleton" },
    update: {
      ...(body.baseUrl !== undefined && { baseUrl: body.baseUrl || "https://api2.jubelio.com" }),
      ...(body.email !== undefined && { email: body.email || null }),
      ...(body.password ? { password: body.password } : {}),
      ...(body.locationId !== undefined && { locationId: body.locationId || null }),
      ...(body.locationName !== undefined && { locationName: body.locationName || null }),
      ...(body.storeId !== undefined && { storeId: body.storeId || null }),
      ...(body.autoCreateOrder !== undefined && { autoCreateOrder: !!body.autoCreateOrder }),
      // Kredensial berubah → token lama tidak valid
      ...(credChanged ? { token: null, tokenExpiresAt: null } : {}),
    },
    create: {
      id: "singleton",
      baseUrl: body.baseUrl || "https://api2.jubelio.com",
      email: body.email || null,
      password: body.password || null,
      locationId: body.locationId || null,
      locationName: body.locationName || null,
      storeId: body.storeId || null,
      autoCreateOrder: !!body.autoCreateOrder,
      updatedAt: new Date(),
    },
  });

  return NextResponse.json({ success: true, connected: !!(settings.email && settings.password) });
}
