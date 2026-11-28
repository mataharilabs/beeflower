"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, UploadCloud } from "lucide-react";

export function JubelioPushButton({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const push = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/jubelio/push-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId }),
      });
      const data = await res.json();
      if (!data.ok) {
        setError(data.error ?? "Push gagal");
      }
      router.refresh();
    } catch {
      setError("Request gagal — coba lagi");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-1.5">
      <button
        onClick={push}
        disabled={loading}
        className="flex items-center gap-2 px-4 py-2 bg-brand-gold text-white rounded-lg text-xs font-medium hover:bg-brand-brown transition-colors disabled:opacity-50"
      >
        {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
        {loading ? "Mengirim..." : "Push ke Jubelio"}
      </button>
      {error && <p className="text-xs text-red-500">{error}</p>}
    </div>
  );
}
