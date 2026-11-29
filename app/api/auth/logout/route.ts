import { NextResponse } from "next/server";
import { cookieOptions, SESSION_COOKIE } from "@/lib/server/session";

export const dynamic = "force-dynamic";

/** POST /api/auth/logout */
export async function POST(req: Request) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", cookieOptions(req, 0));
  return res;
}
