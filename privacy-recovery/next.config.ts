import type { NextConfig } from "next";

import { deployEnvProblems } from "./config/deploy-guard";

// Refuse to build a deployment that would expose a secret key or go live
// without the operator details the privacy policy needs (see DEPLOY.md).
const problems = deployEnvProblems(process.env);
if (problems.length > 0) {
  throw new Error(`Deployment blocked by config/deploy-guard.ts:\n- ${problems.join("\n- ")}\nSee DEPLOY.md.`);
}

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), interest-cohort=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
