/**
 * ml/features.py-ийн extract_features()-тэй ЯГ ижил 45 шинж чанар.
 *
 * NumPy нь float32 массив дээр float32 нарийвчлалаар, тодорхой дарааллаар (pairwise sum) тооцдог.
 * Энд тэр дарааллыг давтаж (Math.fround = float32 рүү бөөрөнхийлөх), 45-аас 42 шинж чанарыг
 * Python-тэй бит түвшинд ижил гаргана. Сүүлийн 3 (FFT) шинж чанар ~1e-6 харьцангуй нарийвчлалтай.
 * Шалгалт: ml/check_parity.py
 *
 * Шинж чанарын дараалал: [ax, ay, az, gx, gy, gz, |a|] багана бүрт [mean, std, min, max, p25, p75],
 * дараа нь |a| спектрийн [argmax, max, sum].
 */
const f = Math.fround;

export const N_FEATURES = 45;
/** |a|-ийн std-ийн индекс (6-р багана × 6 + 1) — хөдөлгөөнтэй эсэхийг тодорхойлоход */
export const MAG_STD_INDEX = 37;

export interface AxisSample {
  ax: number;
  ay: number;
  az: number;
  gx: number;
  gy: number;
  gz: number;
}

/** numpy FLOAT_pairwise_sum (n ≤ 128) */
function pairwise(a: Float32Array): number {
  const n = a.length;
  if (n < 8) {
    let res = 0;
    for (let i = 0; i < n; i++) res = f(res + a[i]);
    return res;
  }
  const r = [a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]];
  let i = 8;
  const end = n - (n % 8);
  for (; i < end; i += 8) for (let j = 0; j < 8; j++) r[j] = f(r[j] + a[i + j]);
  let res = f(f(f(r[0] + r[1]) + f(r[2] + r[3])) + f(f(r[4] + r[5]) + f(r[6] + r[7])));
  for (; i < n; i++) res = f(res + a[i]);
  return res;
}

/** np.add.reduce: 0-ээс эхэлж pairwise нийлбэр нэмнэ */
function sum32(a: Float32Array): number {
  return f(0 + pairwise(a));
}

function mean32(a: Float32Array): number {
  return f(sum32(a) / a.length);
}

function std32(a: Float32Array): number {
  const m = mean32(a);
  const sq = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    const d = f(a[i] - m);
    sq[i] = f(d * d);
  }
  return f(Math.sqrt(f(sum32(sq) / a.length)));
}

/** np.percentile(..., method="linear") float32 дээр (numpy _lerp-ийн томьёо) */
function percentile32(sorted: Float32Array, q: number): number {
  const n = sorted.length;
  const vi = (n - 1) * q;
  const lo = Math.floor(vi);
  const hi = Math.min(lo + 1, n - 1);
  const t = f(vi - lo);
  const a = sorted[lo];
  const b = sorted[hi];
  const d = f(b - a);
  return t >= 0.5 ? f(b - f(d * f(1 - t))) : f(a + f(d * t));
}

const twiddle = new Map<number, { cos: Float64Array; sin: Float64Array }>();
function table(n: number) {
  let tw = twiddle.get(n);
  if (!tw) {
    tw = { cos: new Float64Array(n), sin: new Float64Array(n) };
    for (let i = 0; i < n; i++) {
      tw.cos[i] = Math.cos((2 * Math.PI * i) / n);
      tw.sin[i] = Math.sin((2 * Math.PI * i) / n);
    }
    twiddle.set(n, tw);
  }
  return tw;
}

/** Төхөөрөмжөөс ирсэн base64 (45 × float32 little-endian) → Float32Array. Буруу бол null */
export function decodeFeatures(b64: string): Float32Array | null {
  if (typeof b64 !== "string") return null;
  const buf = Buffer.from(b64, "base64");
  if (buf.length !== N_FEATURES * 4) return null;
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out = new Float32Array(N_FEATURES);
  for (let i = 0; i < N_FEATURES; i++) {
    out[i] = view.getFloat32(i * 4, true);
    if (!Number.isFinite(out[i])) return null;
  }
  return out;
}

/** 45 шинж чанар. win нь сүүлийн `window` хэмжилт (ихэвчлэн 60 = 1.2 сек @ 50 Hz) */
export function extractFeatures(win: AxisSample[]): Float32Array {
  const n = win.length;
  const cols: Float32Array[] = Array.from({ length: 7 }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) {
    const s = win[i];
    // np.array(..., dtype=float32): JSON-оос ирсэн double-ийг float32 болгоно
    const ax = f(s.ax), ay = f(s.ay), az = f(s.az);
    cols[0][i] = ax;
    cols[1][i] = ay;
    cols[2][i] = az;
    cols[3][i] = f(s.gx);
    cols[4][i] = f(s.gy);
    cols[5][i] = f(s.gz);
    // np.linalg.norm(x[:, :3], axis=1): ((ax² + ay²) + az²) → sqrt, бүгд float32
    cols[6][i] = f(Math.sqrt(f(f(f(ax * ax) + f(ay * ay)) + f(az * az))));
  }

  const out = new Float32Array(N_FEATURES);
  let k = 0;
  for (const col of cols) {
    const sorted = Float32Array.from(col).sort();
    out[k++] = mean32(col);
    out[k++] = std32(col);
    out[k++] = sorted[0];
    out[k++] = sorted[n - 1];
    out[k++] = percentile32(sorted, 0.25);
    out[k++] = percentile32(sorted, 0.75);
  }

  // spec = |rfft(|a| - mean(|a|))|
  const mag = cols[6];
  const m = mean32(mag);
  const d = new Float64Array(n);
  for (let i = 0; i < n; i++) d[i] = f(mag[i] - m);
  const tw = table(n);
  const bins = Math.floor(n / 2) + 1;
  const spec = new Float32Array(bins);
  let arg = 0;
  for (let b = 0; b < bins; b++) {
    let re = 0;
    let im = 0;
    for (let i = 0, idx = 0; i < n; i++, idx = (idx + b) % n) {
      re += d[i] * tw.cos[idx];
      im -= d[i] * tw.sin[idx];
    }
    spec[b] = f(Math.hypot(re, im));
    if (spec[b] > spec[arg]) arg = b;
  }
  out[k++] = arg;
  out[k++] = spec[arg];
  out[k++] = sum32(spec);
  return out;
}
