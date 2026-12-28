import type { Metadata } from "next";
import localFont from "next/font/local";
import { ToastProvider } from "@/components/ui/ToastProvider";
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
  title: "Jaau Kya? · Plan Together, Explore India",
  description:
    "Explore all 28 Indian states and 8 union territories, compare trip plans, share local spots, and keep family in the loop.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${jakarta.className} min-h-dvh`}>
        <a href="#main-content" className="visually-hidden skip-link">
          Skip to main content
        </a>
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
