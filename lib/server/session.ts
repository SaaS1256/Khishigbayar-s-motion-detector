import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Нэвтрэлтийн сесс: гарын үсэгтэй (HMAC-SHA256) cookie. Сервер талд хадгалах зүйлгүй тул
 * Vercel-ийн функц бүр (instance хуваалцахгүй) болон proxy.ts шууд шалгаж чадна.
 *
 * Нууц түлхүүр (дарааллаар):
 *   1) AUTH_SECRET орчны хувьсагч (≥16 тэмдэгт)
 *   2) Үүлэн горим: Upstash-ийн нууц token-оос гаргана (тусдаа тохиргоо шаардахгүй)
 *   3) Локал: .data/auth-secret файлд нэг удаа санамсаргүй үүсгэж хадгална
 */
export const SESSION_COOKIE = "mc_session";
export const SESSION_DAYS = 30;

export type Role = "owner" | "member";
export interface Session {
  sub: string; // хэрэглэгчийн id
  email: string;
  name: string;
  role: Role;
  exp: number; // ms
}

let cachedSecret: Buffer | null = null;

function secret(): Buffer {
  if (cachedSecret) return cachedSecret;
  const env = process.env.AUTH_SECRET;
  if (env && env.length >= 16) return (cachedSecret = Buffer.from(env, "utf8"));
  const kv = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  if (kv) return (cachedSecret = createHash("sha256").update(`motioncare-auth:${kv}`).digest());

  const file = path.join(process.cwd(), ".data", "auth-secret");
  const read = () => {
    try {
      const v = fs.readFileSync(file, "utf8").trim();
      return v.length >= 32 ? Buffer.from(v, "utf8") : null;
    } catch {
      return null;
    }
  };
  const existing = read();
  if (existing) return (cachedSecret = existing);
  const fresh = randomBytes(32).toString("hex");
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, fresh, { flag: "wx" }); // өөр процесс түрүүлж үүсгэсэн бол түүнийг уншина
    return (cachedSecret = Buffer.from(fresh, "utf8"));
  } catch {
    return (cachedSecret = read() ?? Buffer.from(fresh, "utf8"));
  }
}

const b64url = (b: Buffer) => b.toString("base64url");

/** Нэг нууцаас өөр зориулалтын түлхүүр гаргах (жишээ нь Web Push-ийн VAPID) — тусдаа env шаардахгүй */
export function deriveKey(label: string): Buffer {
  return createHmac("sha256", secret()).update(`motioncare:${label}`).digest();
}

function sign(payload: string): string {
  return b64url(createHmac("sha256", secret()).update(payload).digest());
}

export function createSessionToken(s: Omit<Session, "exp">, days = SESSION_DAYS): { token: string; maxAge: number } {
  const maxAge = days * 24 * 3600;
  const body: Session = { ...s, exp: Date.now() + maxAge * 1000 };
  const payload = b64url(Buffer.from(JSON.stringify(body), "utf8"));
  return { token: `${payload}.${sign(payload)}`, maxAge };
}

export function verifySessionToken(token: string | null | undefined): Session | null {
  if (!token || token.length > 2048) return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const given = Buffer.from(token.slice(dot + 1), "base64url");
  const expected = Buffer.from(sign(payload), "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session;
    if (typeof s.exp !== "number" || s.exp < Date.now() || !s.sub) return null;
    return s;
  } catch {
    return null;
  }
}

/** https дээр (Vercel) Secure cookie, локал http дээр (утас, өөр компьютерээс IP-гээр) энгийн */
export function cookieOptions(req: Request, maxAge: number) {
  const fwd = req.headers.get("x-forwarded-proto")?.split(",")[0].trim();
  const proto = fwd || new URL(req.url).protocol.replace(":", "");
  return { httpOnly: true, sameSite: "lax" as const, secure: proto === "https", path: "/", maxAge };
}
