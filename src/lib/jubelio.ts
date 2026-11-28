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

// ─── ORDER SYNC ───────────────────────────────────────────

/** Cari kontak customer di Jubelio berdasarkan telepon/nama; buat baru jika belum ada */
export async function findOrCreateJubelioContact(customer: {
  name: string;
  phone: string;
  email: string;
  address?: string;
  city?: string;
  province?: string;
  postalCode?: string;
}): Promise<{ contactId: number; contactName: string }> {
  // Cari berdasarkan nomor telepon (paling unik)
  const normalizedPhone = customer.phone.replace(/\D/g, "");
  const searchRes = await jubelioFetch(
    `/contacts/customers/?page=1&pageSize=5&q=${encodeURIComponent(normalizedPhone)}`
  );
  if (searchRes.ok) {
    const data = await searchRes.json();
    const rows: Record<string, unknown>[] = data.data ?? [];
    const found = rows.find(
      (c) => String(c.phone ?? "").replace(/\D/g, "") === normalizedPhone
    ) ?? rows[0];
    if (found?.contact_id) {
      return {
        contactId: Number(found.contact_id),
        contactName: String(found.contact_name ?? customer.name),
      };
    }
  }

  // Tidak ketemu → buat kontak baru
  const createRes = await jubelioFetch(`/contacts/`, {
    method: "POST",
    body: JSON.stringify({
      contact_id: 0,
      contact_name: customer.name.slice(0, 100),
      contact_type: 0, // Customer
      is_company: false,
      is_pkp: false,
      phone: customer.phone,
      mobile: customer.phone,
      email: customer.email,
      s_address: customer.address ?? "",
      s_city: customer.city ?? "",
      s_province: customer.province ?? "",
      s_post_code: customer.postalCode ?? "",
      s_country: "Indonesia",
    }),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created.id) {
    throw new Error(
      `Gagal membuat kontak customer di Jubelio: ${created.message ?? `HTTP ${createRes.status}`}`
    );
  }
  return { contactId: Number(created.id), contactName: customer.name };
}

export interface PushOrderResult {
  ok: boolean;
  salesorderId?: number;
  error?: string;
}

/**
 * Push order website ke Jubelio sebagai Sales Order.
 * Gagal total jika ada SKU item yang tidak cocok di Jubelio (sesuai kebijakan).
 */
export async function pushOrderToJubelio(orderId: string): Promise<PushOrderResult> {
  const { prisma: db } = await import("@/lib/prisma");

  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: { select: { sku: true } } } } },
  });
  if (!order) return { ok: false, error: "Order tidak ditemukan" };
  if (order.jubelioSalesorderId) {
    return { ok: true, salesorderId: order.jubelioSalesorderId };
  }

  const settings = await getJubelioSettings();
  if (!settings.email || !settings.password) {
    return { ok: false, error: "Jubelio belum dikonfigurasi" };
  }
  if (!settings.locationId) {
    return { ok: false, error: "Lokasi gudang Jubelio belum dipilih" };
  }
  const locationId = Number(settings.locationId);

  try {
    // 1) Cocokkan semua SKU — gagal total jika ada yang tidak ketemu
    const itemLines: {
      itemId: number;
      price: number;
      qty: number;
      amount: number;
      description: string;
    }[] = [];
    const missing: string[] = [];
    for (const it of order.items) {
      const sku = it.product?.sku?.trim();
      if (!sku) {
        missing.push(`${it.productName} (tanpa SKU)`);
        continue;
      }
      const match = await findJubelioItemBySku(sku);
      if (!match) {
        missing.push(sku);
        continue;
      }
      const price = Number(it.price);
      itemLines.push({
        itemId: match.itemId,
        price,
        qty: it.quantity,
        amount: price * it.quantity,
        description: it.productName,
      });
    }
    if (missing.length > 0) {
      throw new Error(`SKU tidak ditemukan di Jubelio: ${missing.join(", ")}`);
    }

    // 2) Cari/buat kontak customer
    const contact = await findOrCreateJubelioContact({
      name: order.customerName,
      phone: order.customerPhone,
      email: order.customerEmail,
      address: order.address,
      city: order.city,
      province: order.province,
      postalCode: order.postalCode,
    });

    // 3) Buat Sales Order
    const subTotal = Number(order.subtotal);
    const discount = Number(order.discount);
    const shippingCost = Number(order.shippingCost);
    const grandTotal = Number(order.total);

    const payload = {
      salesorder_id: 0,
      salesorder_no: "[auto]",
      contact_id: contact.contactId,
      customer_name: contact.contactName,
      transaction_date: order.createdAt.toISOString(),
      is_tax_included: true,
      note: order.notes ?? `Order website #${order.orderNumber}`,
      ref_no: order.orderNumber,
      sub_total: subTotal,
      total_disc: discount,
      total_tax: 0,
      grand_total: grandTotal,
      location_id: locationId,
      source: 1,
      add_fee: 0,
      add_disc: discount,
      service_fee: 0,
      shipping_cost: shippingCost,
      insurance_cost: 0,
      is_paid: false,
      payment_method: order.paymentMethod ?? undefined,
      store_id: settings.storeId ? Number(settings.storeId) : null,
      shipping_full_name: order.customerName,
      shipping_phone: order.customerPhone,
      shipping_address: order.address,
      shipping_area: order.subdistrict ?? "",
      shipping_subdistrict: order.district ?? "",
      shipping_city: order.city,
      shipping_province: order.province,
      shipping_post_code: order.postalCode,
      shipping_country: "Indonesia",
      items: itemLines.map((l) => ({
        salesorder_detail_id: 0,
        item_id: l.itemId,
        description: l.description,
        tax_id: -1,
        price: l.price,
        unit: "Buah",
        qty_in_base: l.qty,
        disc: 0,
        disc_amount: 0,
        tax_amount: 0,
        amount: l.amount,
        location_id: locationId,
      })),
    };

    const res = await jubelioFetch(`/sales/orders/`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.id) {
      throw new Error(`Jubelio menolak order: ${data.message ?? JSON.stringify(data).slice(0, 200)}`);
    }
    const salesorderId = Number(data.id);

    // 4) Tandai paid di Jubelio (order di-push saat status website sudah PAID)
    await jubelioFetch(`/sales/orders/set-as-paid`, {
      method: "POST",
      body: JSON.stringify({ ids: [salesorderId] }),
    }).catch(() => {});

    await db.order.update({
      where: { id: orderId },
      data: {
        jubelioSalesorderId: salesorderId,
        jubelioSyncStatus: "SYNCED",
        jubelioSyncError: null,
        jubelioSyncedAt: new Date(),
      },
    });

    return { ok: true, salesorderId };
  } catch (e) {
    const message = e instanceof Error ? e.message : "Push ke Jubelio gagal";
    await db.order.update({
      where: { id: orderId },
      data: { jubelioSyncStatus: "FAILED", jubelioSyncError: message },
    }).catch(() => {});
    return { ok: false, error: message };
  }
}

/**
 * Dipanggil setiap order website berubah jadi PAID.
 * Hanya jalan jika toggle "Auto Create Order" aktif; kegagalan tidak mengganggu
 * alur utama dan admin dinotifikasi via email.
 */
export async function autoPushOrderToJubelio(orderId: string): Promise<void> {
  try {
    const settings = await getJubelioSettings();
    if (!settings.autoCreateOrder) return;

    const result = await pushOrderToJubelio(orderId);
    if (!result.ok) {
      await notifyAdminJubelioSyncFailed(orderId, result.error ?? "Unknown error");
    }
  } catch (e) {
    console.error("[autoPushOrderToJubelio]", e);
  }
}

async function notifyAdminJubelioSyncFailed(orderId: string, error: string) {
  if (!process.env.RESEND_API_KEY) return;
  try {
    const { prisma: db } = await import("@/lib/prisma");
    const [order, site] = await Promise.all([
      db.order.findUnique({ where: { id: orderId }, select: { orderNumber: true, customerName: true } }),
      db.siteSettings.findUnique({ where: { id: "singleton" }, select: { adminNotifEmail: true } }).catch(() => null),
    ]);
    const adminEmail = site?.adminNotifEmail || process.env.ADMIN_EMAIL;
    if (!order || !adminEmail) return;

    const { Resend } = await import("resend");
    const resend = new Resend(process.env.RESEND_API_KEY);
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "https://www.beeflowerbrand.co.id";
    await resend.emails.send({
      from: process.env.EMAIL_FROM ?? "noreply@beeflowerbrand.co.id",
      to: adminEmail,
      subject: `⚠️ Order #${order.orderNumber} gagal sync ke Jubelio`,
      html: `
        <h2>Order Gagal Sync ke Jubelio</h2>
        <p>Order <strong>#${order.orderNumber}</strong> (${order.customerName}) sudah PAID tapi gagal dibuatkan Sales Order di Jubelio.</p>
        <p><strong>Error:</strong> ${error}</p>
        <p>Perbaiki masalahnya (misal: samakan SKU produk) lalu klik tombol "Push ke Jubelio" di detail order admin.</p>
        <p><a href="${appUrl}/admin/orders/${orderId}" style="display:inline-block;padding:10px 20px;background:#AF8442;color:#fff;text-decoration:none;border-radius:4px">Buka Detail Order</a></p>
      `,
    }).catch(console.error);
  } catch (e) {
    console.error("[notifyAdminJubelioSyncFailed]", e);
  }
}

/** Batalkan sales order di Jubelio */
export async function cancelJubelioOrder(salesorderId: number): Promise<boolean> {
  const res = await jubelioFetch(`/sales/orders/cancel/`, {
    method: "POST",
    body: JSON.stringify({ ids: [salesorderId] }),
  });
  return res.ok;
}

/** Ambil detail sales order Jubelio (untuk polling status) */
export async function getJubelioOrder(salesorderId: number): Promise<{
  isCanceled: boolean;
  trackingNo: string | null;
  shipper: string | null;
} | null> {
  const res = await jubelioFetch(`/sales/orders/${salesorderId}`);
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;
  const items: Record<string, unknown>[] = data.items ?? [];
  const withTracking = items.find((i) => i.tracking_no);
  return {
    isCanceled: !!data.is_canceled,
    trackingNo: withTracking ? String(withTracking.tracking_no) : null,
    shipper: withTracking?.shipper ? String(withTracking.shipper) : null,
  };
}
