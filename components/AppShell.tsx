"use client";

import { usePathname } from "next/navigation";
import { LiveProvider } from "./LiveProvider";
import { Nav } from "./Nav";

const AUTH_PAGES = ["/login", "/register"];

/** Нэвтрэх / бүртгүүлэх хуудсанд самбарын цэс ба бодит хугацааны холболт хэрэггүй */
export function AppShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  if (AUTH_PAGES.includes(path)) {
    return <main className="grid min-h-dvh place-items-center px-4 py-10">{children}</main>;
  }
  return (
    <LiveProvider>
      <Nav />
      <main className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6">{children}</main>
    </LiveProvider>
  );
}
