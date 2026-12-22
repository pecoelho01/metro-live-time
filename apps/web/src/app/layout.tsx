import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "@/app/globals.css";

const description = "Tempos, estado da rede e planeamento de viagens nos metros de Lisboa e do Porto.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://metrolivetime.pt"),
  title: { default: "MetroLiveTime", template: "%s | MetroLiveTime" },
  description,
  applicationName: "MetroLiveTime",
  icons: { icon: "/assets/favicon.svg", apple: "/assets/favicon.svg" },
  verification: { google: "QFjnL4Naeq13hRdFbu1046fMC2BeXefKxmptaHfxj8U" },
  openGraph: {
    title: "MetroLiveTime",
    description,
    type: "website",
    locale: "pt_PT",
    images: [{ url: "/og.png", width: 1734, height: 907, alt: "MetroLiveTime" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "MetroLiveTime",
    description,
    images: ["/og.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafb" },
    { media: "(prefers-color-scheme: dark)", color: "#101417" },
  ],
};

const themeScript = `
  try {
    const savedTheme = localStorage.getItem("metro-theme");
    document.documentElement.dataset.theme =
      savedTheme === "dark" || savedTheme === "light"
        ? savedTheme
        : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  } catch {
    // Mantém o tema definido pelo CSS quando o armazenamento local não está disponível.
  }
`;

const serviceWorkerScript = `
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      // A aplicação continua funcional quando o registo não está disponível.
    });
  }
`;

const analyticsScript = `
  const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
  if (!localHosts.has(window.location.hostname)) {
    const insightsScript = document.createElement("script");
    insightsScript.defer = true;
    insightsScript.src = "/_vercel/insights/script.js";
    document.head.append(insightsScript);
  }
`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="pt" suppressHydrationWarning>
      <body>
        <Script id="initial-theme" strategy="beforeInteractive">
          {themeScript}
        </Script>
        {children}
        <SpeedInsights />
        <Script id="pwa-registration" strategy="lazyOnload">
          {serviceWorkerScript}
        </Script>
        <Script id="vercel-insights" strategy="lazyOnload">
          {analyticsScript}
        </Script>
      </body>
    </html>
  );
}
