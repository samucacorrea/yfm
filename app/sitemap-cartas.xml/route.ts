import { getSitemapSnapshot, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

export async function GET() {
  const { cards } = await getSitemapSnapshot();
  return sitemapResponse(urlSetXml(cards.map((card) => ({
    location: sitemapLocation(`/cartas/${card.slug}/`),
    lastModified: card.lastModified,
  }))));
}
