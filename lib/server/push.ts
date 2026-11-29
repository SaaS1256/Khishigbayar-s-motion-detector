import { createCipheriv, createECDH, createHash, createHmac, createPrivateKey, randomBytes, sign, type KeyObject } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Redis } from "@upstash/redis";
import type { Alert } from "../types";
import { deriveKey } from "./session";

/**
 * Web Push (утас / компьютерийн хөтчийн мэдэгдэл) — гадны сан ашиглахгүй:
 *   • VAPID (RFC 8292): ES256 JWT. Түлхүүрийг серверийн нууцаас гаргана → Vercel-д шинэ env оруулах шаардлагагүй
 *   • Шифрлэлт (RFC 8291, aes128gcm): ECDH P-256 + HKDF + AES-128-GCM
 * Бүртгэлүүд: Vercel → Redis hash "mc:push", локал → .data/push.json
 */

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  user?: string;
  ua?: string;
  t?: number;
}

// ---------------------------------------------------------------- VAPID
const P256_N = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
let vapid: { publicKey: Buffer; key: KeyObject } | null = null;

function vapidKeys() {
  if (vapid) return vapid;
  const seed = deriveKey("vapid-p256");
  for (let i = 0; ; i++) {
    const d = createHmac("sha256", seed).update(String(i)).digest();
    const v = BigInt("0x" + d.toString("hex"));
    if (v === BigInt(0) || v >= P256_N) continue; // бараг хэзээ ч тохиолдохгүй
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(d);
    const pub = ecdh.getPublicKey(); // 65 байт: 04 || x || y
    const key = createPrivateKey({
      key: { kty: "EC", crv: "P-256", d: d.toString("base64url"), x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") },
      format: "jwk",
    });
    return (vapid = { publicKey: pub, key });
  }
}

export function vapidPublicKey(): string {
  return vapidKeys().publicKey.toString("base64url");
}

function vapidAuth(endpoint: string): string {
  const { key, publicKey } = vapidKeys();
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const head = enc({ typ: "JWT", alg: "ES256" });
  const body = enc({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: process.env.VAPID_SUBJECT || "mailto:motioncare@example.com",
  });
  const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
  return `vapid t=${head}.${body}.${sig}, k=${publicKey.toString("base64url")}`;
}

// ---------------------------------------------------------------- шифрлэлт (RFC 8291)
const hmac = (key: Buffer, data: Buffer) => createHmac("sha256", key).update(data).digest();

export function encryptPayload(
  payload: Buffer,
  p256dh: string,
  auth: string,
  /** Тестэд л: тогтмол давс ба серверийн түр түлхүүр */
  fixed?: { salt: Buffer; asPrivate: Buffer },
): Buffer {
  const uaPublic = Buffer.from(p256dh, "base64url");
  const authSecret = Buffer.from(auth, "base64url");
  const ecdh = createECDH("prime256v1");
  if (fixed) ecdh.setPrivateKey(fixed.asPrivate);
  else ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey();
  const shared = ecdh.computeSecret(uaPublic);
  const salt = fixed?.salt ?? randomBytes(16);

  const prkKey = hmac(authSecret, shared);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), uaPublic, asPublic, Buffer.from([1])]);
  const ikm = hmac(prkKey, keyInfo); // 32 байт
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from("Content-Encoding: aes128gcm\0\x01")).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from("Content-Encoding: nonce\0\x01")).subarray(0, 12);

  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ct = Buffer.concat([cipher.update(Buffer.concat([payload, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, ct]);
}

/** Нэг бүртгэл рүү илгээх. Буцаах: HTTP код (201 = амжилттай, 404/410 = бүртгэл хүчингүй) */
export async function sendPush(sub: PushSub, data: object, opts: { ttl?: number; urgency?: "high" | "normal" } = {}): Promise<number> {
  const body = encryptPayload(Buffer.from(JSON.stringify(data)), sub.keys.p256dh, sub.keys.auth);
  try {
    const r = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        authorization: vapidAuth(sub.endpoint),
        "content-encoding": "aes128gcm",
        "content-type": "application/octet-stream",
        ttl: String(opts.ttl ?? 86_400),
        urgency: opts.urgency ?? "high",
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(6000),
    });
    return r.status;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- бүртгэл хадгалах
const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const redis = URL_ && TOKEN ? new Redis({ url: URL_, token: TOKEN }) : null;
const PUSH_KEY = "mc:push";
const PUSH_FILE = path.join(process.cwd(), ".data", "push.json");
const idOf = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url").slice(0, 22);

function readLocal(): Record<string, PushSub> {
  try {
    return JSON.parse(fs.readFileSync(PUSH_FILE, "utf8")) as Record<string, PushSub>;
  } catch {
    return {};
  }
}
function writeLocal(all: Record<string, PushSub>) {
  fs.mkdirSync(path.dirname(PUSH_FILE), { recursive: true });
  const tmp = PUSH_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(all));
  fs.renameSync(tmp, PUSH_FILE);
}

export function validSub(x: unknown): x is PushSub {
  const s = x as PushSub;
  return (
    !!s &&
    typeof s.endpoint === "string" &&
    /^https:\/\//.test(s.endpoint) &&
    s.endpoint.length < 1000 &&
    typeof s.keys?.p256dh === "string" &&
    typeof s.keys?.auth === "string" &&
    Buffer.from(s.keys.p256dh, "base64url").length === 65 &&
    Buffer.from(s.keys.auth, "base64url").length === 16
  );
}

export async function saveSub(sub: PushSub) {
  const v: PushSub = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, user: sub.user, ua: sub.ua?.slice(0, 160), t: Date.now() };
  if (redis) await redis.hset(PUSH_KEY, { [idOf(sub.endpoint)]: JSON.stringify(v) });
  else writeLocal({ ...readLocal(), [idOf(sub.endpoint)]: v });
}

export async function removeSub(endpoint: string) {
  if (redis) await redis.hdel(PUSH_KEY, idOf(endpoint));
  else {
    const all = readLocal();
    delete all[idOf(endpoint)];
    writeLocal(all);
  }
}

export async function listSubs(): Promise<PushSub[]> {
  if (redis) {
    const all = (await redis.hgetall<Record<string, PushSub | string>>(PUSH_KEY)) ?? {};
    return Object.values(all).map((v) => (typeof v === "string" ? (JSON.parse(v) as PushSub) : v));
  }
  return Object.values(readLocal());
}

export async function findSub(endpoint: string): Promise<PushSub | null> {
  if (redis) {
    const v = await redis.hget<PushSub | string>(PUSH_KEY, idOf(endpoint));
    return v ? (typeof v === "string" ? (JSON.parse(v) as PushSub) : v) : null;
  }
  return readLocal()[idOf(endpoint)] ?? null;
}

// ---------------------------------------------------------------- уналтын мэдэгдэл
const clock = (t: number) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: process.env.APP_TZ || "Asia/Ulaanbaatar", hour: "2-digit", minute: "2-digit" }).format(t);

/** Шинэ анхааруулга бүрийг бүх бүртгэлтэй төхөөрөмж рүү илгээнэ (хүчингүй болсон бүртгэлийг устгана) */
export async function notifyAlerts(alerts: Alert[]): Promise<{ sent: number; failed: number }> {
  if (!alerts.length) return { sent: 0, failed: 0 };
  const subs = await listSubs();
  let sent = 0;
  let failed = 0;
  for (const a of alerts) {
    const where = a.gps ? ` · байршил ±${a.gps.accuracy ?? "?"} м` : "";
    const data = {
      title: "⚠️ Анхааруулга эмээ унасан",
       body: `${clock(a.t)} цагт${where}. дарж эмээгийн байршлыг хар.`,
      tag: `fall-${a.id}`,
      url: "/",
      urgent: true,
    };
    const res = await Promise.all(subs.map((s) => sendPush(s, data, { urgency: "high", ttl: 3600 })));
    await Promise.all(
      res.map((code, i) => {
        if (code >= 200 && code < 300) sent++;
        else failed++;
        return code === 404 || code === 410 ? removeSub(subs[i].endpoint) : null;
      }),
    );
  }
  return { sent, failed };
}

// ---------------------------------------------------------------- шинэ анхааруулгыг цуглуулах
const g = globalThis as unknown as { __newAlerts?: Alert[] };
/** pipeline шинэ уналтын анхааруулга үүсгэх бүрт энд нэмнэ; route/cloud хүсэлтийн төгсгөлд авч илгээнэ */
export function queueAlert(a: Alert) {
  (g.__newAlerts ??= []).push(a);
}
export function takeAlerts(): Alert[] {
  const out = g.__newAlerts ?? [];
  g.__newAlerts = [];
  return out;
}
