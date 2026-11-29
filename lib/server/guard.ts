import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE, verifySessionToken, type Session } from "./session";

/** Route handler дотор нэвтэрсэн хэрэглэгчийг шалгана (proxy.ts-ээс гадна давхар хамгаалалт) */
export async function currentSession(): Promise<Session | null> {
  const store = await cookies();
  return verifySessionToken(store.get(SESSION_COOKIE)?.value);
}

/** Нэвтрээгүй бол 401 хариу, нэвтэрсэн бол null */
export async function requireSession(): Promise<NextResponse | null> {
  return (await currentSession()) ? null : NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
}
