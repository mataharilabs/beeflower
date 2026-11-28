"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw, X } from "lucide-react";

interface SyncResult {
  ok: boolean;
  error?: string;
  totalProducts?: number;
  matched?: number;
  updated?: { sku: string; oldStock: number; newStock: number }[];
  unchanged?: number;
  notFound?: string[];
  locationName?: string | null;
}

export function JubelioSyncButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SyncResult | null>(null);

  const handleSync = async () => {
    setLoading(true);
    setResult(null);
    try {
      const res = await fetch("/api/jubelio/sync-stock", { method: "POST" });
      const data: SyncResult = await res.json();
      setResult(data);
      if (data.ok) router.refresh();
    } catch {
      setResult({ ok: false, error: "Request gagal — coba lagi" });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        onClick={handleSync}
        disabled={loading}
        className="flex items-center gap-2 px-4 py-2 border border-brand-gold text-brand-gold rounded-lg text-sm font-medium hover:bg-brand-gold hover:text-white transition-colors disabled:opacity-50"
      >
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
        {loading ? "Syncing..." : "Sync Stock from Jubelio"}
      </button>

      {result && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setResult(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-gray-900">
                {result.ok ? "Sync Stok Selesai" : "Sync Stok Gagal"}
              </h3>
              <button onClick={() => setResult(null)} className="text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            {!result.ok ? (
              <p className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2.5">{result.error}</p>
            ) : (
              <div className="space-y-3 text-sm">
                {result.locationName && (
                  <p className="text-xs text-gray-400">Sumber stok: lokasi <strong>{result.locationName}</strong></p>
                )}
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="bg-gray-50 rounded-lg py-2.5">
                    <p className="text-lg font-bold text-gray-900">{result.totalProducts}</p>
                    <p className="text-[11px] text-gray-400">Produk ber-SKU</p>
                  </div>
                  <div className="bg-green-50 rounded-lg py-2.5">
                    <p className="text-lg font-bold text-green-700">{result.updated?.length ?? 0}</p>
                    <p className="text-[11px] text-gray-400">Stok diupdate</p>
                  </div>
                  <div className="bg-amber-50 rounded-lg py-2.5">
                    <p className="text-lg font-bold text-amber-600">{result.notFound?.length ?? 0}</p>
                    <p className="text-[11px] text-gray-400">SKU tak ketemu</p>
                  </div>
                </div>

                {(result.updated?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-gray-500 mb-1">Perubahan stok:</p>
                    <ul className="text-xs text-gray-600 space-y-0.5 max-h-40 overflow-y-auto">
                      {result.updated!.map((u) => (
                        <li key={u.sku} className="font-mono">
                          {u.sku}: {u.oldStock} → <strong>{u.newStock}</strong>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {(result.notFound?.length ?? 0) > 0 && (
                  <div>
                    <p className="text-xs font-semibold text-amber-600 mb-1">SKU tidak ditemukan di Jubelio:</p>
                    <p className="text-xs text-gray-500 font-mono break-words">{result.notFound!.join(", ")}</p>
                  </div>
                )}

                {result.matched !== undefined && (
                  <p className="text-xs text-gray-400">
                    {result.matched} SKU cocok · {result.unchanged} stok sudah sama (tidak diubah)
                  </p>
                )}
              </div>
            )}

            <button onClick={() => setResult(null)}
              className="mt-5 w-full py-2.5 bg-brand-gold text-white rounded-xl text-sm font-medium hover:bg-brand-brown transition-colors">
              Tutup
            </button>
          </div>
        </div>
      )}
    </>
  );
}
