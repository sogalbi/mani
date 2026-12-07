import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/env";
import { listPublishedIncidents } from "@/lib/incidents";

// Approved incidents only: the list comes from the RLS-limited public view.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const { items } = await listPublishedIncidents();
  return [
    { url: `${base}/` },
    { url: `${base}/privacy` },
    ...items.map((item) => ({
      url: `${base}/incidents/${item.slug}`,
      lastModified: item.reviewed_at ?? item.last_checked_at,
    })),
  ];
}
