import { NextResponse } from "next/server";
import { loginUser } from "@/lib/server/users";
import { cookieOptions, createSessionToken, SESSION_COOKIE } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** POST /api/auth/login { email, password } */
export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  const r = await loginUser(body, ip);
  if (!r.ok) return NextResponse.json({ ok: false, error: r.error }, { status: r.status });
  const { token, maxAge } = createSessionToken({ sub: r.user.id, email: r.user.email, name: r.user.name, role: r.user.role });
  const res = NextResponse.json({ ok: true, user: r.user });
  res.cookies.set(SESSION_COOKIE, token, cookieOptions(req, maxAge));
  return res;
}
