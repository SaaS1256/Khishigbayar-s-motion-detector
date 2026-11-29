import type { RawBlock, SensorSample } from "../types";

const MAX_RAW = 200; // нэг хүсэлтэд (≈8 сек @ 25 Hz)

/**
 * ESP32-ийн самбарт зориулсан түүхий дохиог задлах (интернэт горим).
 * 12 байт / хэмжилт: ax, ay, az (mg), gx, gy, gz (0.1 °/s) — int16 little-endian.
 * Хугацаа нь төхөөрөмжийн millis хэвээр (дараа нь шинж чанарын цонхтой ижил зөрүүгээр шилжүүлнэ).
 */
export function decodeRaw(rs: RawBlock | undefined | null): SensorSample[] {
  if (!rs || typeof rs.d !== "string" || !Number.isFinite(rs.t)) return [];
  const dt = Number(rs.dt);
  if (!(dt >= 5 && dt <= 200)) return [];
  let buf: Buffer;
  try {
    buf = Buffer.from(rs.d, "base64");
  } catch {
    return [];
  }
  const n = Math.min(Math.floor(buf.length / 12), MAX_RAW);
  const out: SensorSample[] = new Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 12;
    out[i] = {
      t: rs.t - (n - 1 - i) * dt,
      ax: buf.readInt16LE(o) / 1000,
      ay: buf.readInt16LE(o + 2) / 1000,
      az: buf.readInt16LE(o + 4) / 1000,
      gx: buf.readInt16LE(o + 6) / 10,
      gy: buf.readInt16LE(o + 8) / 10,
      gz: buf.readInt16LE(o + 10) / 10,
    };
  }
  return out;
}

/** Локал горим: самбар нээлттэй эсэх (SSE холболт эсвэл /api/live асуулт сүүлийн 15 сек-д) */
const g = globalThis as unknown as { __viewerAt?: number };
export const VIEWER_TTL_MS = 15_000;

export function markViewer(now = Date.now()) {
  g.__viewerAt = now;
}

export function viewerActive(now = Date.now()) {
  return now - (g.__viewerAt ?? 0) < VIEWER_TTL_MS;
}
