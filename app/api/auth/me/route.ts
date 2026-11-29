import { NextResponse } from "next/server";
import { currentSession } from "@/lib/server/guard";

export const dynamic = "force-dynamic";

/** GET /api/auth/me → нэвтэрсэн хэрэглэгч */
export async function GET() {
  const s = await currentSession();
  if (!s) return NextResponse.json({ ok: false, user: null }, { status: 401 });
  return NextResponse.json({ ok: true, user: { id: s.sub, email: s.email, name: s.name, role: s.role } });
}
