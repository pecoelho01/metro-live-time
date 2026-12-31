import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://metro-live-time.vercel.app";
  const sections = ["", "/viagem", "/linhas", "/mapa", "/sobre", "/definicoes"];
  const legalPages: MetadataRoute.Sitemap = ["/privacidade", "/termos"].map(
    (path) => ({ url: `${baseUrl}${path}`, changeFrequency: "yearly" as const, priority: 0.3 }),
  );

  const networkPages = ["lisboa", "porto"].flatMap((network) => {
    return sections.map((section) => ({
      url: `${baseUrl}/${network}${section}`,
      changeFrequency: section === "" || section === "/linhas" ? "hourly" as const : "weekly" as const,
      priority: section === "" ? 1 : 0.7,
    }));
  });

  const serviceStatusPage = { url: `${baseUrl}/status`, changeFrequency: "daily" as const, priority: 0.3 };

  return [...networkPages, ...legalPages, serviceStatusPage];
}
