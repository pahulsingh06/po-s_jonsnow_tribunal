import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The API route reads prompts/*.md at runtime; make sure Vercel bundles them.
  outputFileTracingIncludes: {
    "/api/tribunal": ["./prompts/**/*"],
    "/api/tribunal/judge": ["./prompts/**/*"],
    "/api/tribunal/advocate": ["./prompts/**/*"],
    "/": ["./prompts/**/*", "./analysis/**/*"],
  },
};

export default nextConfig;
