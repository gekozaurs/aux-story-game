import type { Metadata, Viewport } from "next";
import Providers from "@/components/Providers";
import { THEME_SCRIPT } from "@/lib/themeScript";
import { anton, archivo } from "@/lib/fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Aux Stories",
  description: "Pick the perfect song for the story. Vote with your friends.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ebe5d8" },
    { media: "(prefers-color-scheme: dark)", color: "#1d070b" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The on-screen keyboard shrinks the layout (Android), so 100dvh UI stays visible
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // data-theme is set by THEME_SCRIPT before paint, so React must not complain
    <html lang="en" className={`${anton.variable} ${archivo.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="font-sans antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
