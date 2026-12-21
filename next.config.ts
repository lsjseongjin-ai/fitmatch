import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  experimental: {
    agentFeedback: true,
  },
  // Preserve old server links, including public variant query parameters.
  async redirects(){
    return [
      {source:"/fit-search/server",destination:"/fit-search",permanent:false},
      {source:"/size-check/server",destination:"/size-check",permanent:false},
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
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
