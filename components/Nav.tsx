"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useLive } from "./LiveProvider";

const TABS = [
  { href: "/", label: "Хөдөлгөөн" },
  { href: "/history", label: "Түүх" },
  { href: "/device", label: "Төхөөрөмж" },
];

export function Nav() {
  const path = usePathname();
  const { snap, conn } = useLive();
  const online = conn === "live" && snap?.device?.online;
  const [user, setUser] = useState<{ name: string; role: string } | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setUser(j?.user ?? null))
      .catch(() => {});
  }, []);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.replace("/login");
  }

  return (
    <header className="sticky top-0 z-30 border-b border-sep bg-bg/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-[9px] border border-black/10 bg-white">
            <span className="h-2 w-2 rounded-full bg-[#141414]" />
          </span>
          <span className="hidden text-[18px] font-semibold tracking-tight sm:inline">B222230046</span>
        </Link>

        <nav className="ml-auto flex rounded-[10px] bg-fill p-0.5 text-[13px] font-medium sm:ml-6">
          {TABS.map((t) => {
            const active = t.href === "/" ? path === "/" : path.startsWith(t.href);
            return (
              <Link
                key={t.href}
                href={t.href}
                className={`whitespace-nowrap rounded-[8px] px-2.5 py-1.5 transition sm:px-3 ${active ? "bg-[#151515] text-white" : "text-muted hover:text-ink"}`}
              >
                {t.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto hidden items-center gap-2 text-[13px] text-muted sm:flex">
          <span className={`h-2 w-2 rounded-full ${online ? "live-dot bg-[#2a61fd]" : "bg-[#c7c7cc]"}`} />
          {online ? "Шууд" : conn === "reconnecting" ? "Дахин холбогдож байна" : snap?.device ? "Офлайн" : "Холбогдож байна"}
          {snap?.device?.simulated && (
            <span className="rounded-full bg-[#151515] px-2 py-0.5 text-[11px] font-semibold text-white">DEMO</span>
          )}
        </div>

        {user && (
          <div className="flex items-center gap-2 text-[13px] sm:ml-2">
            <span className="hidden max-w-[140px] truncate font-medium md:inline" title={user.role === "owner" ? "Системийн эзэн" : "Гэр бүлийн гишүүн"}>
              {user.name}
            </span>
            <button
              onClick={logout}
              className="rounded-[8px] bg-fill px-2.5 py-1.5 font-medium text-muted transition hover:text-ink"
            >
              Гарах
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
