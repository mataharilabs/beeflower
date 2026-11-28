import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { pushOrderToJubelio } from "@/lib/jubelio";

export const maxDuration = 60;

// Push manual order ke Jubelio dari admin (tidak terikat toggle auto create)
export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { orderId } = await req.json();
  if (!orderId) {
    return NextResponse.json({ ok: false, error: "orderId wajib diisi" }, { status: 400 });
  }

  const result = await pushOrderToJubelio(orderId);
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
