import type { Metadata, Viewport } from "next";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

export const metadata: Metadata = {
  title: "Хөдөлгөөн таних систем",
  description: "MPU6050 + ESP32-S3 мэдрэгчийн өгөгдлөөр хүний хөдөлгөөнийг бодит хугацаанд таних эрүүл мэндийн туслах систем",
  // iPhone: «Нүүр дэлгэцэд нэмэх» → апп мэт нээгдэж, Web Push мэдэгдэл авна
  appleWebApp: { capable: true, title: "Асаргаа", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f6f6" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="mn">
      <body className="min-h-dvh font-sans">
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
