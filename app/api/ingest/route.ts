import { NextResponse } from "next/server";
import { ingest, ingestFeatures, toDeviceResponse } from "@/lib/server/pipeline";
import type { FeatureIngestPayload, IngestPayload } from "@/lib/types";
import { alignClock, type DeviceClock } from "@/lib/server/clock";
import { cloudEnabled, cloudIngest } from "@/lib/server/cloud";
import { FOREST } from "@/lib/server/forest";
import { decodeRaw, viewerActive } from "@/lib/server/rawsig";
import { notifyAlerts, takeAlerts } from "@/lib/server/push";

export const dynamic = "force-dynamic";

const MAX_WINDOWS = 120; // ~2 минутын нөөц (сүлжээ тасарсны дараа)

/**
 * ESP32 → сервер. Толгой: x-device-key: <DEVICE_API_KEY>
 *
 * 1) Түүхий хэмжилт (локал Wi-Fi):
 *    { deviceId, samples: [{t,ax,ay,az,gx,gy,gz}], gps?, battery?, rssi? }
 * 2) Шинж чанар (интернэт / утасны hotspot, firmware тооцоолно):
 *    { deviceId, fv: 1, w: 60, windows: [{ t, pk, f: "<base64 45×float32>", ev? }], rs?, gps?, battery?, rssi? }
 *    rs = { t, dt: 40, d: "<base64 N×6×int16>" } — самбарт харуулах түүхий дохио (хэн нэгэн харж байх үед л)
 *
 * Хариу: { ok, activity, label, confidence, alert, live? }  ← төхөөрөмж OLED / buzzer-т ашиглана;
 *        live: true → самбар нээлттэй, төхөөрөмж 1 сек тутам түүхий дохиотой илгээнэ
 */
export async function POST(req: Request) {
  const key = process.env.DEVICE_API_KEY;
  if (key && req.headers.get("x-device-key") !== key) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: IngestPayload | FeatureIngestPayload;
  try {
    body = (await req.json()) as IngestPayload | FeatureIngestPayload;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!body?.deviceId) {
    return NextResponse.json({ ok: false, error: "deviceId шаардлагатай" }, { status: 400 });
  }

  const g = globalThis as unknown as { __clock?: Map<string, DeviceClock> };
  const clocks = (g.__clock ??= new Map());

  if ("windows" in body && Array.isArray(body.windows)) {
    if (body.fv !== 1 || body.w !== FOREST.window) {
      // Загвараа өөр цонхоор дахин сургасан бол firmware-ийн цонхны уртыг ч солих ёстой
      return NextResponse.json(
        { ok: false, error: `шинж чанарын хувилбар таарахгүй: төхөөрөмж fv=${body.fv}, w=${body.w}; сервер fv=1, w=${FOREST.window}` },
        { status: 409 },
      );
    }
    const windows = body.windows.filter((w) => typeof w?.f === "string" && Number.isFinite(w?.t));
    if (windows.length === 0) return NextResponse.json({ ok: false, error: "windows[] хоосон" }, { status: 400 });
    if (windows.length > MAX_WINDOWS) {
      return NextResponse.json({ ok: false, error: `нэг удаад ${MAX_WINDOWS}-аас ихгүй цонх` }, { status: 413 });
    }
    const payload: FeatureIngestPayload = { ...body, windows };
    if (cloudEnabled) return NextResponse.json(await cloudIngest(payload));
    const aligned = alignClock(windows, clocks.get(body.deviceId));
    clocks.set(body.deviceId, aligned.clock);
    const raw = decodeRaw(body.rs).map((x) => ({ ...x, t: x.t + aligned.clock.offset }));
    const pred = await ingestFeatures({ ...payload, windows: aligned.samples }, undefined, raw);
    await notifyAlerts(takeAlerts()); // уналт гарсан бол утас/хөтөч рүү мэдэгдэл
    return NextResponse.json(toDeviceResponse(pred, viewerActive()));
  }

  const raw = body as IngestPayload;
  if (!Array.isArray(raw.samples) || raw.samples.length === 0) {
    return NextResponse.json({ ok: false, error: "samples[] эсвэл windows[] шаардлагатай" }, { status: 400 });
  }
  if (raw.samples.length > 500) {
    return NextResponse.json({ ok: false, error: "нэг удаад 500-аас ихгүй хэмжилт" }, { status: 413 });
  }

  if (cloudEnabled) return NextResponse.json(await cloudIngest(raw));

  const { samples, clock } = alignClock(raw.samples, clocks.get(raw.deviceId));
  clocks.set(raw.deviceId, clock);

  const pred = await ingest({ ...raw, samples });
  await notifyAlerts(takeAlerts());
  return NextResponse.json(toDeviceResponse(pred));
}
