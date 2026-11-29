"use client";

import { useEffect, useState } from "react";
import { Bell } from "./Icons";
import { Card, CardHeader } from "./ui";

type State = "loading" | "unsupported" | "ios-install" | "denied" | "off" | "on" | "busy";

const b64ToBytes = (s: string) => {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const bin = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const bytesToB64 = (buf: ArrayBuffer | null) =>
  buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "";

function isIOS() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandalone() {
  return window.matchMedia("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

async function serverKey(): Promise<string> {
  const r = await fetch("/api/push", { cache: "no-store" });
  const j = (await r.json()) as { publicKey?: string };
  if (!j.publicKey) throw new Error("түлхүүр алга");
  return j.publicKey;
}

/** Уналтын үед утас / компьютер руу мэдэгдэл (Web Push) асаах */
export function PushCard() {
  const [state, setState] = useState<State>("loading");
  const [msg, setMsg] = useState<string | null>(null);
  const [endpoint, setEndpoint] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setState(isIOS() && !isStandalone() ? "ios-install" : "unsupported");
        return;
      }
      try {
        const reg = await navigator.serviceWorker.register("/sw.js");
        const sub = await reg.pushManager.getSubscription();
        if (Notification.permission === "denied") return setState("denied");
        if (!sub) return setState("off");
        // Серверийн түлхүүр өөрчлөгдсөн бол (жишээ нь шинэ deploy) дахин бүртгүүлнэ
        const key = await serverKey();
        if (bytesToB64(sub.options.applicationServerKey) !== key) {
          await sub.unsubscribe();
          return setState("off");
        }
        await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
        setEndpoint(sub.endpoint);
        setState("on");
      } catch {
        setState("off");
      }
    })();
  }, []);

  async function enable() {
    setMsg(null);
    setState("busy");
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") return setState(perm === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.ready;
      const key = await serverKey();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
      const r = await fetch("/api/push", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ subscription: sub.toJSON() }) });
      if (!r.ok) throw new Error("сервер бүртгэсэнгүй");
      setEndpoint(sub.endpoint);
      setState("on");
      setMsg("Асаалаа. «Туршиж үзэх» дарж шалгана уу.");
    } catch (e) {
      setState("off");
      setMsg(`Асаасангүй: ${(e as Error).message}`);
    }
  }

  async function disable() {
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
    } catch {}
    setEndpoint(null);
    setMsg(null);
    setState("off");
  }

  async function test() {
    setMsg("Илгээж байна…");
    const r = await fetch("/api/push/test", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    setMsg(j.ok ? "Илгээлээ — хэдэн секундэд мэдэгдэл ирнэ." : `Алдаа: ${j.error ?? r.status}`);
  }

  const btn = "rounded-xl px-3.5 py-2 text-[13px] font-semibold transition disabled:opacity-50";
  return (
    <Card>
      <CardHeader icon={<Bell size={18} />} title="Уналтын мэдэгдэл" color="#141414" meta={state === "on" ? "асаалттай" : undefined} />
      {state === "loading" && <p className="text-[13px] text-muted">Шалгаж байна…</p>}
      {state === "unsupported" && <p className="text-[13px] text-muted">Энэ хөтөч мэдэгдэл дэмжихгүй байна. Chrome, Edge эсвэл Safari ашиглана уу.</p>}
      {state === "ios-install" && (
        <div className="space-y-2 text-[13px] text-muted">
          <p>
            iPhone дээр мэдэгдэл авахын тулд сайтыг <b className="text-ink">Нүүр дэлгэцэд</b> нэмнэ:
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>Safari-ийн доод талын <b className="text-ink">Хуваалцах ⬆</b> товч</li>
            <li>
              <b className="text-ink">Add to Home Screen</b> (Нүүр дэлгэцэд нэмэх)
            </li>
            <li>Нүүр дэлгэц дээрх «Асаргаа» аппаас нэвтэрч, энд «Мэдэгдэл асаах» дарна</li>
          </ol>
        </div>
      )}
      {state === "denied" && (
        <p className="text-[13px] text-muted">
          Мэдэгдлийг хориглосон байна. Хөтчийн тохиргоо (🔒 → Notifications / Мэдэгдэл) хэсгээс энэ сайтад зөвшөөрөөд хуудсыг дахин ачаална уу.
        </p>
      )}
      {(state === "off" || state === "busy") && !msg?.startsWith("Асаалаа") && (
        <div className="space-y-3">
          <p className="text-[13px] text-muted">Уналт илэрмэгц энэ утас / компьютер руу сайт хаалттай байсан ч мэдэгдэл ирнэ.</p>
          <button onClick={enable} disabled={state === "busy"} className={`${btn} bg-[#2a61fd] text-white hover:opacity-90`}>
            {state === "busy" ? "Түр хүлээнэ үү…" : "Мэдэгдэл асаах"}
          </button>
        </div>
      )}
      {state === "on" && (
        <div className="space-y-3">
          <p className="text-[13px] text-muted">Энэ төхөөрөмж уналтын мэдэгдэл авна.</p>
          <div className="flex gap-2">
            <button onClick={test} className={`${btn} bg-[#2a61fd] text-white hover:opacity-90`}>
              Туршиж үзэх
            </button>
            <button onClick={disable} className={`${btn} bg-fill text-muted hover:text-ink`}>
              Унтраах
            </button>
          </div>
        </div>
      )}
      {msg && <p className="mt-3 text-[13px] text-muted">{msg}</p>}
    </Card>
  );
}
