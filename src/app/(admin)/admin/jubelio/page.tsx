import { JubelioClient } from "@/components/admin/JubelioClient";

export default function JubelioSettingPage() {
  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Jubelio Setting</h1>
      <p className="text-sm text-gray-500 mb-6">
        Integrasi website dengan Jubelio — koneksi API, lokasi gudang, dan sinkron stok.
      </p>
      <JubelioClient />
    </div>
  );
}
