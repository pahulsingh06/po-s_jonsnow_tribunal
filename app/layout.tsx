import type { Metadata } from "next";
import { Cinzel } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Headings only. next/font downloads the font at build time and serves it from
// this site, so visitors' browsers never contact Google.
const cinzel = Cinzel({ subsets: ["latin"], weight: ["600", "700"], variable: "--font-heading", display: "swap" });

export const metadata: Metadata = {
  title: "The Tribunal",
  description:
    "Four AI advocates argue a case, then three AI judges rule separately. The final judgment is yours.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={cinzel.variable}>
      <body>{children}</body>
    </html>
  );
}
