import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { revalidatePath } from "next/cache";
import {
  getJubelioSettings,
  findJubelioItemBySku,
  getJubelioStocks,
  pickLocationStock,
} from "@/lib/jubelio";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Body opsional: { productId } → sync hanya 1 produk
  const body = await req.json().catch(() => ({}));
  const productId: string | undefined = body?.productId;

  try {
    const settings = await getJubelioSettings();
    if (!settings.locationId) {
      return NextResponse.json(
        { ok: false, error: "Lokasi gudang Jubelio belum dipilih di Jubelio Setting." },
        { status: 400 }
      );
    }

    const products = await prisma.product.findMany({
      where: { sku: { not: null }, ...(productId ? { id: productId } : {}) },
      select: { id: true, name: true, sku: true, stock: true },
    });

    if (productId && products.length === 0) {
      return NextResponse.json(
        { ok: false, error: "Produk tidak ditemukan atau tidak punya SKU." },
        { status: 404 }
      );
    }
    const withSku = products.filter((p) => p.sku?.trim());

    // 1) Cocokkan setiap SKU website dengan item Jubelio
    const matched: { productId: string; sku: string; itemId: number }[] = [];
    const notFound: string[] = [];
    for (const p of withSku) {
      const item = await findJubelioItemBySku(p.sku!.trim());
      if (item) matched.push({ productId: p.id, sku: p.sku!, itemId: item.itemId });
      else notFound.push(p.sku!);
    }

    // 2) Ambil stok semua item yang cocok (batch max 200)
    const stocks = matched.length
      ? await getJubelioStocks(matched.map((m) => m.itemId))
      : [];
    const stockByItemId = new Map(stocks.map((s) => [String(s.item_id), s]));

    // 3) Update stok produk website dari lokasi terpilih
    const updated: { sku: string; oldStock: number; newStock: number }[] = [];
    const actor = session.user.name ?? session.user.email ?? "Admin";
    for (const m of matched) {
      const stockItem = stockByItemId.get(String(m.itemId));
      if (!stockItem) continue;
      const loc = pickLocationStock(stockItem, settings.locationId);
      const newStock = Math.max(0, Math.floor(loc?.available ?? 0));
      const product = withSku.find((p) => p.id === m.productId)!;
      if (product.stock !== newStock) {
        await prisma.product.update({
          where: { id: m.productId },
          data: { stock: newStock, updatedBy: `${actor} (Sync Jubelio)` },
        });
        updated.push({ sku: m.sku, oldStock: product.stock, newStock });
      }
    }

    revalidatePath("/toko", "page");
    revalidatePath("/");

    return NextResponse.json({
      ok: true,
      totalProducts: withSku.length,
      matched: matched.length,
      updated,
      unchanged: matched.length - updated.length,
      notFound,
      locationName: settings.locationName,
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Sync stok gagal" },
      { status: 400 }
    );
  }
}
