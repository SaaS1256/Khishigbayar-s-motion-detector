import { NextResponse } from "next/server";
import { requireSession } from "@/lib/server/guard";
import { bus, getStab, setStab } from "@/lib/server/pipeline";
import { cloudAckAlert, cloudEnabled } from "@/lib/server/cloud";
import { getRepository } from "@/lib/server/store";

export const dynamic = "force-dynamic";

/**
 * POST /api/alerts  { deviceId, id }
 * Асран хамгаалагч анхааруулгыг «Худал дохио» / шалгасан гэж тэмдэглэнэ. Веб самбар шууд шинэчлэгдэнэ.
 */
export async function POST(req: Request) {
  const denied = await requireSession();
  if (denied) return denied;

  let body: { deviceId?: string; id?: string };
  try {
    body = (await req.json()) as { deviceId?: string; id?: string };
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!body?.deviceId || !body.id) {
    return NextResponse.json({ ok: false, error: "deviceId, id шаардлагатай" }, { status: 400 });
  }
  if (cloudEnabled) {
    const ok = await cloudAckAlert(body.deviceId, body.id);
    return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
  }
  const ok = getRepository().ackAlert(body.deviceId, body.id);
  if (ok) {
    // «Худал дохио» → "Уналт" төлвөөс гаргана (OLED дээрх АНХААР! арилна)
    const st = getStab(body.deviceId);
    if (st?.stable === "fall") setStab(body.deviceId, { ...st, stable: null, cand: null });
    bus.emit("update", body.deviceId);
  }
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
