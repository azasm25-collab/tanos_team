import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ShieldPay",
    short_name: "ShieldPay",
    description: "Your money. Your privacy. Your control.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#f8f8f5",
    theme_color: "#ffffff",
    icons: [
      { src: "/shieldpay-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/shieldpay-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
