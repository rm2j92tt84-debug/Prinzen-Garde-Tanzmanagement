import type { MetadataRoute } from "next";

/** Interne Vereins-App: von Suchmaschinen komplett ausgeschlossen. */
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", disallow: "/" }] };
}
