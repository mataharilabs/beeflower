import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  getJubelioSettings,
  findJubelioItemBySku,
  getJubelioStocks,
  pickLocationStock,
} from "@/lib/jubelio";

export async function POST(req: NextRequest) {
  const session = await auth();
  if (session?.user?.role !== "ADMIN") {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { sku } = await req.json();
  if (!sku?.trim()) {
    return NextResponse.json({ ok: false, error: "SKU wajib diisi" }, { status: 400 });
  }
  const trimmedSku = String(sku).trim();

  try {
    const settings = await getJubelioSettings();

    // Produk website dengan SKU ini (info pembanding)
    const websiteProduct = await prisma.product.findFirst({
      where: { sku: { equals: trimmedSku, mode: "insensitive" } },
      select: { id: true, name: true, sku: true, stock: true },
    });

    const jubelioItem = await findJubelioItemBySku(trimmedSku);
    if (!jubelioItem) {
      return NextResponse.json({
        ok: true,
        matched: false,
        websiteProduct,
        error: `SKU "${trimmedSku}" tidak ditemukan di Jubelio`,
      });
    }

    const stocks = await getJubelioStocks([jubelioItem.itemId]);
    const stockItem = stocks[0] ?? null;
    const allLocations = (stockItem?.location_stocks ?? []).map((ls) => ({
      locationId: String(ls.location_id),
      onHand: ls.on_hand,
      reserved: ls.reserved,
      available: ls.available,
    }));

    const selected = settings.locationId && stockItem
      ? pickLocationStock(stockItem, settings.locationId)
      : null;

    return NextResponse.json({
      ok: true,
      matched: true,
      websiteProduct,
      jubelio: {
        itemId: jubelioItem.itemId,
        itemCode: jubelioItem.itemCode,
        itemName: jubelioItem.itemName,
        totalAvailable: stockItem?.total_stocks?.available ?? null,
        allLocations,
        selectedLocation: settings.locationId
          ? {
              locationId: settings.locationId,
              locationName: settings.locationName,
              available: selected?.available ?? 0,
              onHand: selected?.on_hand ?? 0,
              found: !!selected,
            }
          : null,
      },
    });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "Test SKU gagal" },
      { status: 400 }
    );
  }
}
