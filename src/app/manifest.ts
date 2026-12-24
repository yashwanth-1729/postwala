import type { MetadataRoute } from "next";

/** Lets a phone install Postwala like an app: "Add to Home Screen". */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Postwala",
    short_name: "Postwala",
    description: "Post one video to Instagram Reels and YouTube Shorts, now or at a set time.",
    start_url: "/",
    display: "standalone",
    background_color: "#e6ebf1",
    theme_color: "#e6ebf1",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
