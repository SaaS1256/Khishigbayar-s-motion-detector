import { NextResponse } from "next/server";
import { requireSession } from "@/lib/server/guard";
import { cloudEnabled, cloudLive } from "@/lib/server/cloud";
import { activeDeviceId, buildSnapshot } from "@/lib/server/pipeline";
import { ensureSimulator } from "@/lib/server/simulator";
import { getRepository } from "@/lib/server/store";
import { markViewer } from "@/lib/server/rawsig";

export const dynamic = "force-dynamic";

/**
 * GET /api/live?device=<id>&since=<t>&watch=1
 * Үүлэн (Vercel) горимд вэб асууна (идэвхтэй харж байвал 2 сек, далд/идэвхгүй бол 20 сек тутам):
 * хураангуй төлөв + since-ээс хойших хэмжилтүүд. watch=0 бол төхөөрөмжөөс дохио нэхэхгүй (команд хэмнэнэ).
 * Локал горимд ч ажилладаг (SSE-ийн нөөц хувилбар).
 */
export async function GET(req: Request) {
  const denied = await requireSession();
  if (denied) return denied;

  const url = new URL(req.url);
  const device = url.searchParams.get("device");
  const since = Number(url.searchParams.get("since") ?? 0) || 0;
  const watch = url.searchParams.get("watch") !== "0";
  if (cloudEnabled) {
    return NextResponse.json(await cloudLive(device, since, watch), { headers: { "cache-control": "no-store" } });
  }
  ensureSimulator();
  if (watch) markViewer();
  const id = device ?? activeDeviceId();
  const samples = id ? getRepository().getWindow(id, 8000).filter((s) => s.t > since) : [];
  return NextResponse.json({ deviceId: id, snap: buildSnapshot(id), samples }, { headers: { "cache-control": "no-store" } });
}
