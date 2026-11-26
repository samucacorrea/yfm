import { getSitemapSnapshot, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

export async function GET() {
  const { guides } = await getSitemapSnapshot();
  return sitemapResponse(urlSetXml(guides.map((guide) => ({
    location: sitemapLocation(`/guias/${guide.slug}/`),
    lastModified: guide.lastModified,
  }))));
}
