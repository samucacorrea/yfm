import { getSitemapSnapshot, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

const pools = ["s-pow", "s-tec", "b-c-d"];

export async function GET() {
  const { duelists } = await getSitemapSnapshot();
  const entries = duelists.flatMap((duelist) => [
    { location: sitemapLocation(`/drops/${duelist.slug}/`), lastModified: duelist.lastModified },
    ...pools.map((pool) => ({
      location: sitemapLocation(`/drops/${duelist.slug}/${pool}/`),
      lastModified: duelist.lastModified,
    })),
  ]);
  return sitemapResponse(urlSetXml(entries));
}
