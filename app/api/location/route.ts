import { NextResponse } from "next/server";
import { cloudEnabled, cloudSetLocation } from "@/lib/server/cloud";
import { parseLocation, setPhoneLocation } from "@/lib/server/location";

export const dynamic = "force-dynamic";

/**
 * Утас → сервер: hotspot цацаж буй утасны байршил (OwnTracks HTTP горим эсвэл энгийн JSON).
 * Нэвтрэлт (аль нэг): толгой x-device-key, Basic auth-ийн нууц үг, эсвэл ?key= — бүгд DEVICE_API_KEY-тэй ижил.
 * Хариу: [] (OwnTracks JSON массив хүлээдэг).
 */
function authorized(req: Request): boolean {
  const key = process.env.DEVICE_API_KEY;
  if (!key) return true;
  if (req.headers.get("x-device-key") === key) return true;
  if (new URL(req.url).searchParams.get("key") === key) return true;
  const auth = req.headers.get("authorization") ?? "";
  if (auth.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(auth.slice(6), "base64").toString("utf8");
      const pass = decoded.slice(decoded.indexOf(":") + 1);
      if (pass === key) return true;
    } catch {}
  }
  return false;
}

export async function POST(req: Request) {
  if (!authorized(req)) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401, headers: { "www-authenticate": 'Basic realm="motioncare"' } });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const fix = parseLocation(body);
  if (fix === "ignore") return NextResponse.json([]);
  if (!fix) return NextResponse.json({ ok: false, error: "lat/lon буруу" }, { status: 400 });
  if (cloudEnabled) await cloudSetLocation(fix);
  else setPhoneLocation(fix);
  return NextResponse.json([]);
}
