"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

type Mode = "login" | "register";

interface Status {
  hasUsers: boolean;
  inviteRequired: boolean;
  open: boolean;
}

function safeNext(): string {
  if (typeof window === "undefined") return "/";
  const n = new URLSearchParams(window.location.search).get("next") ?? "/";
  // Зөвхөн энэ сайтын дотоод зам (гадагш чиглүүлэхээс сэргийлнэ)
  return n.startsWith("/") && !n.startsWith("//") ? n : "/";
}

export function AuthForm({ mode }: { mode: Mode }) {
  const [status, setStatus] = useState<Status | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode !== "register") return;
    fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => r.json())
      .then(setStatus)
      .catch(() => {});
  }, [mode]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const data = Object.fromEntries(form.entries()) as Record<string, string>;
    if (mode === "register" && data.password !== data.password2) {
      setError("Нууц үг таарахгүй байна");
      return;
    }
    setBusy(true);
    try {
      const r = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(data),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) {
        setError(j.error ?? "Алдаа гарлаа, дахин оролдоно уу");
        setBusy(false);
        return;
      }
      window.location.replace(safeNext()); // бүтэн ачаалалт → самбар шинэ cookie-тэй холбогдоно
    } catch {
      setError("Сервертэй холбогдож чадсангүй");
      setBusy(false);
    }
  }

  const isRegister = mode === "register";
  const first = isRegister && status && !status.hasUsers;
  const closed = isRegister && status && !status.open;

  return (
    <div className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center gap-3 text-center">
        <span className="grid h-12 w-12 place-items-center rounded-[14px] border border-black/10 bg-white">
          <span className="h-3 w-3 rounded-full bg-[#141414]" />
        </span>
        <div>
          <h1 className="text-[26px] font-bold tracking-tight">{isRegister ? "Бүртгүүлэх" : "Нэвтрэх"}</h1>
          <p className="mt-1 text-[14px] text-muted">Өндөр настныг хянах систем</p>
        </div>
      </div>

      <form onSubmit={onSubmit} className="card space-y-4 p-6">
        {first && (
          <p className="rounded-xl bg-fill px-3 py-2.5 text-[13px] text-muted">
            Анхны хэрэглэгч тул та системийн <b className="text-ink">эзэн</b> болно. Бусад гэр бүлийн гишүүд урилгын кодоор бүртгүүлнэ.
          </p>
        )}
        {closed && (
          <p className="rounded-xl bg-fill px-3 py-2.5 text-[13px] text-muted">
            Бүртгэл одоогоор хаалттай. Системийн эзэн урилгын код (<code>INVITE_CODE</code>) тохируулсны дараа бүртгүүлэх боломжтой.
          </p>
        )}

        {isRegister && <Field name="name" label="Нэр" autoComplete="name" placeholder="Жишээ: Хишигбаяр" />}
        <Field name="email" label="Имэйл" type="email" autoComplete="email" placeholder="name@example.com" />
        <Field
          name="password"
          label="Нууц үг"
          type="password"
          autoComplete={isRegister ? "new-password" : "current-password"}
          placeholder={isRegister ? "Дор хаяж 8 тэмдэгт" : ""}
          minLength={isRegister ? 8 : undefined}
        />
        {isRegister && <Field name="password2" label="Нууц үг давтах" type="password" autoComplete="new-password" />}
        {isRegister && status?.inviteRequired && (
          <Field name="invite" label="Урилгын код" autoComplete="off" placeholder="Системийн эзнээс авна" />
        )}

        {error && <p className="rounded-xl bg-[#ff3b30]/10 px-3 py-2.5 text-[13px] font-medium text-[#d70015]">{error}</p>}

        <button
          type="submit"
          disabled={busy || Boolean(closed)}
          className="w-full rounded-xl bg-[#2a61fd] py-3 text-[15px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
        >
          {busy ? "Түр хүлээнэ үү…" : isRegister ? "Бүртгүүлэх" : "Нэвтрэх"}
        </button>
      </form>

      <p className="mt-5 text-center text-[14px] text-muted">
        {isRegister ? "Бүртгэлтэй юу? " : "Бүртгэлгүй юу? "}
        <Link href={isRegister ? "/login" : "/register"} className="font-semibold text-[#2a61fd] hover:opacity-80">
          {isRegister ? "Нэвтрэх" : "Бүртгүүлэх"}
        </Link>
      </p>
    </div>
  );
}

function Field({
  name,
  label,
  type = "text",
  ...rest
}: { name: string; label: string; type?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium text-muted">{label}</span>
      <input
        name={name}
        type={type}
        required
        className="w-full rounded-xl border border-sep bg-fill px-3.5 py-2.5 text-[15px] outline-none transition placeholder:text-muted/60 focus:border-[#2a61fd] focus:bg-card"
        {...rest}
      />
    </label>
  );
}
