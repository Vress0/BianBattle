import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import Navbar from "@/components/layout/Navbar";
import FooterGate from "@/components/layout/FooterGate";
import StatusHeartbeat from "@/components/status/StatusHeartbeat";
import ModerationWatcher from "@/components/moderation/ModerationWatcher";
import GlobalInviteListener from "@/components/matchmaking/GlobalInviteListener";
import GlobalPresenceHeartbeat from "@/components/matchmaking/GlobalPresenceHeartbeat";
import { REDUCE_MOTION_BOOT_SCRIPT } from "@/components/ui/MotionToggle";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "BianBattle",
  description:
    "線上一對一辯論平台：與 AI 辯手對練、真人配對與排位賽。AI 擔任對手、裁判與賽後教練。",
  keywords: [
    "BianBattle",
    "線上辯論",
    "辯論平台",
    "嘴砲房",
    "排位賽",
    "AI 裁判",
    "debate platform",
  ],
  openGraph: {
    title: "BianBattle｜線上辯論配對平台",
    description:
      "線上一對一辯論平台：與 AI 辯手對練、真人配對與排位賽。AI 擔任對手、裁判與賽後教練。",
    url: "https://bianbattle.com",
    siteName: "BianBattle",
    locale: "zh_TW",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "BianBattle｜線上辯論配對平台",
    description:
      "線上一對一辯論平台：與 AI 辯手對練、真人配對與排位賽。AI 擔任對手、裁判與賽後教練。",
  },
  metadataBase: new URL("https://bianbattle.com"),
  manifest: "/site.webmanifest",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="zh-TW"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Applies the saved 減少動畫 preference before first paint. */}
        <script dangerouslySetInnerHTML={{ __html: REDUCE_MOTION_BOOT_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col overflow-x-hidden bg-slate-950 text-white">
        <Navbar />
        <ModerationWatcher />
        <StatusHeartbeat />
        <GlobalPresenceHeartbeat />
        <GlobalInviteListener />
        {children}
        <FooterGate />
      </body>
    </html>
  );
}
