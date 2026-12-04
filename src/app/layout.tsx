import type { Metadata, Viewport } from "next";
import ServiceWorkerRegistrar from "@/components/ServiceWorkerRegistrar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Solar Analitika — HEP + FusionSolar",
  description: "Analitička ploča za praćenje solarne energije, HEP mjerenja i FusionSolar podataka",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "Solar Analitika",
  },
  icons: {
    icon: "/icons/icon-192x192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  /* Same as --color-background so the browser/system bars continue the dark UI */
  themeColor: "#060a0f",
  colorScheme: "dark",
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="hr">
      <head>
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@300;400;500;600;700&family=Outfit:wght@300;400;500;600;700;800&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="flex justify-center">
        <ServiceWorkerRegistrar />
        {children}
      </body>
    </html>
  );
}
