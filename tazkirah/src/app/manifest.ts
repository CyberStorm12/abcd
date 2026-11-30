import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "তাযকিরাহ — কুরআন ও হাদিসের আলোয় আমলের রিমাইন্ডার",
    short_name: "তাযকিরাহ",
    description: "ঠিক সময়ে কুরআন ও সহীহ হাদিসের সরাসরি উদ্ধৃতি দিয়ে আমলের কথা মনে করিয়ে দেয়।",
    start_url: "/",
    scope: "/",
    display: "standalone",
    lang: "bn",
    dir: "ltr",
    background_color: "#f3ede2",
    theme_color: "#1d4f3e",
    categories: ["lifestyle", "education", "books"],
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "কুরআন", url: "/quran" },
      { name: "হাদিস", url: "/hadith" },
      { name: "খুঁজুন", url: "/search" },
    ],
  };
}
