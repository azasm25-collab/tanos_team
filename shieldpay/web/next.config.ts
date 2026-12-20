import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  async rewrites() {
    // Vercel Services routes /api directly at the project boundary.
    if (process.env.VERCEL === "1") return [];
    const api = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:8000";
    const destination = `${api}/api/:path*`;
    return [{ source: "/api/:path*", destination }];
  },
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
    ] }];
  },
};

export default config;
