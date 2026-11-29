import type { MetadataRoute } from "next";

/** Нүүр дэлгэцэд нэмэх (PWA) — iPhone дээр Web Push мэдэгдэл авахад шаардлагатай */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Асаргаа — өндөр настны хөдөлгөөн хянах",
    short_name: "Асаргаа",
    description: "Бугуйвчийн хөдөлгөөн, уналтын мэдэгдэл",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f6f6f6",
    theme_color: "#2a61fd",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
