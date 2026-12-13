import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ShieldPay",
    short_name: "ShieldPay",
    description: "Your money. Your privacy. Your control.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#13151b",
    theme_color: "#13151b",
    icons: [
      { src: "/shieldpay-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/shieldpay-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
