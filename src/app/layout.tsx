import type { Metadata, Viewport } from "next";
import { Open_Sans } from "next/font/google";
import "./globals.css";

const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-open-sans", weight: ["400", "600", "700", "800"] });

export const metadata: Metadata = {
  title: "Prinzen-Garde Köln – Tanzmanagement",
  description: "Tanzeinteilung für die Aufzugstage",
  applicationName: "PG Tanz",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
  formatDetection: { telephone: false },
  appleWebApp: { capable: true, title: "PG Tanz", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#ea1515" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" className={openSans.variable}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
