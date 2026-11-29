"use client";

import { useState } from "react";
import { ACTIVITIES, ACTIVITY_ORDER } from "@/lib/activities";
import { fmtAgo, fmtClock, fmtDuration, fmtElapsed } from "@/lib/format";
import type { Snapshot } from "@/lib/types";
import { ActivityRings, DayBar, SignalChart } from "./charts";
import { ActivityIcon, Battery, Bell, Brain, Chip, Clock, Pin, Rings, Signal, Wave } from "./Icons";
import { BigValue, Card, CardHeader, Skeleton } from "./ui";

export function CurrentActivityCard({ snap }: { snap: Snapshot }) {
  const p = snap.current;
  if (!p) return <Card className="min-h-[220px]"><Skeleton className="h-full min-h-[180px]" /></Card>;
  const meta = ACTIVITIES[p.activity];
  const isFall = p.activity === "fall";
  return (
    <section className="card relative overflow-hidden p-6 text-white" style={{ background: isFall ? meta.color : "#151515" }}>
      <div className="relative flex items-center gap-1.5 text-[15px] font-semibold">
        <Wave size={18} /> Одоогийн төлөв
        <span className="ml-auto text-[13px] font-normal text-white/60">{fmtClock(p.t)}</span>
      </div>
      <div key={p.activity} className="fade-up relative mt-6 flex items-center gap-5">
        <span
          className="grid h-20 w-20 shrink-0 place-items-center rounded-[22px]"
          style={{ background: isFall ? "#ffffff" : "#2a61fd", color: isFall ? meta.color : "#fff" }}
        >
          <ActivityIcon activity={p.activity} size={44} />
        </span>
        <div>
          <h2 className="text-[32px] font-bold leading-tight tracking-tight">{meta.label}</h2>
          <p className="mt-1 text-[15px] text-white/70">
            {snap.currentSince ? `${fmtElapsed(snap.now - snap.currentSince)} үргэлжилж байна` : meta.description}
          </p>
        </div>
      </div>
      <div className="relative mt-6 flex items-end justify-between">
        <div>
          <p className="text-[13px] text-white/60">Итгэлцэл</p>
          <BigValue value={Math.round(p.confidence * 100)} unit="%" />
        </div>
        <div className="w-1/2">
          <div className="h-2 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: `${p.confidence * 100}%`, background: isFall ? "#fff" : "#2a61fd" }} />
          </div>
          <p className="mt-2 text-right text-[12px] text-white/60">
            {p.model} · {p.latencyMs.toFixed(1)} ms
          </p>
        </div>
      </div>
    </section>
  );
}

export function ScoresCard({ snap }: { snap: Snapshot }) {
  const s = snap.current?.scores;
  return (
    <Card>
      <CardHeader icon={<Brain size={18} />} title="ML ангилал" color="#141414" meta="2 сек цонх" />
      <div className="space-y-3">
        {ACTIVITY_ORDER.map((k) => {
          const v = s?.[k] ?? 0;
          return (
            <div key={k} className="flex items-center gap-3">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: ACTIVITIES[k].soft, color: k === "fall" ? ACTIVITIES[k].color : "#141414" }}>
                <ActivityIcon activity={k} size={16} />
              </span>
              <span className="w-16 text-[13px]">{ACTIVITIES[k].noun}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill">
                <div className="h-full rounded-full transition-all duration-500" style={{ width: `${v * 100}%`, background: ACTIVITIES[k].color }} />
              </div>
              <span className="tabular w-10 text-right text-[13px] font-semibold">{Math.round(v * 100)}%</span>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

export function SignalCard({ snap }: { snap: Snapshot }) {
  const last = snap.signal[snap.signal.length - 1];
  return (
    <Card>
      <CardHeader icon={<Wave size={18} />} title="Мэдрэгчийн дохио" color="#141414" meta="MPU6050" />
      <div className="flex flex-wrap items-end gap-x-8 gap-y-2">
        <div>
          <p className="text-[13px] text-muted">Хурдатгалын хэмжээ</p>
          <BigValue value={last ? last.mag.toFixed(2) : "—"} unit="g" />
        </div>
        <div className="flex gap-4 pb-1 text-[12px] text-muted">
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#2a61fd]" />|a|</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#9e9e9e]" />aY</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-[#151515]" />aZ</span>
        </div>
      </div>
      <div className="mt-3">{snap.signal.length ? <SignalChart data={snap.signal} now={snap.now} /> : <Skeleton className="h-44" />}</div>
    </Card>
  );
}

export function TodayCard({ snap }: { snap: Snapshot }) {
  const t = snap.today;
  const active = t.walking + t.running;
  const standing = t.standing + active;
  const rings = [
    { label: "Идэвхтэй", value: active / 60000, goal: 30, color: "#2a61fd", unit: "мин" },
    { label: "Босоо", value: standing / 60000, goal: 120, color: "#151515", unit: "мин" },
  ];
  return (
    <Card>
      <CardHeader icon={<Rings size={18} />} title="Өнөөдрийн идэвх" color="#141414" meta="00:00-ээс" href="/history" />
      <div className="flex items-center gap-6">
        <ActivityRings rings={rings} />
        <div className="space-y-4">
          {rings.map((r) => (
            <div key={r.label}>
              <p className="text-[13px] font-semibold" style={{ color: r.color }}>{r.label}</p>
              <p className="tabular text-[22px] font-semibold leading-tight">
                {Math.round(r.value)}<span className="text-[15px] text-muted">/{r.goal} {r.unit}</span>
              </p>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-6">
        <DayBar today={t} />
      </div>
    </Card>
  );
}

export function TimelineCard({ snap }: { snap: Snapshot }) {
  const items = [...snap.timeline].reverse().filter((s) => s.end - s.start > 3000).slice(0, 7);
  return (
    <Card>
      <CardHeader icon={<Clock size={18} />} title="Хөдөлгөөний түүх" color="#141414" href="/history" meta="Бүгд" />
      <ul className="divide-y divide-sep">
        {items.map((s, i) => {
          const m = ACTIVITIES[s.activity];
          return (
            <li key={`${s.start}-${i}`} className="flex items-center gap-3 py-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-[10px]" style={{ background: m.soft, color: s.activity === "fall" ? m.color : "#141414" }}>
                <ActivityIcon activity={s.activity} size={18} />
              </span>
              <div className="min-w-0">
                <p className="text-[15px] font-medium">{m.noun}</p>
                <p className="tabular text-[12px] text-muted">{fmtClock(s.start)} – {fmtClock(s.end)}</p>
              </div>
              <span className="tabular ml-auto text-[13px] text-muted">{fmtDuration(Math.max(60000, s.end - s.start))}</span>
            </li>
          );
        })}
        {!items.length && <li className="py-6 text-center text-[13px] text-muted">Одоогоор бүртгэл алга</li>}
      </ul>
    </Card>
  );
}

/** Google Maps-д нээх холбоос (утсанд апп нь шууд нээгдэнэ) */
export const mapsUrl = (g: { lat: number; lng: number }) => `https://www.google.com/maps?q=${g.lat},${g.lng}`;

export function LocationCard({ snap }: { snap: Snapshot }) {
  const g = snap.gps;
  // Нарийвчлалаас хамаарч зургийн хүрээ (≈ 300 м – 3 км)
  const r = Math.min(Math.max((g?.accuracy ?? 50) * 4, 300), 3000);
  const dLat = r / 111_000;
  const dLng = g ? r / (111_000 * Math.cos((g.lat * Math.PI) / 180)) : 0;
  const src = g?.source === "phone" ? "утас" : g?.source === "device" ? "бугуйвч" : undefined;
  return (
    <Card className="overflow-hidden !p-0">
      <div className="p-5 pb-3">
        <CardHeader
          icon={<Pin size={18} />}
          title="Байршил"
          color="#141414"
          meta={g ? `${fmtAgo(snap.now - g.t)}${src ? ` · ${src}` : ""}` : undefined}
        />
        {g ? (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="tabular text-[15px] font-medium">
              {g.lat.toFixed(5)}, {g.lng.toFixed(5)}
              {g.accuracy ? <span className="ml-2 text-[13px] font-normal text-muted">±{g.accuracy} м</span> : null}
            </p>
            <a href={mapsUrl(g)} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-[#2a61fd] hover:opacity-80">
              Google Maps-д нээх →
            </a>
          </div>
        ) : (
          <p className="text-[13px] text-muted">Байршил алга</p>
        )}
      </div>
      {g && (
        <iframe
          key={`${g.lat},${g.lng}`}
          title="Байршлын зураг"
          className="h-60 w-full border-0"
          loading="lazy"
          src={`https://www.openstreetmap.org/export/embed.html?bbox=${g.lng - dLng},${g.lat - dLat},${g.lng + dLng},${g.lat + dLat}&layer=mapnik&marker=${g.lat},${g.lng}`}
        />
      )}
    </Card>
  );
}

export function AlertsCard({ snap }: { snap: Snapshot }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());
  const isAck = (a: Snapshot["alerts"][number]) => a.acknowledged || done.has(a.id);
  const open = snap.alerts.filter((a) => !isAck(a)).length;

  async function dismiss(deviceId: string, id: string) {
    setBusy(id);
    const r = await fetch("/api/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ deviceId, id }) }).catch(() => null);
    if (r?.ok) setDone((s) => new Set(s).add(id));
    setBusy(null);
  }

  return (
    <Card>
      <CardHeader icon={<Bell size={18} />} title="Анхааруулга" color="#141414" meta={`${open}`} />
      {snap.alerts.length ? (
        <ul className="space-y-2">
          {snap.alerts.slice(0, 4).map((a) => {
            const ack = isAck(a);
            return (
              <li key={a.id} className={`flex items-start gap-3 rounded-2xl p-3 ${ack ? "bg-fill opacity-60" : "bg-[#ff3b30]/8"}`}>
                <span className={`mt-0.5 ${ack ? "text-muted" : "text-[#ff3b30]"}`}><ActivityIcon activity="fall" size={18} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-[14px] font-semibold">{a.message}</p>
                  <p className="tabular text-[12px] text-muted">
                    {fmtClock(a.t)} · {fmtAgo(snap.now - a.t)}
                    {a.gps && (
                      <>
                        {" · "}
                        <a href={mapsUrl(a.gps)} target="_blank" rel="noreferrer" className="font-medium text-[#2a61fd] hover:opacity-80">
                          газрын зураг
                        </a>
                      </>
                    )}
                    {ack && " · шалгасан"}
                  </p>
                </div>
                {!ack && (
                  <button
                    onClick={() => dismiss(a.deviceId, a.id)}
                    disabled={busy === a.id}
                    className="shrink-0 rounded-[10px] bg-card px-2.5 py-1.5 text-[12px] font-medium text-muted ring-1 ring-sep transition hover:text-ink disabled:opacity-50"
                  >
                    Худал дохио
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl bg-fill p-3 text-[14px]">
          <span className="text-[#2a61fd]">●</span> Хэвийн — анхааруулга алга
        </div>
      )}
    </Card>
  );
}

export function DeviceCard({ snap }: { snap: Snapshot }) {
  const d = snap.device;
  const rows = d
    ? [
        { icon: <Signal size={16} />, label: "Холболт", value: d.online ? `Онлайн · ${d.rssi ?? "–"} dBm` : `Офлайн · ${fmtAgo(snap.now - d.lastSeen)}` },
        { icon: <Battery size={16} level={d.battery ?? 0} />, label: "Батерей", value: d.battery != null ? `${d.battery}%` : "–" },
        { icon: <Wave size={16} />, label: "Давтамж", value: `${d.sampleRateHz} Hz` },
        { icon: <Clock size={16} />, label: "Сүүлд", value: fmtAgo(snap.now - d.lastSeen) },
      ]
    : [];
  return (
    <Card>
      <CardHeader icon={<Chip size={18} />} title="Төхөөрөмж" color="#141414" href="/device" meta={d?.name} />
      <ul className="divide-y divide-sep">
        {rows.map((r) => (
          <li key={r.label} className="flex items-center gap-3 py-2 text-[14px]">
            <span className="text-muted">{r.icon}</span>
            <span className="text-muted">{r.label}</span>
            <span className="tabular ml-auto font-medium">{r.value}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
