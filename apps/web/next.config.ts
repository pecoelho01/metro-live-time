import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  typedRoutes: true,
  async headers() {
    return [
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
      {
        source: "/assets/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
    ];
  },
  async redirects() {
    return [
      { source: "/lisbon", destination: "/lisboa", permanent: true },
      { source: "/lisbon/:path*", destination: "/lisboa/:path*", permanent: true },
      { source: "/:network(lisboa|porto)/stations/:slug", destination: "/:network/estacoes/:slug", permanent: true },
      { source: "/:network(lisboa|porto)/journey", destination: "/:network/viagem", permanent: true },
      { source: "/:network(lisboa|porto)/lines", destination: "/:network/linhas", permanent: true },
      { source: "/:network(lisboa|porto)/map", destination: "/:network/mapa", permanent: true },
      { source: "/:network(lisboa|porto)/about", destination: "/:network/sobre", permanent: true },
      // Links já partilhados guardam o endereço da imagem antiga.
      { source: "/og.png", destination: "/og.jpg", permanent: true },
    ];
  },
};

export default nextConfig;
