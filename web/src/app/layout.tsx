import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

const jakarta = localFont({
  src: [
    { path: "../fonts/jakarta400.ttf", weight: "400", style: "normal" },
    { path: "../fonts/jakarta600.ttf", weight: "600", style: "normal" },
    { path: "../fonts/jakarta800.ttf", weight: "800", style: "normal" },
  ],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Jaau Kya? · Family Proposal",
  description: "Review your family member's trip plan, ask questions in your language, and share feedback.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${jakarta.className} min-h-screen`}>{children}</body>
    </html>
  );
}
