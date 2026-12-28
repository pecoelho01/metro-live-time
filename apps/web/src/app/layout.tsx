import type { Metadata, Viewport } from "next";
import Script from "next/script";
import type { ReactNode } from "react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import {
  DARK_SCHEME_QUERY,
  GLASS_LEVEL_PATTERN,
  GLASS_LEVEL_STORAGE_KEY,
  MAX_GLASS_LEVEL,
  THEME_STORAGE_KEY,
} from "@/app/lib/appearance";
import { AppearanceSync } from "@/app/ui/AppearanceSync";
import "@/app/globals.css";

const description = "Tempos, estado da rede e planeamento de viagens nos metros de Lisboa e do Porto.";

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL || "https://metro-live-time.vercel.app"),
  title: { default: "MetroLiveTime", template: "%s | MetroLiveTime" },
  description,
  applicationName: "MetroLiveTime",
  icons: {
    icon: "/assets/favicon.svg",
    // O iOS não aceita SVG neste link e pinta de preto as zonas transparentes: tem de ser um PNG opaco.
    apple: { url: "/assets/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
  },
  verification: { google: "QFjnL4Naeq13hRdFbu1046fMC2BeXefKxmptaHfxj8U" },
  openGraph: {
    title: "MetroLiveTime",
    description,
    type: "website",
    locale: "pt_PT",
    images: [{ url: "/og.jpg", width: 1734, height: 907, alt: "MetroLiveTime" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "MetroLiveTime",
    description,
    images: ["/og.jpg"],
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

// Corre enquanto o HTML é lido, antes da primeira pintura, para não haver um flash do tema ou do vidro.
const appearanceScript = `
  (() => {
    const root = document.documentElement;
    const darkScheme = matchMedia("${DARK_SCHEME_QUERY}");

    function readStored(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        // Armazenamento bloqueado: ficam as omissões.
        return null;
      }
    }

    function applyTheme() {
      const choice = root.dataset.unsavedTheme || readStored("${THEME_STORAGE_KEY}");
      root.dataset.theme =
        choice === "dark" || choice === "light" ? choice : darkScheme.matches ? "dark" : "light";
    }

    const storedLevel = readStored("${GLASS_LEVEL_STORAGE_KEY}");
    if (${GLASS_LEVEL_PATTERN}.test(storedLevel) && Number(storedLevel) <= ${MAX_GLASS_LEVEL}) {
      root.style.setProperty("--glass-level", String(Number(storedLevel) / ${MAX_GLASS_LEVEL}));
    }

    applyTheme();
    darkScheme.addEventListener("change", applyTheme);
  })();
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
      <head>
        <script id="initial-appearance" dangerouslySetInnerHTML={{ __html: appearanceScript }} />
      </head>
      <body>
        <AppearanceSync />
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
