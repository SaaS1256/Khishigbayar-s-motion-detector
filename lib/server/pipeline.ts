import { EventEmitter } from "node:events";
import { ACTIVITIES } from "../activities";
import type { Activity, DeviceResponse, FeatureIngestPayload, IngestPayload, Prediction, SensorSample, Snapshot } from "../types";
import { createClassifier, ForestClassifier, type Classifier } from "./classifier";
import { decodeFeatures, MAG_STD_INDEX } from "./features";
import { getPhoneLocation, newestGps } from "./location";
import { queueAlert } from "./push";
import { getRepository, type MemoryRepository } from "./store";

// ML үйлчилгээ рүү сүүлийн 3 сек-ийг илгээнэ. service.py загварын сурсан уртаар (train2.py --window → model.window_)
// өөрөө тайрдаг тул цонхны уртыг зөвхөн train2.py-д солиход хангалттай: сургалт, inference хэзээ ч зөрөхгүй.
const WINDOW_MS = 3000;
// Интернэт (feature) горимд төхөөрөмж тайван үед 10 сек тутам илгээдэг тул 30 сек чимээгүй бол л "offline"
const OFFLINE_MS = 30_000;
/** Төхөөрөмж хэр удаан чимээгүй байвал офлайн гэх вэ — интернэт горимд тайван үед 30 сек тутам илгээдэг */
export function offlineAfter(dev: { interval?: number } | undefined) {
  return Math.max(OFFLINE_MS, (dev?.interval ?? 0) * 2.5);
}
/** Өдрийн хил: Монгол цаг (UTC+8). Vercel-ийн сервер UTC-ээр ажилладаг тул тогтмол зөрүүгээр тооцно. */
const TZ_OFFSET_MS = (Number(process.env.APP_TZ_OFFSET_MIN ?? 480) || 0) * 60_000;

/**
 * Тогтворжуулалт: шинэ ангилал доорх хугацаанд тасралтгүй гарсны дараа л дэлгэц, OLED-д солигдоно.
 * Ингэснээр суух/босох үеийн богино буруу ангилал (жишээ нь бөхийлтийг "гүйх" гэж) харагдахгүй.
 * ML "шилжилт" (transition) гэж үзсэн үед ангиллыг солихгүй.
 */
const HOLD_MS: Record<Activity, number> = { running: 1000, walking: 600, sitting: 500, standing: 500, lying: 500, fall: 0 };
const TRANSITION_P = 0.5;
/**
 * Уналтын баталгаажуулалт (худал анхааруулгаас сэргийлнэ):
 *  1) ML-ийн харсан хэсэгт 2 g-ээс их цохилт байх ёстой;
 *  2) дараагийн 5 сек-д алхах / гүйх / зогсох гарвал хүн босоод явсан гэж үзэж цуцална;
 *  3) цохилтын яг өмнө тайван байсан бол (≤10 сек) өмнөх ба дараах байрлалыг (хүндийн хүчний чиглэл) харьцуулна:
 *     25°-аас бага өөрчлөгдсөн бол хүн биш, бугуйвч байрандаа цохиулсан (ширээ мөргөх, USB салгах) гэж үзнэ.
 *     Цохилтын өмнө хөдөлж байсан (алхаж явсан) бол энэ шалгалт хамаарахгүй.
 * Баталгаажсан уналт нь хүн босох (зогсох/алхах) хүртэл "Уналт" хэвээр үлдэнэ.
 */
const FALL_MIN_G = 2.0;
const FALL_CONFIRM_MS = 5000;
const PRE_REST_MS = 10_000;
const SAME_POSE_DEG = 25;
const CALM_MAG_STD = 0.04;
const UPRIGHT: Activity[] = ["walking", "running", "standing"];

/** Цонхны дундаж хурдатгал (≈ хүндийн хүчний чиглэл) ба тайван эсэх */
export interface Pose {
  g: [number, number, number];
  calm: boolean;
}
function angleDeg(a: [number, number, number], b: [number, number, number]) {
  const na = Math.hypot(...a);
  const nb = Math.hypot(...b);
  if (!na || !nb) return 180;
  const c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (na * nb);
  return (Math.acos(Math.min(1, Math.max(-1, c))) * 180) / Math.PI;
}

export interface Stab {
  stable: Activity | null;
  cand: Activity | null;
  since: number;
  fallAt: number | null;
  fallConf: number;
  /** Сүүлийн тайван цонхны байрлал */
  rest?: { t: number; g: [number, number, number] } | null;
  /** Цохилтын яг өмнөх тайван байрлал (≤10 сек) */
  pre?: { t: number; g: [number, number, number] } | null;
}

const g = globalThis as unknown as {
  __bus?: EventEmitter;
  __clf?: Classifier;
  __lastFall?: Map<string, number>;
  __stab2?: Map<string, Stab>;
  __forest?: ForestClassifier;
};
export const bus = (g.__bus ??= new EventEmitter().setMaxListeners(100));
const classifier = (g.__clf ??= createClassifier());
export const lastFall = (g.__lastFall ??= new Map<string, number>());
const stabState = (g.__stab2 ??= new Map<string, Stab>());
const forest = (g.__forest ??= new ForestClassifier());

/** Үүлэн горим: Vercel-ийн instance бүр санах ой хуваалцахгүй тул тогтворжуулалтын төлөвийг Redis-д хадгална */
export function getStab(deviceId: string): Stab | undefined {
  return stabState.get(deviceId);
}
export function setStab(deviceId: string, st: Stab | undefined) {
  if (st) stabState.set(deviceId, { ...st });
  else stabState.delete(deviceId);
}

function stabilize(p: Prediction, peakG: number, pose?: Pose): { pred: Prediction; fallConfirmed: boolean } {
  const st: Stab = stabState.get(p.deviceId) ?? { stable: null, cand: null, since: 0, fallAt: null, fallConf: 0 };
  const raw = p.activity;
  let fallConfirmed = false;

  if (raw === "fall" && peakG >= FALL_MIN_G && st.fallAt === null && st.stable !== "fall") {
    st.fallAt = p.t;
    st.fallConf = p.confidence;
    st.pre = st.rest && p.t - st.rest.t <= PRE_REST_MS ? st.rest : null;
  }
  if (pose?.calm) st.rest = { t: p.t, g: pose.g };
  if (st.fallAt !== null) {
    if (UPRIGHT.includes(raw)) {
      st.fallAt = null; // босоод явсан
      st.pre = null;
    } else if (p.t - st.fallAt >= FALL_CONFIRM_MS) {
      // Өмнө нь тайван байсан бөгөөд байрлал нь бараг өөрчлөгдөөгүй → бугуйвч байрандаа цохиулсан, хүн унаагүй
      const samePose = !!st.pre && !!pose?.calm && angleDeg(st.pre.g, pose.g) < SAME_POSE_DEG;
      st.fallAt = null;
      st.pre = null;
      st.cand = null;
      if (samePose) {
        if (st.stable === null) st.stable = raw === "fall" ? "lying" : raw;
      } else {
        st.stable = "fall";
        fallConfirmed = true;
      }
    }
  } else if (raw !== "fall" && (p.transition ?? 0) < TRANSITION_P) {
    if (st.stable === null) {
      st.stable = raw;
    } else if (raw === st.stable || (st.stable === "fall" && !UPRIGHT.includes(raw))) {
      st.cand = null; // уналтын дараа хэвтэх/суух → "Уналт" хэвээр
    } else {
      if (raw !== st.cand) {
        st.cand = raw;
        st.since = p.t;
      }
      if (p.t - st.since >= HOLD_MS[raw]) {
        st.stable = raw;
        st.cand = null;
      }
    }
  }
  stabState.set(p.deviceId, st);
  const activity: Activity = st.stable ?? (raw === "fall" ? "lying" : raw);
  const confidence = activity === "fall" ? st.fallConf : activity === raw ? p.confidence : (p.scores[activity] ?? p.confidence);
  return { pred: { ...p, activity, confidence }, fallConfirmed };
}

export async function ingest(
  p: IngestPayload,
  opts: { simulated?: boolean } = {},
  repo: MemoryRepository = getRepository(),
): Promise<Prediction | null> {
  const now = Date.now();
  repo.upsertDevice({
    deviceId: p.deviceId,
    online: true,
    lastSeen: now,
    battery: p.battery,
    rssi: p.rssi,
    ip: p.ip,
    simulated: opts.simulated ?? false,
    name: opts.simulated ? "Demo төхөөрөмж" : p.deviceId,
  });
  repo.addSamples(p.deviceId, p.samples);
  bus.emit("samples", p.deviceId, p.samples);
  if (p.gps) repo.setGps(p.deviceId, { ...p.gps, t: p.gps.t ?? now });

  const win = repo.getWindow(p.deviceId, WINDOW_MS);
  const raw = await classifier.predict(p.deviceId, win);
  if (!raw) return null;
  // Уналтын цохилтыг ML-ийн харсан хэсэгт (сүүлийн ~1.5 сек) хайна
  const peakG = win.slice(-75).reduce((m, s) => Math.max(m, Math.hypot(s.ax, s.ay, s.az)), 0);
  const pred = applyPrediction(raw, peakG, repo, now, poseOf(win.slice(-60)));
  bus.emit("update", p.deviceId);
  return pred;
}

function poseOf(win: SensorSample[]): Pose | undefined {
  if (win.length < 20) return undefined;
  let x = 0, y = 0, z = 0, m = 0, m2 = 0;
  for (const s of win) {
    x += s.ax; y += s.ay; z += s.az;
    const a = Math.hypot(s.ax, s.ay, s.az);
    m += a; m2 += a * a;
  }
  const n = win.length;
  const std = Math.sqrt(Math.max(0, m2 / n - (m / n) ** 2));
  return { g: [x / n, y / n, z / n], calm: std < CALM_MAG_STD };
}

/** Ангиллын дараах нийтлэг алхам: тогтворжуулах → хадгалах → уналтын анхааруулга */
function applyPrediction(raw: Prediction, peakG: number, repo: MemoryRepository, now: number, pose?: Pose): Prediction {
  const { pred, fallConfirmed } = stabilize(raw, peakG, pose);
  repo.addPrediction(pred);

  if (fallConfirmed && now - (lastFall.get(raw.deviceId) ?? 0) > 30_000) {
    lastFall.set(raw.deviceId, now);
    const alert = repo.addAlert({
      deviceId: raw.deviceId,
      t: now,
      kind: "fall",
      message: "Уналт илэрлээ",
      gps: newestGps(repo.getGps(raw.deviceId), getPhoneLocation()) ?? undefined,
    });
    // Хүсэлтийн төгсгөлд Web Push-ээр илгээнэ (demo/simulator-ийн уналтыг илгээхгүй)
    if (!repo.getDevice(raw.deviceId)?.simulated) queueAlert(alert);
  }
  return pred;
}

/**
 * Интернэт (утасны hotspot) горим: ESP32 1.2 сек цонх бүрийн 45 шинж чанарыг өөрөө тооцоолж,
 * хөдөлгөөнтэй үед 2 сек, тайван үед 10 сек тутам, цохилт мэдэрмэгц шууд багцалж илгээнэ.
 * Ангилал, тогтворжуулалт, уналтын баталгаажуулалт нь түүхий хэмжилтийн горимтой ижил.
 */
export async function ingestFeatures(
  p: FeatureIngestPayload,
  repo: MemoryRepository = getRepository(),
  /** Самбарт харуулах түүхий дохио (серверийн цагт шилжүүлсэн) — ангилалд ашиглахгүй */
  raw: SensorSample[] = [],
): Promise<Prediction | null> {
  const now = Date.now();
  repo.upsertDevice({
    deviceId: p.deviceId,
    online: true,
    lastSeen: now,
    battery: p.battery,
    rssi: p.rssi,
    ip: p.ip,
    simulated: false,
    name: p.deviceId,
    interval: Number.isFinite(p.iv) ? Math.min(Math.max(Number(p.iv), 1), 600) * 1000 : undefined,
  });
  if (p.gps) repo.setGps(p.deviceId, { ...p.gps, t: p.gps.t ?? now, source: "device" });
  if (raw.length) {
    // Дахин илгээгдсэн (сүлжээ тасарсны дараа) хэмжилтийг давхар нэмэхгүй
    const prevT = repo.getWindow(p.deviceId, 1).at(-1)?.t ?? -Infinity;
    const fresh = raw.filter((s) => s.t > prevT);
    if (fresh.length) {
      repo.addSamples(p.deviceId, fresh);
      bus.emit("samples", p.deviceId, fresh);
    }
  }

  let last: Prediction | null = null;
  let lastT = repo.latestPrediction(p.deviceId)?.t ?? -Infinity;
  for (const w of [...p.windows].sort((a, b) => a.t - b.t)) {
    const feats = decodeFeatures(w.f);
    if (!feats) continue;
    // Хугацаа ухрахгүй (сегментийн тооцоо эвдрэхгүй)
    const t = Math.max(w.t, lastT);
    lastT = t;
    // Шинж чанар 0/6/12 = ax/ay/az-ийн дундаж, 37 = |a|-ийн std (lib/server/features.ts)
    const pose: Pose = { g: [feats[0], feats[6], feats[12]], calm: feats[MAG_STD_INDEX] < CALM_MAG_STD };
    last = applyPrediction(forest.predictFeatures(p.deviceId, t, feats), Number(w.pk) || 0, repo, now, pose);
  }
  bus.emit("update", p.deviceId);
  return last;
}

export function toDeviceResponse(pred: Prediction | null, live?: boolean): DeviceResponse {
  return {
    ...(live ? { live: true } : {}),
    ok: true,
    activity: pred?.activity ?? null,
    label: pred ? ACTIVITIES[pred.activity].short : null,
    confidence: pred ? Math.round(pred.confidence * 100) / 100 : null,
    alert: pred?.activity === "fall",
  };
}

/** Веб дээр харуулах төхөөрөмж: сүүлд идэвхтэй байсан бодит төхөөрөмж, байхгүй бол demo */
export function activeDeviceId(repo: MemoryRepository = getRepository()): string | null {
  const devices = repo.listDevices();
  if (!devices.length) return null;
  const real = devices.filter((d) => !d.simulated).sort((a, b) => b.lastSeen - a.lastSeen)[0];
  if (real && Date.now() - real.lastSeen < offlineAfter(real)) return real.deviceId;
  return devices.sort((a, b) => b.lastSeen - a.lastSeen)[0].deviceId;
}

export function historyDeviceId(): string | null {
  const real = getRepository()
    .listDevices()
    .filter((d) => !d.simulated)
    .sort((a, b) => b.lastSeen - a.lastSeen)[0];
  return real?.deviceId ?? activeDeviceId();
}

export function startOfToday(now = Date.now()) {
  return Math.floor((now + TZ_OFFSET_MS) / 86_400_000) * 86_400_000 - TZ_OFFSET_MS;
}

export function buildSnapshot(deviceId = activeDeviceId(), repo: MemoryRepository = getRepository()): Snapshot {
  const now = Date.now();
  if (!deviceId) {
    return { now, device: null, current: null, currentSince: null, signal: [], today: { sitting: 0, standing: 0, walking: 0, running: 0, lying: 0, fall: 0 }, timeline: [], alerts: [], gps: null };
  }
  const dev = repo.getDevice(deviceId)!;
  const device = { ...dev, online: now - dev.lastSeen < offlineAfter(dev) };
  const since = startOfToday(now);
  const segments = repo.segments(deviceId, since);
  const last = segments[segments.length - 1];
  const raw = repo.getWindow(deviceId, 10_000);
  const step = Math.max(1, Math.floor(raw.length / 200));
  const signal = raw
    .filter((_, i) => i % step === 0)
    .map((s) => ({ t: s.t, mag: Math.hypot(s.ax, s.ay, s.az), ax: s.ax, ay: s.ay, az: s.az }));
  return {
    now,
    device,
    current: repo.latestPrediction(deviceId),
    currentSince: last ? last.start : null,
    signal,
    today: repo.durations(deviceId, since, now),
    timeline: segments.slice(-60),
    alerts: repo.alerts(deviceId, 10),
    gps: newestGps(repo.getGps(deviceId), getPhoneLocation()),
  };
}
