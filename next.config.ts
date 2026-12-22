import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The API route reads prompts/*.md at runtime; make sure Vercel bundles them.
  outputFileTracingIncludes: {
    "/api/tribunal": ["./prompts/**/*"],
  },
};

export default nextConfig;
