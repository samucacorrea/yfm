import { SITE_ORIGIN } from "./site";
import { wordpressPaginatedRequest, wordpressRequest } from "./wordpress-client";

export type SitemapRecord = {
  slug: string;
  lastModified: string;
};

type WordPressSitemapEntity = {
  slug: string;
  modified?: string;
  modified_gmt?: string;
  status?: string;
};

type WordPressSitemapPost = WordPressSitemapEntity & {
  categories?: number[];
};

type WordPressCategory = {
  id: number;
  slug: string;
};

export type SitemapSnapshot = {
  cards: SitemapRecord[];
  duelists: SitemapRecord[];
  mods: SitemapRecord[];
  posts: SitemapRecord[];
  guides: SitemapRecord[];
};

export const SITEMAP_FALLBACK_LASTMOD = "2026-11-25T00:00:00.000Z";
const SNAPSHOT_CACHE_TTL = 5 * 60 * 1000;
let snapshotRequest: Promise<SitemapSnapshot> | undefined;
let snapshotExpiresAt = 0;

function normalizeLastModified(entity: WordPressSitemapEntity) {
  const raw = entity.modified_gmt || entity.modified;
  if (!raw) return SITEMAP_FALLBACK_LASTMOD;
  const value = /(?:Z|[+-]\d\d:\d\d)$/.test(raw) ? raw : `${raw}Z`;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? SITEMAP_FALLBACK_LASTMOD : date.toISOString();
}

function normalizeRecords(entities: WordPressSitemapEntity[]) {
  const records = entities
    .filter((entity) => entity.slug && (!entity.status || entity.status === "publish"))
    .map((entity) => ({ slug: entity.slug, lastModified: normalizeLastModified(entity) }));
  return [...new Map(records.map((record) => [record.slug, record])).values()];
}

async function fetchAll<T>(endpoint: string): Promise<T[]> {
  const separator = endpoint.includes("?") ? "&" : "?";
  const first = await wordpressPaginatedRequest<T[]>(`${endpoint}${separator}per_page=100&page=1`);
  if (first.totalPages <= 1) return first.data;

  const remaining = await Promise.all(
    Array.from({ length: first.totalPages - 1 }, (_, index) =>
      wordpressRequest<T[]>(`${endpoint}${separator}per_page=100&page=${index + 2}`),
    ),
  );
  return [first.data, ...remaining].flat();
}

async function loadSitemapSnapshot(): Promise<SitemapSnapshot> {
  const fields = "_fields=slug,modified,modified_gmt,status";
  const [cards, duelists, mods, posts, categories] = await Promise.all([
    fetchAll<WordPressSitemapEntity>(`wp/v2/fm_carta?status=publish&${fields}`),
    fetchAll<WordPressSitemapEntity>(`wp/v2/fm_personagem?status=publish&${fields}`),
    fetchAll<WordPressSitemapEntity>(`wp/v2/fm_mod?status=publish&${fields}`),
    fetchAll<WordPressSitemapPost>(`wp/v2/posts?status=publish&_fields=slug,modified,modified_gmt,status,categories`),
    fetchAll<WordPressCategory>("wp/v2/categories?_fields=id,slug"),
  ]);

  const guideCategoryIds = new Set(
    categories.filter((category) => category.slug === "guia" || category.slug === "guias").map((category) => category.id),
  );
  const guidePosts = posts.filter((post) => post.categories?.some((categoryId) => guideCategoryIds.has(categoryId)));
  const blogPosts = posts.filter((post) => !post.categories?.some((categoryId) => guideCategoryIds.has(categoryId)));

  return {
    cards: normalizeRecords(cards),
    duelists: normalizeRecords(duelists),
    mods: normalizeRecords(mods),
    posts: normalizeRecords(blogPosts),
    guides: normalizeRecords(guidePosts),
  };
}

export async function getSitemapSnapshot(): Promise<SitemapSnapshot> {
  if (!snapshotRequest || Date.now() >= snapshotExpiresAt) {
    snapshotRequest = loadSitemapSnapshot().catch((error) => {
      snapshotRequest = undefined;
      snapshotExpiresAt = 0;
      throw error;
    });
    snapshotExpiresAt = Date.now() + SNAPSHOT_CACHE_TTL;
  }
  return snapshotRequest;
}

export function latestLastModified(records: SitemapRecord[], fallback = SITEMAP_FALLBACK_LASTMOD) {
  return records.reduce((latest, record) => record.lastModified > latest ? record.lastModified : latest, fallback);
}

export function sitemapLocation(path: string) {
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}

function escapeXml(value: string) {
  return value.replace(/[<>&"']/g, (character) => ({
    "<": "&lt;",
    ">": "&gt;",
    "&": "&amp;",
    '"': "&quot;",
    "'": "&apos;",
  })[character] || character);
}

export function urlSetXml(entries: Array<{ location: string; lastModified: string }>) {
  const urls = entries.map((entry) =>
    `  <url><loc>${escapeXml(entry.location)}</loc><lastmod>${escapeXml(entry.lastModified)}</lastmod></url>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function sitemapIndexXml(entries: Array<{ location: string; lastModified: string }>) {
  const sitemaps = entries.map((entry) =>
    `  <sitemap><loc>${escapeXml(entry.location)}</loc><lastmod>${escapeXml(entry.lastModified)}</lastmod></sitemap>`,
  ).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemaps}\n</sitemapindex>\n`;
}

export function sitemapResponse(xml: string) {
  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
