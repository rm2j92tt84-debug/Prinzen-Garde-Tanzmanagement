import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Fast jede Seite hängt vom eingeloggten Nutzer ab – daher bewusst
  // ohne Cache Components (alles wird pro Anfrage gerendert).
  cacheComponents: false,
  serverExternalPackages: ["pg", "web-push"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
