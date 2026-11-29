import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySessionToken } from "@/lib/server/session";

/**
 * Нэвтрээгүй хэрэглэгчийг хуудас бүрээс /login руу, API-гаас 401 буцаана.
 * Нээлттэй: нэвтрэх/бүртгүүлэх хуудас ба API, ESP32-ийн /api/ingest (x-device-key-ээр хамгаалагдсан).
 * Мэдээллийн API бүр дотроо ч сессийг давхар шалгадаг (lib/server/guard.ts).
 */
const PUBLIC_PAGES = ["/login", "/register"];
const PUBLIC_API = ["/api/auth/login", "/api/auth/register", "/api/auth/logout", "/api/auth/status", "/api/ingest", "/api/location", "/sw.js", "/manifest.webmanifest"];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const session = verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);

  if (PUBLIC_PAGES.includes(pathname)) {
    // Аль хэдийн нэвтэрсэн бол шууд самбар руу
    return session ? NextResponse.redirect(new URL("/", req.url)) : NextResponse.next();
  }
  if (PUBLIC_API.includes(pathname)) return NextResponse.next();
  const deviceKey = process.env.DEVICE_API_KEY;
  if (pathname === "/api/snapshot" && deviceKey && req.headers.get("x-device-key") === deviceKey) return NextResponse.next();
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "нэвтрээгүй" }, { status: 401 });
  }
  const login = new URL("/login", req.url);
  if (pathname !== "/") login.searchParams.set("next", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Статик файл, зураг, favicon-оос бусад бүх хүсэлт
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|txt)$).*)"],
};
