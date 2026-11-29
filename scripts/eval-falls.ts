/**
 * Уналтын баталгаажуулалтыг бичлэгээр шалгах (ESP32-ийн featTask-ийг дуурайна):
 *   цонх 60 хэмжилт, 50 тутам нэг; ≥2 g цохилтод нэмэлт цонхнууд (offset 20/30/40); pk = сүүлийн 75 хэмжилтийн |a| max.
 * Ажиллуулах: npx esbuild scripts/eval-falls.ts --bundle --platform=node --outfile=/tmp/eval.cjs && node /tmp/eval.cjs
 */
import fs from "node:fs";
import path from "node:path";
import { extractFeatures, type AxisSample } from "../lib/server/features";
import { ingestFeatures } from "../lib/server/pipeline";
import { takeAlerts } from "../lib/server/push";
import { MemoryRepository } from "../lib/server/store";

type S = AxisSample & { t: number };
const DATA = process.env.DATA_DIR ?? path.join(process.cwd(), "ml", "data");
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const r2 = (v: number) => Math.round(v * 100) / 100;

function load(file: string): S[] {
  const rows = fs.readFileSync(path.join(DATA, file), "utf8").trim().split("\n").slice(1);
  return rows.map((l, i) => {
    const c = l.split(",").map(Number);
    return { t: i * 20, ax: c[1], ay: c[2], az: c[3], gx: c[4], gy: c[5], gz: c[6] };
  });
}
const mag = (s: S) => Math.sqrt(r3(s.ax) ** 2 + r3(s.ay) ** 2 + r3(s.az) ** 2);

/** firmware featTask-ийн дуурайлт → [{t, pk, f, ev}] */
function windowsOf(xs: S[]) {
  const out: { t: number; pk: number; feats: Float32Array; ev?: number }[] = [];
  const make = (end: number, ev: number) => {
    if (end + 1 < 60) return;
    const lo = Math.max(0, end - 74);
    let pk = 0;
    for (let i = lo; i <= end; i++) pk = Math.max(pk, mag(xs[i]));
    const win = xs.slice(end - 59, end + 1).map((s) => ({ ax: r3(s.ax), ay: r3(s.ay), az: r3(s.az), gx: r2(s.gx), gy: r2(s.gy), gz: r2(s.gz) }));
    out.push({ t: xs[end].t, pk, feats: extractFeatures(win), ev });
  };
  let cand = -1, candMag = 0, cooldown = 0;
  for (let n = 0; n < xs.length; n++) {
    const a = mag(xs[n]);
    if (cand < 0) {
      if (a >= 2 && n >= cooldown) { cand = n; candMag = a; }
    } else if (n <= cand + 30 && a > candMag) { cand = n; candMag = a; }
    if (cand >= 0 && n === cand + 45) {
      for (const off of [20, 30, 40]) if (cand >= off) make(cand - off + 59, 1);
      cooldown = cand + 60;
      cand = -1;
    }
    if (n + 1 >= 60 && (n + 1 - 60) % 50 === 0) make(n, 0);
  }
  return out.sort((a, b) => a.t - b.t);
}

let devSeq = 0;
/** Нэг сценари: хэмжилтүүдийг 1 сек тутмын багцаар сервер рүү (ingestFeatures) явуулж, анхааруулгын тоог буцаана */
async function run(xs: S[]): Promise<number> {
  const repo = new MemoryRepository();
  const id = `eval-${++devSeq}`;
  const t0 = 1_800_000_000_000;
  const ws = windowsOf(xs);
  takeAlerts();
  for (let i = 0; i < ws.length; i++) {
    const w = ws[i];
    const f = Buffer.from(w.feats.buffer, w.feats.byteOffset, w.feats.byteLength).toString("base64");
    await ingestFeatures({ deviceId: id, fv: 1, w: 60, windows: [{ t: t0 + w.t, pk: w.pk, f, ev: w.ev }] }, repo);
  }
  return takeAlerts().filter((a) => a.deviceId === id).length;
}

const cat = (...parts: S[][]) => {
  const out: S[] = [];
  for (const p of parts) for (const s of p) out.push({ ...s, t: out.length * 20 });
  return out;
};
const still = (base: S, n: number) => Array.from({ length: n }, () => ({ ...base, gx: base.gx * 0.2, gy: base.gy * 0.2, gz: base.gz * 0.2 }));

(async () => {
  const files = fs.readdirSync(DATA).filter((f) => f.endsWith(".csv")).sort();
  const falls = files.filter((f) => f.startsWith("fall"));
  const others = files.filter((f) => !f.startsWith("fall"));
  const lying = load(others.find((f) => f.startsWith("lying"))!);
  const standing = load(others.find((f) => f.startsWith("standing"))!);
  const walking = load(others.find((f) => f.startsWith("walking"))!);

  let det = 0;
  for (const f of falls) det += (await run(load(f))) > 0 ? 1 : 0;
  console.log(`Жинхэнэ уналт илэрсэн: ${det}/${falls.length}`);
  let fp = 0;
  for (const f of others) fp += await run(load(f));
  console.log(`Уналтгүй бичлэгт худал анхааруулга: ${fp} (${others.length} бичлэг)`);

  // Ширээн дээр тайван хэвтэж байхад цохилт (USB салгах, ширээ мөргөх) — байрлал өөрчлөгдөөгүй
  const desk = { t: 0, ax: 0.02, ay: -0.01, az: -1.0, gx: 0.3, gy: -0.2, gz: 0.1 };
  let deskFp = 0;
  for (const amp of [2.3, 3, 4.5]) {
    const jolt: S[] = [0.6, 1, 0.5, -0.3].map((k) => ({ ...desk, ax: desk.ax + amp * k, ay: desk.ay + amp * 0.4 * k, az: desk.az - amp * 0.3 * k, gx: 80 * k, gy: -60 * k, gz: 40 * k }));
    deskFp += await run(cat(still(desk, 500), jolt, still(desk, 750)));
  }
  console.log(`Ширээн дээрх цохилт (3 хүч) → анхааруулга: ${deskFp}`);

  // Гараас ширээн дээр хүчтэй тавих: хэвтэж байснаа өргөөд (хөдөлгөөн) буцааж ижил байрлалаар тавих
  const handle: S[] = walking.slice(200, 350).map((s) => ({ ...s }));
  const putDown: S[] = [0.5, 1, 0.6].map((k) => ({ ...desk, az: desk.az - 2.6 * k, ax: 0.3 * k, gx: 50 * k }));
  const placeFp = await run(cat(still(desk, 500), handle, putDown, still(desk, 750)));
  console.log(`Өргөөд ижил байрлалаар тавих → анхааруулга: ${placeFp}`);

  // Уналтын дараа 3 сек-д босоод алхсан
  const f0 = load(falls[0]);
  let peakAt = 0;
  f0.forEach((s, i) => { if (mag(s) > mag(f0[peakAt])) peakAt = i; });
  const getUp = await run(cat(standing.slice(0, 300), f0.slice(0, peakAt + 150), walking.slice(0, 600)));
  console.log(`Унаад 3 сек-д босож алхсан → анхааруулга: ${getUp}`);
})();
