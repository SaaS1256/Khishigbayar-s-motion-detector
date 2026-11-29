import type { GpsFix } from "../types";

/**
 * Hotspot цацаж буй утасны байршил (бугуйвчид GPS байхгүй).
 * Утсан дээр үнэгүй OwnTracks апп (iOS / Android) → HTTP горим → POST /api/location.
 * OwnTracks: { "_type": "location", "lat": 47.91, "lon": 106.91, "acc": 12, "tst": 1764400000, "batt": 80 }
 * Энгийн хэлбэр ч болно: { "lat": 47.91, "lng": 106.91, "accuracy": 12 }
 */
export function parseLocation(body: unknown, now = Date.now()): GpsFix | "ignore" | null {
  if (!body || typeof body !== "object") return null;
  const b = body as Record<string, unknown>;
  // OwnTracks бусад төрлийн мессеж (transition, waypoint, lwt …) илгээдэг — хүлээж аваад алгасна
  if (typeof b._type === "string" && b._type !== "location") return "ignore";
  const lat = Number(b.lat);
  const lng = Number(b.lon ?? b.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  const accRaw = Number(b.acc ?? b.accuracy);
  const tst = Number(b.tst);
  // Утасны цаг (секунд); хэт хуучин эсвэл ирээдүйн бол серверийн цагийг авна
  const t = Number.isFinite(tst) && tst > 1e9 && Math.abs(tst * 1000 - now) < 7 * 86_400_000 ? Math.min(tst * 1000, now) : now;
  return {
    lat: Math.round(lat * 1e6) / 1e6,
    lng: Math.round(lng * 1e6) / 1e6,
    accuracy: Number.isFinite(accRaw) && accRaw > 0 ? Math.round(accRaw) : undefined,
    t,
    source: "phone",
  };
}

/** Хоёр байршлаас шинийг нь */
export function newestGps(a: GpsFix | null | undefined, b: GpsFix | null | undefined): GpsFix | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return b.t > a.t ? b : a;
}

// Локал горим: санах ойд (сервер дахин асахад алга болно — утас дараагийн удаа дахин илгээнэ)
const g = globalThis as unknown as { __phoneLoc?: GpsFix | null };
export function setPhoneLocation(fix: GpsFix) {
  g.__phoneLoc = fix;
}
export function getPhoneLocation(): GpsFix | null {
  return g.__phoneLoc ?? null;
}
