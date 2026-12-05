import type { NextConfig } from "next";

// Static export so the portal can be hosted anywhere (GitHub Pages, Netlify, Vercel, S3).
// BASE_PATH is the sub-path the app is served from, e.g. "/jobsite-safety-portal" on GitHub Pages.
const basePath = process.env.BASE_PATH ?? "/jobsite-safety-portal";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  reactStrictMode: true,
};

export default nextConfig;
