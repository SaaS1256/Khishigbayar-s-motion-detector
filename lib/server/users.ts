import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Redis } from "@upstash/redis";
import type { Role } from "./session";

/**
 * Хэрэглэгчийн бүртгэл.
 *   Локал:  .data/users.json
 *   Үүлэн:  Upstash Redis hash "mc:users" (имэйл → хэрэглэгч)
 * Нууц үгийг scrypt-ээр (санамсаргүй давс + 16384 давталт) хэш хийж хадгална — нууц үг өөрөө хаана ч хадгалагдахгүй.
 *
 * Бүртгүүлэх дүрэм:
 *   • Анхны хэрэглэгч кодгүйгээр бүртгүүлж, эзэн (owner) болно.
 *   • Дараагийнх нь урилгын код (INVITE_CODE орчны хувьсагч) шаардана. Код тохируулаагүй бол бүртгэл хаалттай.
 *   → Линкийг олсон танихгүй хүн бүртгүүлж, ахмад настны мэдээллийг харж чадахгүй.
 */
export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  pass: string;
  createdAt: number;
}
export type PublicUser = Omit<User, "pass">;

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
const redis = URL_ && TOKEN ? new Redis({ url: URL_, token: TOKEN }) : null;
const USERS_KEY = "mc:users";
const USERS_FILE = path.join(process.cwd(), ".data", "users.json");

// ------------------------------------------------------------------ хадгалалт
interface Store {
  count(): Promise<number>;
  get(email: string): Promise<User | null>;
  /** Имэйл давхардвал false */
  create(u: User): Promise<boolean>;
}

const cloudStore: Store = {
  async count() {
    return redis!.hlen(USERS_KEY);
  },
  async get(email) {
    const v = await redis!.hget<User | string>(USERS_KEY, email);
    if (!v) return null;
    return typeof v === "string" ? (JSON.parse(v) as User) : v;
  },
  async create(u) {
    return (await redis!.hsetnx(USERS_KEY, u.email, JSON.stringify(u))) === 1;
  },
};

function readLocal(): User[] {
  try {
    const j = JSON.parse(fs.readFileSync(USERS_FILE, "utf8")) as { users?: User[] };
    return Array.isArray(j.users) ? j.users : [];
  } catch {
    return [];
  }
}

const localStore: Store = {
  async count() {
    return readLocal().length;
  },
  async get(email) {
    return readLocal().find((u) => u.email === email) ?? null;
  },
  async create(u) {
    const users = readLocal();
    if (users.some((x) => x.email === u.email)) return false;
    users.push(u);
    fs.mkdirSync(path.dirname(USERS_FILE), { recursive: true });
    const tmp = `${USERS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, users }, null, 2));
    fs.renameSync(tmp, USERS_FILE);
    return true;
  },
};

const store = (): Store => (redis ? cloudStore : localStore);

// ------------------------------------------------------------------ нууц үг
const N = 16384, R = 8, P = 1, KEYLEN = 64;

function scrypt(pw: string, salt: Buffer, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((res, rej) => scryptCb(pw.normalize("NFKC"), salt, KEYLEN, opts, (e, k) => (e ? rej(e) : res(k))));
}

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw, salt, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await scrypt(pw, Buffer.from(salt, "base64"), { N: +n, r: +r, p: +p });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Хэрэглэгч байхгүй үед ч хугацаа ижил байлгах (имэйл бүртгэлтэй эсэхийг хариуны хурдаар таахаас сэргийлнэ)
let dummyHash: Promise<string> | null = null;

// ------------------------------------------------------------------ оролдлогын хязгаар
const MAX_FAILS = 5;
const LOCK_SEC = 10 * 60;
const memFails = new Map<string, { n: number; until: number }>();

async function failCount(key: string): Promise<number> {
  if (redis) return Number((await redis.get<number>(`mc:fail:${key}`)) ?? 0);
  const v = memFails.get(key);
  if (!v || v.until < Date.now()) return 0;
  return v.n;
}
async function addFail(key: string) {
  if (redis) {
    const p = redis.pipeline();
    p.incr(`mc:fail:${key}`);
    p.expire(`mc:fail:${key}`, LOCK_SEC);
    await p.exec();
    return;
  }
  const v = memFails.get(key);
  const n = v && v.until > Date.now() ? v.n + 1 : 1;
  memFails.set(key, { n, until: Date.now() + LOCK_SEC * 1000 });
}
async function clearFails(key: string) {
  if (redis) await redis.del(`mc:fail:${key}`);
  else memFails.delete(key);
}

// ------------------------------------------------------------------ үйлдлүүд
export const toPublic = ({ pass: _pass, ...u }: User): PublicUser => u;

export function normalizeEmail(v: unknown): string {
  return typeof v === "string" ? v.trim().toLowerCase() : "";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function registrationInfo() {
  const hasUsers = (await store().count()) > 0;
  const inviteSet = Boolean(process.env.INVITE_CODE);
  return { hasUsers, inviteRequired: hasUsers, open: !hasUsers || inviteSet };
}

type Result<T> = { ok: true; user: T } | { ok: false; status: number; error: string };

export async function registerUser(input: { name?: unknown; email?: unknown; password?: unknown; invite?: unknown }): Promise<Result<PublicUser>> {
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const email = normalizeEmail(input.email);
  const password = typeof input.password === "string" ? input.password : "";
  if (name.length < 2 || name.length > 60) return { ok: false, status: 400, error: "Нэрээ 2–60 тэмдэгтээр оруулна уу" };
  if (!EMAIL_RE.test(email) || email.length > 120) return { ok: false, status: 400, error: "Имэйл хаяг буруу байна" };
  if (password.length < 8) return { ok: false, status: 400, error: "Нууц үг дор хаяж 8 тэмдэгт байна" };
  if (password.length > 200) return { ok: false, status: 400, error: "Нууц үг хэт урт байна" };

  const s = store();
  const first = (await s.count()) === 0;
  if (!first) {
    const code = process.env.INVITE_CODE;
    if (!code) return { ok: false, status: 403, error: "Бүртгэл хаалттай. Системийн эзнээс урилгын код аваарай." };
    const given = Buffer.from(typeof input.invite === "string" ? input.invite.trim() : "");
    const want = Buffer.from(code);
    if (given.length !== want.length || !timingSafeEqual(given, want)) {
      return { ok: false, status: 403, error: "Урилгын код буруу байна" };
    }
  }
  const user: User = {
    id: randomUUID(),
    email,
    name,
    role: first ? "owner" : "member",
    pass: await hashPassword(password),
    createdAt: Date.now(),
  };
  if (!(await s.create(user))) return { ok: false, status: 409, error: "Энэ имэйлээр бүртгэл аль хэдийн үүссэн байна" };
  return { ok: true, user: toPublic(user) };
}

export async function loginUser(input: { email?: unknown; password?: unknown }, clientKey: string): Promise<Result<PublicUser>> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === "string" ? input.password : "";
  const key = `${email}|${clientKey}`;
  if ((await failCount(key)) >= MAX_FAILS) {
    return { ok: false, status: 429, error: "Олон удаа буруу оролдлоо. 10 минутын дараа дахин оролдоно уу." };
  }
  const user = email ? await store().get(email) : null;
  const ok = user
    ? await verifyPassword(password, user.pass)
    : (await verifyPassword(password, await (dummyHash ??= hashPassword("dummy-password"))), false);
  if (!user || !ok) {
    await addFail(key);
    return { ok: false, status: 401, error: "Имэйл эсвэл нууц үг буруу байна" };
  }
  await clearFails(key);
  return { ok: true, user: toPublic(user) };
}
