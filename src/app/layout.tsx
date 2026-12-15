import type { Metadata, Viewport } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const playfair = Playfair_Display({ subsets: ["latin"], variable: "--font-playfair", weight: ["600", "700"] });

export const metadata: Metadata = {
  title: "Prinzen-Garde Köln – Tanzmanagement",
  description: "Tanzeinteilung für die Aufzugstage",
  applicationName: "PG Tanz",
  appleWebApp: { capable: true, title: "PG Tanz", statusBarStyle: "default" },
};

export const viewport: Viewport = { themeColor: "#96141a" };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="de" className={`${inter.variable} ${playfair.variable}`}>
      <body className="min-h-dvh font-sans antialiased">{children}</body>
    </html>
  );
}
