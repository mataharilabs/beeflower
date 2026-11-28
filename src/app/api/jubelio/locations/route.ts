import { NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { getJubelioLocations } from "@/lib/jubelio";

export async function GET() {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const locations = await getJubelioLocations();
    return NextResponse.json({ ok: true, locations });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Gagal mengambil lokasi" },
      { status: 400 }
    );
  }
}
