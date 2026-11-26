import { getSitemapSnapshot, latestLastModified, sitemapIndexXml, sitemapLocation, sitemapResponse } from "../../lib/sitemap";

export async function GET() {
  const snapshot = await getSitemapSnapshot();
  const content = [snapshot.cards, snapshot.duelists, snapshot.mods, snapshot.posts, snapshot.guides].flat();
  return sitemapResponse(sitemapIndexXml([
    { location: sitemapLocation("/sitemap-pages.xml"), lastModified: latestLastModified(content) },
    { location: sitemapLocation("/sitemap-cartas.xml"), lastModified: latestLastModified(snapshot.cards) },
    { location: sitemapLocation("/sitemap-drops.xml"), lastModified: latestLastModified(snapshot.duelists) },
    { location: sitemapLocation("/sitemap-mods.xml"), lastModified: latestLastModified(snapshot.mods) },
    { location: sitemapLocation("/sitemap-blog.xml"), lastModified: latestLastModified(snapshot.posts) },
    { location: sitemapLocation("/sitemap-guias.xml"), lastModified: latestLastModified(snapshot.guides) },
  ]));
}
