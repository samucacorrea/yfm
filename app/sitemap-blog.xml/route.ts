import { getSitemapSnapshot, sitemapLocation, sitemapResponse, urlSetXml } from "../../lib/sitemap";

export async function GET() {
  const { posts } = await getSitemapSnapshot();
  return sitemapResponse(urlSetXml(posts.map((post) => ({
    location: sitemapLocation(`/blog/${post.slug}/`),
    lastModified: post.lastModified,
  }))));
}
