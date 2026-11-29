import { NextResponse } from "next/server";
import { currentSession } from "@/lib/server/guard";
import { findSub, removeSub, sendPush } from "@/lib/server/push";

export const dynamic = "force-dynamic";

/** POST { endpoint } → зөвхөн энэ төхөөрөмж рүү туршилтын мэдэгдэл илгээнэ */
export async function POST(req: Request) {
  const s = await currentSession();
  if (!s) return NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
  const body = (await req.json().catch(() => null)) as { endpoint?: string } | null;
  const sub = typeof body?.endpoint === "string" ? await findSub(body.endpoint) : null;
  if (!sub) return NextResponse.json({ ok: false, error: "энэ төхөөрөмж бүртгэлгүй — мэдэгдлийг дахин асаана уу" }, { status: 404 });
  const code = await sendPush(sub, {
    title: "✅ Мэдэгдэл ажиллаж байна",
    body: "Уналт илэрвэл энэ төхөөрөмж рүү яг ингэж мэдэгдэл ирнэ.",
    tag: "test",
    url: "/",
  });
  if (code === 404 || code === 410) await removeSub(sub.endpoint);
  const ok = code >= 200 && code < 300;
  return NextResponse.json({ ok, code, error: ok ? undefined : `push үйлчилгээ ${code || "хариу өгсөнгүй"}` }, { status: ok ? 200 : 502 });
}
