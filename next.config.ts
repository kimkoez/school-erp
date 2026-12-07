import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone", // small self-contained server for Docker (docs/DEPLOYMENT.md)
  cacheComponents: true,
  partialPrefetching: true,
  // Excel imports (spec §7) are uploaded through a Server Action; 1,500 students ≈ 300 KB, allow headroom.
  experimental: { serverActions: { bodySizeLimit: "10mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
