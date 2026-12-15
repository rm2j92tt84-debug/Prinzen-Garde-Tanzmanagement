import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Prinzen-Garde Köln – Tanzmanagement",
    short_name: "PG Tanz",
    id: "/",
    scope: "/",
    description: "Tanzeinteilung der Prinzen-Garde Köln",
    start_url: "/einteilung",
    display: "standalone",
    background_color: "#fcf9f3",
    theme_color: "#7a1015",
    lang: "de",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
