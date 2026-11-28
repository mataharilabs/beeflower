"use client";

import { useEffect, useState } from "react";
import { Loader2, Plug, MapPin, FlaskConical, CheckCircle2, XCircle, RefreshCw, Save } from "lucide-react";

interface JubelioSettings {
  baseUrl: string;
  email: string | null;
  hasPassword: boolean;
  locationId: string | null;
  locationName: string | null;
  storeId: string | null;
  autoCreateOrder: boolean;
  connected: boolean;
}

interface JubelioLocation {
  location_id: number | string;
  location_name: string;
}

interface TestSkuResult {
  ok: boolean;
  matched?: boolean;
  error?: string;
  websiteProduct?: { id: string; name: string; sku: string; stock: number } | null;
  jubelio?: {
    itemId: number;
    itemCode: string;
    itemName: string;
    totalAvailable: number | null;
    allLocations: { locationId: string; onHand: number; reserved: number; available: number }[];
    selectedLocation: {
      locationId: string;
      locationName: string | null;
      available: number;
      onHand: number;
      found: boolean;
    } | null;
  };
}

export function JubelioClient() {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<JubelioSettings | null>(null);

  // Koneksi
  const [baseUrl, setBaseUrl] = useState("https://api2.jubelio.com");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [savingConn, setSavingConn] = useState(false);
  const [testingConn, setTestingConn] = useState(false);
  const [connResult, setConnResult] = useState<{ ok: boolean; message: string } | null>(null);

  // Lokasi & Store
  const [locations, setLocations] = useState<JubelioLocation[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [selectedLocationId, setSelectedLocationId] = useState("");
  const [storeId, setStoreId] = useState("");
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationSaved, setLocationSaved] = useState(false);

  // Test SKU
  const [testSku, setTestSku] = useState("");
  const [testingSkuLoading, setTestingSkuLoading] = useState(false);
  const [skuResult, setSkuResult] = useState<TestSkuResult | null>(null);

  useEffect(() => {
    fetch("/api/jubelio/settings")
      .then((r) => r.json())
      .then((s: JubelioSettings) => {
        setSettings(s);
        setBaseUrl(s.baseUrl ?? "https://api2.jubelio.com");
        setEmail(s.email ?? "");
        setSelectedLocationId(s.locationId ?? "");
        setStoreId(s.storeId ?? "");
      })
      .finally(() => setLoading(false));
  }, []);

  const saveConnection = async () => {
    setSavingConn(true);
    setConnResult(null);
    try {
      const res = await fetch("/api/jubelio/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ baseUrl, email, ...(password ? { password } : {}) }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Gagal menyimpan");
      setConnResult({ ok: true, message: "Pengaturan koneksi tersimpan. Klik Test Koneksi untuk verifikasi." });
      setPassword("");
      setSettings((s) => (s ? { ...s, email, baseUrl, hasPassword: s.hasPassword || !!password, connected: data.connected } : s));
    } catch (e) {
      setConnResult({ ok: false, message: e instanceof Error ? e.message : "Gagal menyimpan" });
    } finally {
      setSavingConn(false);
    }
  };

  const testConnection = async () => {
    setTestingConn(true);
    setConnResult(null);
    try {
      const res = await fetch("/api/jubelio/test-connection", { method: "POST" });
      const data = await res.json();
      if (data.ok) {
        setConnResult({ ok: true, message: `Koneksi berhasil! Login sebagai ${data.userName}` });
      } else {
        setConnResult({ ok: false, message: data.error ?? "Koneksi gagal" });
      }
    } catch {
      setConnResult({ ok: false, message: "Koneksi gagal — periksa Base URL / jaringan" });
    } finally {
      setTestingConn(false);
    }
  };

  const loadLocations = async () => {
    setLoadingLocations(true);
    setLocationError(null);
    try {
      const res = await fetch("/api/jubelio/locations");
      const data = await res.json();
      if (!data.ok) throw new Error(data.error ?? "Gagal mengambil lokasi");
      setLocations(data.locations);
      if (data.locations.length === 0) setLocationError("Tidak ada lokasi ditemukan di akun Jubelio.");
    } catch (e) {
      setLocationError(e instanceof Error ? e.message : "Gagal mengambil lokasi");
    } finally {
      setLoadingLocations(false);
    }
  };

  const saveLocation = async () => {
    setSavingLocation(true);
    setLocationSaved(false);
    try {
      const loc = locations.find((l) => String(l.location_id) === selectedLocationId);
      await fetch("/api/jubelio/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          locationId: selectedLocationId,
          locationName: loc?.location_name ?? settings?.locationName ?? null,
          storeId,
        }),
      });
      setSettings((s) =>
        s ? { ...s, locationId: selectedLocationId, locationName: loc?.location_name ?? s.locationName, storeId } : s
      );
      setLocationSaved(true);
      setTimeout(() => setLocationSaved(false), 3000);
    } finally {
      setSavingLocation(false);
    }
  };

  const runTestSku = async () => {
    if (!testSku.trim()) return;
    setTestingSkuLoading(true);
    setSkuResult(null);
    try {
      const res = await fetch("/api/jubelio/test-sku", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sku: testSku.trim() }),
      });
      setSkuResult(await res.json());
    } catch {
      setSkuResult({ ok: false, error: "Request gagal" });
    } finally {
      setTestingSkuLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-gray-400 text-sm py-10">
        <Loader2 className="w-4 h-4 animate-spin" /> Memuat pengaturan...
      </div>
    );
  }

  const inputClass =
    "w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-brand-gold";

  return (
    <div className="space-y-5 max-w-2xl">
      {/* ── Pengaturan Koneksi ── */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-gray-900 flex items-center gap-2">
            <Plug className="w-4 h-4 text-brand-gold" /> Pengaturan Koneksi
          </h2>
          {settings?.connected && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-green-50 text-green-700">
              <CheckCircle2 className="w-3 h-3" /> Terkonfigurasi
            </span>
          )}
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Base URL API Jubelio</label>
          <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://api2.jubelio.com" className={`${inputClass} font-mono`} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Email Jubelio</label>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@jubelio-anda.com" className={inputClass} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Password Jubelio</label>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder={settings?.hasPassword ? "••••••••  (sudah tersimpan — isi untuk ganti)" : "Password akun Jubelio"} className={inputClass} />
        </div>

        {connResult && (
          <p className={`flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg ${connResult.ok ? "bg-green-50 text-green-700" : "bg-red-50 text-red-600"}`}>
            {connResult.ok ? <CheckCircle2 className="w-4 h-4 flex-shrink-0" /> : <XCircle className="w-4 h-4 flex-shrink-0" />}
            {connResult.message}
          </p>
        )}

        <div className="flex gap-3">
          <button onClick={saveConnection} disabled={savingConn}
            className="flex items-center gap-2 px-5 py-2.5 bg-brand-gold text-white rounded-lg text-sm font-medium hover:bg-brand-brown transition-colors disabled:opacity-50">
            {savingConn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Simpan
          </button>
          <button onClick={testConnection} disabled={testingConn || !settings?.connected && !settings?.hasPassword && !password}
            className="flex items-center gap-2 px-5 py-2.5 border border-gray-200 text-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 transition-colors disabled:opacity-50">
            {testingConn ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plug className="w-4 h-4" />} Test Koneksi
          </button>
        </div>
      </div>

      {/* ── Stok & Order Location ── */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 shadow-sm space-y-4">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2">
          <MapPin className="w-4 h-4 text-brand-gold" /> Stok & Order Location
        </h2>
        <p className="text-xs text-gray-400 -mt-2">
          Pilih lokasi gudang Jubelio yang jadi sumber stok website.
        </p>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="block text-sm font-medium text-gray-700">Lokasi Gudang</label>
            <button onClick={loadLocations} disabled={loadingLocations}
              className="flex items-center gap-1 text-xs text-brand-gold hover:text-brand-brown font-medium disabled:opacity-50">
              {loadingLocations ? <Loader2 className="w-3 h-3 animate-spin" /> : <RefreshCw className="w-3 h-3" />}
              Ambil Daftar Lokasi
            </button>
          </div>
          {locations.length > 0 ? (
            <select value={selectedLocationId} onChange={(e) => setSelectedLocationId(e.target.value)} className={`${inputClass} bg-white`}>
              <option value="">— Pilih Lokasi —</option>
              {locations.map((l) => (
                <option key={String(l.location_id)} value={String(l.location_id)}>
                  {l.location_name} (ID: {l.location_id})
                </option>
              ))}
            </select>
          ) : (
            <div className="text-sm text-gray-500 border border-dashed border-gray-200 rounded-lg px-3 py-2.5">
              {settings?.locationId
                ? <>Tersimpan: <strong>{settings.locationName ?? settings.locationId}</strong> (ID: {settings.locationId}) — klik &quot;Ambil Daftar Lokasi&quot; untuk mengubah</>
                : "Klik “Ambil Daftar Lokasi” untuk memuat gudang dari Jubelio"}
            </div>
          )}
          {locationError && <p className="text-xs text-red-500 mt-1">{locationError}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Store ID <span className="text-gray-400 font-normal">(opsional, jika terkait toko tertentu)</span></label>
          <input value={storeId} onChange={(e) => setStoreId(e.target.value)} placeholder="Contoh: 125" className={inputClass} />
        </div>

        <div className="flex items-center gap-3">
          <button onClick={saveLocation} disabled={savingLocation || (!selectedLocationId && !storeId)}
            className="flex items-center gap-2 px-5 py-2.5 bg-brand-gold text-white rounded-lg text-sm font-medium hover:bg-brand-brown transition-colors disabled:opacity-50">
            {savingLocation ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Simpan Lokasi
          </button>
          {locationSaved && <span className="text-sm text-green-600 font-medium">✓ Tersimpan</span>}
        </div>
      </div>

      {/* ── Auto Create Order ── */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 shadow-sm space-y-3">
        <label className="flex items-center justify-between cursor-pointer">
          <div>
            <p className="text-sm font-medium text-gray-900">Auto Create Order di Jubelio</p>
            <p className="text-xs text-gray-400 mt-0.5">
              Saat order website berubah jadi PAID, otomatis dibuatkan Sales Order di Jubelio
              (kontak customer dibuat/dicocokkan otomatis). Jika ada SKU yang tidak cocok,
              sync dianggap gagal dan admin dapat email notifikasi.
            </p>
          </div>
          <div
            onClick={async () => {
              const next = !(settings?.autoCreateOrder ?? false);
              setSettings((s) => (s ? { ...s, autoCreateOrder: next } : s));
              await fetch("/api/jubelio/settings", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ autoCreateOrder: next }),
              });
            }}
            className={`relative w-10 h-6 rounded-full transition-colors cursor-pointer flex-shrink-0 ml-4 ${settings?.autoCreateOrder ? "bg-brand-gold" : "bg-gray-200"}`}
          >
            <span className={`absolute top-1 left-1 w-4 h-4 bg-white rounded-full shadow transition-transform ${settings?.autoCreateOrder ? "translate-x-4" : ""}`} />
          </div>
        </label>
      </div>

      {/* ── Sinkron Stok Testing ── */}
      <div className="bg-white rounded-xl p-6 border border-gray-100 shadow-sm space-y-4">
        <h2 className="font-semibold text-gray-900 flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-brand-gold" /> Sinkron Stok Testing
        </h2>
        <p className="text-xs text-gray-400 -mt-2">
          Test pencocokan SKU website dengan item Jubelio dan lihat stok tersedia di lokasi terpilih.
        </p>

        <div className="flex gap-2">
          <input value={testSku} onChange={(e) => setTestSku(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") runTestSku(); }}
            placeholder="Masukkan SKU, contoh: BF-SOAP-001" className={`${inputClass} font-mono flex-1`} />
          <button onClick={runTestSku} disabled={testingSkuLoading || !testSku.trim()}
            className="flex items-center gap-2 px-5 py-2.5 bg-brand-gold text-white rounded-lg text-sm font-medium hover:bg-brand-brown transition-colors disabled:opacity-50 flex-shrink-0">
            {testingSkuLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FlaskConical className="w-4 h-4" />} Test
          </button>
        </div>

        {skuResult && (
          <div className="space-y-3">
            {!skuResult.ok && (
              <p className="flex items-center gap-1.5 text-sm px-3 py-2 rounded-lg bg-red-50 text-red-600">
                <XCircle className="w-4 h-4 flex-shrink-0" /> {skuResult.error}
              </p>
            )}

            {skuResult.ok && (
              <>
                {/* Produk website */}
                <div className="border border-gray-100 rounded-lg p-4">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Produk Website</p>
                  {skuResult.websiteProduct ? (
                    <div className="text-sm text-gray-700">
                      <p className="font-medium">{skuResult.websiteProduct.name}</p>
                      <p className="text-xs text-gray-500 font-mono mt-0.5">SKU: {skuResult.websiteProduct.sku} · Stok saat ini: <strong>{skuResult.websiteProduct.stock}</strong></p>
                    </div>
                  ) : (
                    <p className="text-sm text-amber-600">SKU ini tidak ditemukan di produk website.</p>
                  )}
                </div>

                {/* Item Jubelio */}
                <div className="border border-gray-100 rounded-lg p-4">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Item Jubelio</p>
                  {skuResult.matched && skuResult.jubelio ? (
                    <div className="text-sm text-gray-700 space-y-2">
                      <div>
                        <p className="font-medium flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 text-green-500" /> {skuResult.jubelio.itemName}
                        </p>
                        <p className="text-xs text-gray-500 font-mono mt-0.5">
                          item_code: {skuResult.jubelio.itemCode} · item_id: {skuResult.jubelio.itemId}
                          {skuResult.jubelio.totalAvailable !== null && <> · Total available semua lokasi: <strong>{skuResult.jubelio.totalAvailable}</strong></>}
                        </p>
                      </div>

                      {skuResult.jubelio.selectedLocation ? (
                        <div className={`rounded-lg px-3 py-2.5 ${skuResult.jubelio.selectedLocation.found ? "bg-green-50" : "bg-amber-50"}`}>
                          <p className="text-xs text-gray-500 mb-0.5">
                            Lokasi terpilih: <strong>{skuResult.jubelio.selectedLocation.locationName ?? skuResult.jubelio.selectedLocation.locationId}</strong>
                          </p>
                          {skuResult.jubelio.selectedLocation.found ? (
                            <p className="font-semibold text-green-700">
                              Stok tersedia (available): {skuResult.jubelio.selectedLocation.available}
                              <span className="font-normal text-gray-500 text-xs"> · on-hand: {skuResult.jubelio.selectedLocation.onHand}</span>
                            </p>
                          ) : (
                            <p className="text-amber-700 text-xs">Item tidak punya catatan stok di lokasi ini (dianggap 0).</p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-amber-600">Lokasi gudang belum dipilih — pilih dulu di bagian &quot;Stok &amp; Order Location&quot; di atas.</p>
                      )}

                      {skuResult.jubelio.allLocations.length > 0 && (
                        <details className="text-xs text-gray-500">
                          <summary className="cursor-pointer hover:text-gray-700">Lihat stok semua lokasi ({skuResult.jubelio.allLocations.length})</summary>
                          <table className="w-full mt-2 text-xs">
                            <thead><tr className="text-left text-gray-400"><th className="py-1">Location ID</th><th>On-Hand</th><th>Reserved</th><th>Available</th></tr></thead>
                            <tbody>
                              {skuResult.jubelio.allLocations.map((l) => (
                                <tr key={l.locationId} className="border-t border-gray-100">
                                  <td className="py-1 font-mono">{l.locationId}</td>
                                  <td>{l.onHand}</td><td>{l.reserved}</td><td className="font-semibold">{l.available}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </details>
                      )}
                    </div>
                  ) : (
                    <p className="flex items-center gap-1.5 text-sm text-red-600">
                      <XCircle className="w-4 h-4" /> {skuResult.error ?? "SKU tidak ditemukan di Jubelio"}
                    </p>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
