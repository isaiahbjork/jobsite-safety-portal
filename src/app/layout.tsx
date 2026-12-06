import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import splash from "@/lib/splash.json";
import { AppProvider } from "@/lib/app/store";
import { ServiceWorker } from "@/components/service-worker";
import "./globals.css";

const geist = Geist({ subsets: ["latin"], variable: "--font-geist", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });

const BASE = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
// Link previews need absolute URLs; set NEXT_PUBLIC_SITE_URL when the portal moves to its own domain.
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://isaiahbjork.github.io";
const DESCRIPTION = "Safety forms, permits and records for Halvard Construction crews and office staff.";
const OG_IMAGE = {
  url: `${SITE}${BASE}/og.jpg`,
  width: 1200,
  height: 630,
  alt: "Halvard Field office home: daily reports filed, incidents, open corrective actions and signatures owed",
};

export const metadata: Metadata = {
  title: { default: "Halvard Field", template: "%s · Halvard Field" },
  description: DESCRIPTION,
  applicationName: "Halvard Field",
  openGraph: {
    type: "website",
    siteName: "Halvard Field",
    title: "Halvard Field",
    description: DESCRIPTION,
    url: `${SITE}${BASE}/`,
    images: [OG_IMAGE],
  },
  twitter: { card: "summary_large_image", images: [OG_IMAGE.url] },
  manifest: `${BASE}/manifest.webmanifest`,
  icons: {
    icon: [
      { url: `${BASE}/icons/favicon.svg`, type: "image/svg+xml" },
      { url: `${BASE}/icons/favicon-32.png`, sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: `${BASE}/icons/apple-touch-icon.png`, sizes: "180x180" }],
  },
  appleWebApp: {
    capable: true,
    title: "Halvard Field",
    statusBarStyle: "default",
    startupImage: splash.map((s) => ({ url: `${BASE}/${s.href}`, media: s.media })),
  },
  formatDetection: { telephone: false },
  robots: { index: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#f6f5f1",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body>
        <AppProvider>{children}</AppProvider>
        <ServiceWorker />
      </body>
    </html>
  );
}
