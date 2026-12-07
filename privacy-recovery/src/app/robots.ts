import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/env";
import { indexingEnabled } from "@/lib/operator";

export default function robots(): MetadataRoute.Robots {
  if (!indexingEnabled()) {
    return { rules: [{ userAgent: "*", disallow: "/" }] };
  }
  return {
    rules: [{ userAgent: "*", allow: "/", disallow: ["/admin", "/login", "/auth"] }],
    sitemap: `${siteUrl()}/sitemap.xml`,
  };
}
