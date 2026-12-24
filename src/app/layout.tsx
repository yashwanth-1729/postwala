import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Postwala",
  description: "Post one video to Instagram Reels and YouTube Shorts, now or at a set time.",
  robots: { index: false, follow: false },
  appleWebApp: { capable: true, title: "Postwala", statusBarStyle: "default" },
};
export const viewport: Viewport = {
  themeColor: "#e6ebf1",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
