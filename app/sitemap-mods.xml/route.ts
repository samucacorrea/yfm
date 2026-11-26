import { getSitemapSnapshot, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

export async function GET() {
  const { mods } = await getSitemapSnapshot();
  return sitemapResponse(urlSetXml(mods.map((mod) => ({
    location: sitemapLocation(`/mods/${mod.slug}/`),
    lastModified: mod.lastModified,
  }))));
}
