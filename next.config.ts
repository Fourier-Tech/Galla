import type { NextConfig } from "next";

// Force IST timezone on Vercel (TZ env var is reserved by Vercel)
process.env.TZ = "Asia/Kolkata";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "**.localhost",
    "**.sslip.io",
    "**.nip.io",
    "**.galla.fouriertech.in",
  ],
  experimental: {
    serverActions: {
      bodySizeLimit: "6mb",
      ...(process.env.NODE_ENV !== "production"
        ? {
            allowedOrigins: [
              "localhost:3000",
              "hq.localhost:3000",
              "*.localhost:3000",
              "localhost",
              "hq.localhost",
              "*.localhost",
            ],
          }
        : {}),
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  async headers() {
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob: https://res.cloudinary.com https://images.unsplash.com https://www.googletagmanager.com https://analytics.google.com https://*.analytics.google.com https://*.google-analytics.com https://www.google.com https://stats.g.doubleclick.net",
      "font-src 'self' data:",
      "connect-src 'self' https://*.pusher.com wss://*.pusher.com https://res.cloudinary.com https://www.googletagmanager.com https://*.googletagmanager.com https://analytics.google.com https://*.analytics.google.com https://*.google-analytics.com https://www.google.com https://stats.g.doubleclick.net",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; ");

    return [
      {
        source: "/(.*)",
        headers: [
          { key: "Content-Security-Policy", value: csp },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          // Only emit HSTS on Vercel HTTPS deployments so localhost / *.localhost HTTP never gets browser-upgraded
          ...(process.env.VERCEL === "1"
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
              ]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
