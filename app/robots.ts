import type { MetadataRoute } from "next";
const BASE = process.env.NEXT_PUBLIC_SITE_URL || "https://rhsweep.com";
export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/deploy", "/api/"] }], sitemap: `${BASE}/sitemap.xml` };
}
