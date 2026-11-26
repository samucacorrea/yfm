import { getSitemapSnapshot, latestLastModified, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

export async function GET() {
  const snapshot = await getSitemapSnapshot();
  const cardsLastModified = latestLastModified(snapshot.cards);
  const duelistsLastModified = latestLastModified(snapshot.duelists);
  const modsLastModified = latestLastModified(snapshot.mods);
  const postsLastModified = latestLastModified(snapshot.posts);
  const guidesLastModified = latestLastModified(snapshot.guides);
  const allLastModified = latestLastModified([snapshot.cards, snapshot.duelists, snapshot.mods, snapshot.posts, snapshot.guides].flat());

  return sitemapResponse(urlSetXml([
    { location: sitemapLocation("/"), lastModified: allLastModified },
    { location: sitemapLocation("/cartas/"), lastModified: cardsLastModified },
    { location: sitemapLocation("/passwords/"), lastModified: cardsLastModified },
    { location: sitemapLocation("/drops/"), lastModified: duelistsLastModified },
    { location: sitemapLocation("/mods/"), lastModified: modsLastModified },
    { location: sitemapLocation("/blog/"), lastModified: postsLastModified },
    { location: sitemapLocation("/guias/"), lastModified: guidesLastModified },
  ]));
}
