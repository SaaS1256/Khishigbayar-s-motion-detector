import { Redis } from "@upstash/redis";
import { emptyDurations } from "../activities";
import type { Activity, Alert, DeviceResponse, DeviceStatus, FeatureIngestPayload, GpsFix, IngestPayload, Prediction, SensorSample, Segment, Snapshot } from "../types";
import { alignClock, type DeviceClock } from "./clock";
import { buildSnapshot, getStab, ingest, ingestFeatures, lastFall, offlineAfter, setStab, startOfToday, toDeviceResponse, type Stab } from "./pipeline";
import { MemoryRepository } from "./store";
import { decodeRaw } from "./rawsig";
import { newestGps } from "./location";
import { notifyAlerts, takeAlerts } from "./push";

/**
 * Үүлэн горим (Vercel + Upstash Redis).
 *
 * Vercel-ийн функцууд хүсэлт бүрт шинээр (эсвэл өөр instance дээр) ажилладаг тул санах ойд
 * хадгалсан төлөв хуваалцагдахгүй. Иймд төхөөрөмж бүрийн "идэвхтэй төлөв"-ийг Redis-д нэг жижиг
 * JSON (blob) болгон хадгална:
 *   ingest  → GET blob → ангилал → SET blob            (2 команд)
 *   веб     → GET blob (≈0.5 сек тутам)                 (1 команд)
 * Хуучирсан хэсгүүд (segment) өдрийн жагсаалт руу (mc:segs:<id>:<өдөр>) шилжиж, нийлбэр нь carry-д үлдэнэ.
 *
 * Орчны хувьсагч: KV_REST_API_URL + KV_REST_API_TOKEN (Vercel Marketplace → Upstash)
 *                эсвэл UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN
 */
const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
export const cloudEnabled = Boolean(URL_ && TOKEN);
const redis = cloudEnabled ? new Redis({ url: URL_!, token: TOKEN! }) : null;

const KEEP_SAMPLES_MS = 3_000; // ангиллын цонх 2 сек + нөөц
const KEEP_SEGMENTS = 60; // timeline-д харуулах тоо
const TTL = 7 * 24 * 3600; // сек
const ACTIVE_KEY = "mc:active";
/** Самбар нээлттэй эсэх (25 сек амьдарна) — төхөөрөмжид түүхий дохио илгээх эсэхийг хэлнэ */
const VIEWER_KEY = "mc:viewer";
const VIEWER_TTL_S = 25;
const VIEWER_MARK_MS = 10_000;
/** Hotspot цацаж буй утасны сүүлийн байршил (OwnTracks) */
const LOC_KEY = "mc:loc";
const devKey = (id: string) => `mc:dev:${id}`;
const segKey = (id: string, day: number) => `mc:segs:${id}:${day}`;

type Packed = [number, number, number, number, number, number, number];
interface Blob {
  v: 1;
  device: DeviceStatus;
  samples: Packed[];
  pred: Prediction | null;
  segs: Segment[];
  /** Blob-оос гарсан (хуучин) хэсгүүдийн өнөөдрийн нийлбэр */
  carry: { day: number; totals: Record<Activity, number> };
  alerts: Alert[];
  alertSeq: number;
  gps: GpsFix | null;
  clock?: DeviceClock;
  lastFall?: number;
  /** Тогтворжуулалтын төлөв — өөр instance дээр ажилласан ч ангилал үсрэхгүй */
  stab?: Stab;
}

const pack = (s: SensorSample): Packed => [s.t, s.ax, s.ay, s.az, s.gx, s.gy, s.gz];
const unpack = ([t, ax, ay, az, gx, gy, gz]: Packed): SensorSample => ({ t, ax, ay, az, gx, gy, gz });

function load(blob: Blob | null): MemoryRepository {
  const repo = new MemoryRepository();
  if (blob) {
    repo.importDevice(
      blob.device,
      {
        samples: blob.samples.map(unpack),
        predictions: blob.pred ? [blob.pred] : [],
        segments: blob.segs,
        gps: blob.gps,
        alerts: blob.alerts,
      },
      blob.alertSeq,
    );
  }
  return repo;
}

function overlap(seg: Segment, a: number, b: number) {
  return Math.max(0, Math.min(seg.end, b) - Math.max(seg.start, a));
}

/** ESP32 → POST /api/ingest (үүлэн горим): түүхий хэмжилт эсвэл шинж чанарын багц */
export async function cloudIngest(body: IngestPayload | FeatureIngestPayload): Promise<DeviceResponse> {
  const id = body.deviceId;
  // Төхөөрөмжийн төлөв + "самбар нээлттэй юу" + утасны байршил — нэг MGET (нэг команд)
  const [prev, viewer, loc] = await redis!.mget<[Blob | null, unknown, GpsFix | null]>(devKey(id), VIEWER_KEY, LOC_KEY);
  const now = Date.now();
  const day = startOfToday(now);

  const repo = load(prev);
  // Уналтын анхааруулгад утасны хамгийн сүүлийн байршлыг хавсаргана
  const gpsNow = newestGps(prev?.gps, loc);
  if (gpsNow) repo.setGps(id, gpsNow);
  if (prev?.lastFall) lastFall.set(id, prev.lastFall);
  setStab(id, prev?.stab);
  let pred: Prediction | null;
  let clock: DeviceClock;
  if ("windows" in body && Array.isArray(body.windows)) {
    const aligned = alignClock(body.windows, prev?.clock, now);
    clock = aligned.clock;
    const raw = decodeRaw((body as FeatureIngestPayload).rs).map((x) => ({ ...x, t: x.t + aligned.clock.offset }));
    pred = await ingestFeatures({ ...body, windows: aligned.samples }, repo, raw);
  } else {
    const raw = body as IngestPayload;
    const aligned = alignClock(raw.samples, prev?.clock, now);
    clock = aligned.clock;
    pred = await ingest({ ...raw, samples: aligned.samples }, {}, repo);
  }

  const { device, state, alertSeq } = repo.exportDevice(id);
  const lastT = state.samples.length ? state.samples[state.samples.length - 1].t : now;

  // Хэт олон хэсэг хуримтлагдвал хуучныг өдрийн жагсаалт руу шилжүүлж, нийлбэрийг carry-д нэмнэ
  let carry = prev?.carry && prev.carry.day === day ? prev.carry : { day, totals: emptyDurations() };
  let segs = state.segments;
  const writes: Promise<unknown>[] = [];
  if (segs.length > KEEP_SEGMENTS + 20) {
    const old = segs.slice(0, segs.length - KEEP_SEGMENTS);
    segs = segs.slice(-KEEP_SEGMENTS);
    const totals = { ...carry.totals };
    for (const s of old) totals[s.activity] += overlap(s, day, day + 86_400_000);
    carry = { day, totals };
    const p = redis!.pipeline();
    p.rpush(segKey(id, day), ...old.map((s) => JSON.stringify(s)));
    p.expire(segKey(id, day), 3 * 86_400);
    writes.push(p.exec());
  }

  const blob: Blob = {
    v: 1,
    device: device!,
    samples: state.samples.filter((s) => s.t > lastT - KEEP_SAMPLES_MS).map(pack),
    pred: pred ?? prev?.pred ?? null,
    segs,
    carry,
    alerts: state.alerts.slice(0, 20),
    alertSeq,
    gps: state.gps,
    clock,
    lastFall: lastFall.get(id),
    stab: getStab(id),
  };
  writes.push(redis!.set(devKey(id), blob, { ex: TTL }));
  // Шинэ эсвэл дахин холбогдсон төхөөрөмжийг "идэвхтэй" болгоно (байнга бичихгүй — командын тоо хэмнэнэ)
  if (!prev || now - prev.device.lastSeen > offlineAfter(prev.device)) writes.push(redis!.set(ACTIVE_KEY, id, { ex: TTL }));
  await Promise.all(writes);
  await notifyAlerts(takeAlerts()); // уналт гарсан бол утас/хөтөч рүү мэдэгдэл (зөвхөн тэр үед 1 команд)
  return toDeviceResponse(pred ?? prev?.pred ?? null, Boolean(viewer));
}

async function resolveDevice(deviceId: string | null): Promise<{ id: string | null; blob: Blob | null; loc: GpsFix | null }> {
  const id = deviceId || (await redis!.get<string>(ACTIVE_KEY));
  if (!id) return { id: null, blob: null, loc: null };
  const [blob, loc] = await redis!.mget<[Blob | null, GpsFix | null]>(devKey(id), LOC_KEY);
  return { id, blob, loc };
}

/** Асран хамгаалагч «Худал дохио» гэж тэмдэглэх: анхааруулгыг шалгасан болгож, "Уналт" төлвөөс гаргана */
export async function cloudAckAlert(deviceId: string, alertId: string): Promise<boolean> {
  const blob = await redis!.get<Blob>(devKey(deviceId));
  const a = blob?.alerts.find((x) => x.id === alertId);
  if (!blob || !a) return false;
  a.acknowledged = true;
  if (blob.stab?.stable === "fall") blob.stab = { ...blob.stab, stable: null, cand: null };
  if (blob.pred?.activity === "fall") blob.pred = { ...blob.pred, activity: "lying" };
  await redis!.set(devKey(deviceId), blob, { ex: TTL });
  return true;
}

/** Утас (OwnTracks) → POST /api/location: сүүлийн байршлыг хадгална (1 команд) */
export async function cloudSetLocation(fix: GpsFix) {
  await redis!.set(LOC_KEY, fix, { ex: 30 * 86_400 });
}

/** Веб → GET /api/live?device=<id>&since=<t>: хураангуй төлөв + шинэ хэмжилтүүд */
let viewerMarkedAt = 0;

/** watch = true: хэрэглэгч самбарыг идэвхтэй харж байна → төхөөрөмж дохиог 2 сек тутам илгээнэ */
export async function cloudLive(deviceId: string | null, since: number, watch = true) {
  // instance бүрээс 10 сек-д нэг удаа л бичнэ (25 сек амьдарна) — команд хэмнэнэ
  const now = Date.now();
  if (watch && now - viewerMarkedAt > VIEWER_MARK_MS) {
    viewerMarkedAt = now;
    await redis!.set(VIEWER_KEY, 1, { ex: VIEWER_TTL_S });
  }
  const { id, blob, loc } = await resolveDevice(deviceId);
  if (!id || !blob) return { deviceId: null, snap: buildSnapshot(null, new MemoryRepository()), samples: [] as SensorSample[] };
  const repo = load(blob);
  const snap: Snapshot = buildSnapshot(id, repo);
  snap.gps = newestGps(blob.gps, loc);
  if (blob.carry.day === startOfToday()) {
    for (const k of Object.keys(snap.today) as Activity[]) snap.today[k] += blob.carry.totals[k] ?? 0;
  }
  const samples = blob.samples.map(unpack).filter((s) => s.t > since);
  return { deviceId: id, snap, samples };
}

/** Төхөөрөмж сүүлийн үр дүнг татах (compact) */
export async function cloudLatest(deviceId: string | null): Promise<DeviceResponse> {
  const { blob } = await resolveDevice(deviceId);
  return toDeviceResponse(blob?.pred ?? null);
}

/** Түүх: өдрийн жагсаалт + blob дахь сүүлийн хэсгүүд */
export async function cloudHistory(deviceId: string | null) {
  const { id, blob } = await resolveDevice(deviceId);
  if (!id || !blob) return { hours: [], segments: [] };
  const day = startOfToday();
  const now = Date.now();
  const archived = ((await redis!.lrange<Segment | string>(segKey(id, day), 0, -1)) ?? []).map((s) =>
    typeof s === "string" ? (JSON.parse(s) as Segment) : s,
  );
  const segments = [...archived, ...blob.segs].filter((s) => s.end >= day);
  const hours = Array.from({ length: 24 }, (_, h) => {
    const a = day + h * 3600_000;
    if (a > now) return { hour: h, durations: null };
    const b = Math.min(a + 3600_000, now);
    const d = emptyDurations();
    for (const s of segments) d[s.activity] += overlap(s, a, b);
    return { hour: h, durations: d };
  });
  return { deviceId: id, hours, segments, alerts: blob.alerts };
}
