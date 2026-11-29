import { NextResponse } from "next/server";
import { currentSession } from "@/lib/server/guard";
import { removeSub, saveSub, validSub, vapidPublicKey } from "@/lib/server/push";

export const dynamic = "force-dynamic";

/**
 * Web Push бүртгэл (нэвтэрсэн хэрэглэгч):
 *   GET    → { publicKey }               хөтөч subscribe хийхэд хэрэгтэй VAPID нийтийн түлхүүр
 *   POST   { subscription }              энэ хөтөч/утсыг уналтын мэдэгдэл авагчаар бүртгэнэ
 *   DELETE { endpoint }                  бүртгэлээс хасна
 */
export async function GET() {
  const s = await currentSession();
  if (!s) return NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
  return NextResponse.json({ ok: true, publicKey: vapidPublicKey() }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const s = await currentSession();
  if (!s) return NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { subscription?: unknown } | null;
  if (!validSub(body?.subscription)) return NextResponse.json({ ok: false, error: "буруу subscription" }, { status: 400 });
  await saveSub({ ...body.subscription, user: s.name, ua: req.headers.get("user-agent") ?? undefined });
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const s = await currentSession();
  if (!s) return NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  if (typeof body?.endpoint !== "string") return NextResponse.json({ ok: false, error: "endpoint шаардлагатай" }, { status: 400 });
  await removeSub(body.endpoint);
  return NextResponse.json({ ok: true });
}
