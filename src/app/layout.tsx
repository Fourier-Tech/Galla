import type { Metadata, Viewport } from "next";
import { Inter, Instrument_Serif } from "next/font/google";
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
  themeColor: "#FAF8F9",
};

const googleVerification = process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION?.trim();

export const metadata: Metadata = {
  metadataBase: new URL(CANONICAL_LANDING_ORIGIN),
  ...(googleVerification ? { verification: { google: googleVerification } } : {}),
  title: {
    default: "Galla — Best Salon & Parlour Management Software | Billing, Bookings & Inventory",
    template: "%s | Galla by FourierTech",
  },
  description:
    "Best salon & beauty parlour management software in India for fast counter billing, advance bookings, customer khata dues, sealed vs in-use inventory, WhatsApp alerts & owner analytics.",
  keywords: [
    "best salon management software",
    "best salon management software in India",
    "salon management software",
    "salon management software India",
    "beauty parlour billing software",
    "parlour billing software",
    "salon POS software",
    "beauty parlour inventory software",
    "salon appointment & khata software",
    "salon dues ledger app",
    "GST salon billing software",
    "Galla salon software",
    "FourierTech",
  ],
  authors: [{ name: "FourierTech", url: "https://fouriertech.in" }],
  creator: "FourierTech",
  publisher: "FourierTech",
  category: "Business Software",
  openGraph: {
    type: "website",
    locale: "en_IN",
    url: CANONICAL_LANDING_ORIGIN,
    siteName: "Galla",
    title: "Galla — Best Salon & Parlour Management Software",
    description:
      "Fast counter billing, advance bookings, customer khata, sealed vs in-use stock control & owner analytics for salons and beauty parlours.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Galla — Best Salon & Parlour Management Software",
    description:
      "Salon billing, advance bookings, dues ledger & split retail/service inventory management by FourierTech.",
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
        {children}
      </body>
    </html>
  );
}
