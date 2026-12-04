import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    /* Stable identity so a later start_url change does not create a second install */
    id: "/",
    name: "Solar Analitika — HEP + FusionSolar",
    /* Launchers cut names at roughly 12 characters; "Solar Analitika" showed as "Solar Analit…" */
    short_name: "Solar",
    lang: "hr",
    description: "Analitička ploča za praćenje solarne energije, HEP mjerenja i FusionSolar podataka",
    start_url: "/",
    scope: "/",
    display: "standalone",
    /* Both match --color-background: the splash screen and the system bars blend
       into the dark UI instead of flashing amber around it */
    background_color: "#060a0f",
    theme_color: "#060a0f",
    categories: ["utilities", "productivity"],
    icons: [
      {
        src: "/icons/icon-192x192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512x512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-192x192-maskable.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-512x512-maskable.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
