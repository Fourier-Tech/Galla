import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
import { Providers } from "@/components/shared/providers";
import { CANONICAL_LANDING_ORIGIN } from "@/lib/auth/hq-host";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const instrumentSerif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-display",
  display: "swap",
});

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#FAF8F9",
};

export const metadata: Metadata = {
  metadataBase: new URL(CANONICAL_LANDING_ORIGIN),
  title: "Galla — Salon & Parlour Management Software | Billing & Inventory",
  description:
    "Salon & beauty parlour management software for fast counter billing, advance bookings, customer dues tracking, sealed vs in-use inventory, WhatsApp reminders & owner analytics.",
  keywords: [
    "salon management software",
    "parlour billing software",
    "beauty parlour inventory software",
    "salon POS India",
    "Galla salon software",
    "FourierTech",
  ],
  openGraph: {
    type: "website",
    url: CANONICAL_LANDING_ORIGIN,
    siteName: "Galla",
    title: "Galla — Salon & Parlour Management Software",
    description:
      "Fast counter billing, advance bookings, customer dues, sealed vs in-use stock control & owner analytics for salons and parlours.",
    images: [{ url: "/logo.png", width: 512, height: 512, alt: "Galla Salon Management Software" }],
  },
  twitter: {
    card: "summary",
    title: "Galla — Salon & Parlour Management Software",
    description:
      "Salon billing, advance bookings, dues ledger & split retail/service inventory management by FourierTech.",
    images: ["/logo.png"],
  },
  icons: {
    icon: "/favicon.png",
    apple: "/favicon.png",
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Galla",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className={`${inter.variable} ${instrumentSerif.variable} min-h-full flex flex-col bg-galla-paper text-galla-ink font-sans`}>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
