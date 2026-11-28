import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { getJubelioSettings, jubelioLogin } from "@/lib/jubelio";

export async function POST() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const settings = await getJubelioSettings();
  if (!settings.email || !settings.password) {
    return NextResponse.json(
      { ok: false, error: "Email & password Jubelio belum diisi. Simpan dulu lalu test." },
      { status: 400 }
    );
  }

  try {
    const { token, userName } = await jubelioLogin(
      settings.baseUrl,
      settings.email,
      settings.password
    );
    await prisma.jubelioSettings.update({
      where: { id: "singleton" },
      data: { token, tokenExpiresAt: new Date(Date.now() + 11.5 * 60 * 60 * 1000) },
    });
    return NextResponse.json({ ok: true, userName });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Koneksi gagal" },
      { status: 400 }
    );
  }
}
