import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";

import "./globals.css";

// Inter (OFL-licentie), lokaal meegeleverd zodat de build geen Google Fonts nodig heeft.
const inter = localFont({ src: "./fonts/inter-latin.woff2", variable: "--font-inter", display: "swap", weight: "100 900" });

export const metadata: Metadata = {
  title: "Thuis",
  description: "Bedien de Sonos-speakers in huis, met Spotify.",
  applicationName: "Thuis",
  appleWebApp: { capable: true, title: "Thuis", statusBarStyle: "default" },
  icons: { icon: "/icon-192.png", apple: "/apple-touch-icon.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0e0e0e" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="nl" className={`${inter.variable} antialiased`}>
      <body>{children}</body>
    </html>
  );
}
