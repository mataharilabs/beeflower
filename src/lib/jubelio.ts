import { prisma } from "@/lib/prisma";

// Token Jubelio berlaku 12 jam — refresh 30 menit sebelum kedaluwarsa
const TOKEN_LIFETIME_MS = 11.5 * 60 * 60 * 1000;

export interface JubelioLocation {
  location_id: number | string;
  location_name: string;
}

export interface JubelioLocationStock {
  item_id: number | string;
  location_id: number | string;
  location_code?: string;
  on_hand: number;
  on_order: number;
  reserved: number;
  available: number;
}

export interface JubelioStockItem {
  item_id: number | string;
  item_code: string;
  item_name: string;
  location_stocks: JubelioLocationStock[];
  total_stocks?: { on_hand: number; available: number };
}

export async function getJubelioSettings() {
  return prisma.jubelioSettings.upsert({
    where: { id: "singleton" },
    update: {},
    create: { id: "singleton", updatedAt: new Date() },
  });
}

export async function jubelioLogin(baseUrl: string, email: string, password: string) {
  const res = await fetch(`${baseUrl.replace(/\/$/, "")}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.token) {
    throw new Error(data.message ?? "Login Jubelio gagal: email/password salah");
  }
  return { token: data.token as string, userName: (data.userName as string) ?? email };
}

/** Ambil token valid: pakai cache DB, login ulang jika kedaluwarsa */
export async function getJubelioToken(): Promise<{ token: string; baseUrl: string }> {
  const settings = await getJubelioSettings();
  if (!settings.email || !settings.password) {
    throw new Error("Jubelio belum dikonfigurasi. Isi email & password di Jubelio Setting.");
  }
  const baseUrl = settings.baseUrl.replace(/\/$/, "");

  if (
    settings.token &&
    settings.tokenExpiresAt &&
    settings.tokenExpiresAt.getTime() > Date.now() + 5 * 60 * 1000
  ) {
    return { token: settings.token, baseUrl };
  }

  const { token } = await jubelioLogin(baseUrl, settings.email, settings.password);
  await prisma.jubelioSettings.update({
    where: { id: "singleton" },
    data: { token, tokenExpiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS) },
  });
  return { token, baseUrl };
}

async function jubelioFetch(path: string, init?: RequestInit): Promise<Response> {
  const { token, baseUrl } = await getJubelioToken();
  const doFetch = (tkn: string) =>
    fetch(`${baseUrl}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        Authorization: tkn,
        ...(init?.headers ?? {}),
      },
    });

  let res = await doFetch(token);
  if (res.status === 401) {
    // Token kedaluwarsa lebih awal — login ulang sekali
    const settings = await getJubelioSettings();
    const { token: fresh } = await jubelioLogin(
      settings.baseUrl,
      settings.email!,
      settings.password!
    );
    await prisma.jubelioSettings.update({
      where: { id: "singleton" },
      data: { token: fresh, tokenExpiresAt: new Date(Date.now() + TOKEN_LIFETIME_MS) },
    });
    res = await doFetch(fresh);
  }
  return res;
}

export async function getJubelioLocations(): Promise<JubelioLocation[]> {
  const res = await jubelioFetch(`/locations/?page=1&pageSize=100`);
  if (!res.ok) throw new Error(`Gagal mengambil lokasi Jubelio (HTTP ${res.status})`);
  const data = await res.json();
  const rows = Array.isArray(data) ? data : (data.data ?? []);
  return rows.map((l: Record<string, unknown>) => ({
    location_id: l.location_id as number | string,
    location_name: (l.location_name as string) ?? String(l.location_id),
  }));
}

/** Cari item Jubelio berdasarkan SKU → item_id yang cocok persis dengan item_code */
export async function findJubelioItemBySku(
  sku: string
): Promise<{ itemId: number; itemCode: string; itemName: string } | null> {
  const res = await jubelioFetch(`/inventory/items/by-sku/${encodeURIComponent(sku)}`);
  if (res.status === 404 || res.status === 500) return null;
  if (!res.ok) throw new Error(`Gagal mencari SKU di Jubelio (HTTP ${res.status})`);
  const group = await res.json().catch(() => null);
  if (!group) return null;

  const skus: Record<string, unknown>[] = group.product_skus ?? [];
  const match = skus.find(
    (s) => String(s.item_code).toLowerCase() === sku.toLowerCase()
  );
  if (!match) return null;
  return {
    itemId: Number(match.item_id),
    itemCode: String(match.item_code),
    itemName: (group.item_group_name as string) ?? String(match.item_code),
  };
}

/** Ambil stok per lokasi untuk daftar item_id (max 200 per panggilan) */
export async function getJubelioStocks(itemIds: number[]): Promise<JubelioStockItem[]> {
  const results: JubelioStockItem[] = [];
  for (let i = 0; i < itemIds.length; i += 200) {
    const batch = itemIds.slice(i, i + 200);
    const res = await jubelioFetch(`/inventory/items/all-stocks/`, {
      method: "POST",
      body: JSON.stringify({ ids: batch }),
    });
    if (!res.ok) throw new Error(`Gagal mengambil stok Jubelio (HTTP ${res.status})`);
    const data = await res.json();
    results.push(...((data.data ?? []) as JubelioStockItem[]));
  }
  return results;
}

/** Stok available suatu item di lokasi tertentu (null = lokasi tidak ditemukan di data stok) */
export function pickLocationStock(
  item: JubelioStockItem,
  locationId: string
): JubelioLocationStock | null {
  return (
    item.location_stocks?.find((ls) => String(ls.location_id) === String(locationId)) ?? null
  );
}
