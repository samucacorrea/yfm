import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render(path = "/", origin = "http://localhost") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${origin}-${path}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request(new URL(path, origin), { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("serves the root llms.txt asset as UTF-8 plain text", async () => {
  const response = await render("/llms.txt");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/plain; charset=utf-8");
  const body = await response.text();
  assert.match(body, /^# Yu-Gi-Oh! Forbidden Memories\n\n> /);
  for (const path of ["cartas.md", "drops.md", "passwords.md", "guias.md"]) {
    assert.match(body, new RegExp(`https://yugiohforbiddenmemories\\.com/${path}`));
  }
  assert.match(body, /## Optional/);
});

test("redirects legacy domains to the canonical .com host with path and query intact", async () => {
  for (const host of [
    "yugiohforbiddenmemories.com.br",
    "www.yugiohforbiddenmemories.com.br",
    "www.yugiohforbiddenmemories.com",
  ]) {
    const response = await render("/cartas/dark-magician/?utm_source=legacy", `https://${host}`);
    assert.equal(response.status, 301);
    assert.equal(
      response.headers.get("location"),
      "https://yugiohforbiddenmemories.com/cartas/dark-magician/?utm_source=legacy",
    );
  }
});

test("returns a real 404 for every invalid dynamic route", async () => {
  for (const path of [
    "/cartas/xpto-nao-existe-123/",
    "/cartas/tipo/xpto-nao-existe-123/",
    "/drops/page/",
    "/drops/heishin/xpto-nao-existe-123/",
    "/mods/xpto-nao-existe-123/",
    "/blog/xpto-nao-existe-123/",
    "/guias/xpto-nao-existe-123/",
    "/passwords/xpto-nao-existe-123/",
  ]) {
    const response = await render(path);
    assert.equal(response.status, 404, `${path} must return HTTP 404`);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  }
});

test("generates complete WordPress-backed sitemaps with lastmod", async () => {
  const originalFetch = globalThis.fetch;
  const headers = { "x-wp-total": "2", "x-wp-totalpages": "1" };
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/wp-json/wp/v2/fm_carta?")) return Response.json([
      { slug: "alpha-card", modified_gmt: "2026-11-20T10:00:00", status: "publish" },
      { slug: "beta-card", modified_gmt: "2026-11-21T10:00:00", status: "publish" },
    ], { headers });
    if (url.includes("/wp-json/wp/v2/fm_personagem?")) return Response.json([
      { slug: "alpha-duelist", modified_gmt: "2026-11-19T10:00:00", status: "publish" },
      { slug: "beta-duelist", modified_gmt: "2026-11-20T10:00:00", status: "publish" },
    ], { headers });
    if (url.includes("/wp-json/wp/v2/fm_mod?")) return Response.json([
      { slug: "alpha-mod", modified_gmt: "2026-11-18T10:00:00", status: "publish" },
    ], { headers: { "x-wp-total": "1", "x-wp-totalpages": "1" } });
    if (url.includes("/wp-json/wp/v2/posts?")) return Response.json([
      { slug: "alpha-guide", modified_gmt: "2026-11-22T10:00:00", status: "publish", categories: [39] },
      { slug: "alpha-post", modified_gmt: "2026-11-23T10:00:00", status: "publish", categories: [35] },
    ], { headers });
    if (url.includes("/wp-json/wp/v2/categories?")) return Response.json([
      { id: 39, slug: "guias" },
      { id: 35, slug: "produtos" },
    ], { headers });
    return originalFetch(input, init);
  };

  try {
    const expectations = [
      ["/sitemap-pages.xml", 7, ["/cartas/", "/passwords/", "/drops/", "/mods/", "/blog/", "/guias/"]],
      ["/sitemap-cartas.xml", 2, ["/cartas/alpha-card/", "/cartas/beta-card/"]],
      ["/sitemap-drops.xml", 8, ["/drops/alpha-duelist/", "/drops/alpha-duelist/s-pow/", "/drops/beta-duelist/b-c-d/"]],
      ["/sitemap-mods.xml", 1, ["/mods/alpha-mod/"]],
      ["/sitemap-blog.xml", 1, ["/blog/alpha-post/"]],
      ["/sitemap-guias.xml", 1, ["/guias/alpha-guide/"]],
    ];

    for (const [path, expectedUrls, expectedLocations] of expectations) {
      const response = await render(path);
      const xml = await response.text();
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("content-type"), "application/xml; charset=utf-8");
      assert.equal((xml.match(/<url>/g) || []).length, expectedUrls);
      assert.equal((xml.match(/<lastmod>/g) || []).length, expectedUrls);
      for (const location of expectedLocations) assert.match(xml, new RegExp(location.replaceAll("/", "\\/")));
      assert.doesNotMatch(xml, /cartas-mais-raras|mod-15-drop-x15|exodia-the-forbidden-one/);
    }

    const indexResponse = await render("/sitemap.xml");
    const indexXml = await indexResponse.text();
    assert.equal(indexResponse.status, 200);
    assert.equal((indexXml.match(/<sitemap>/g) || []).length, 6);
    assert.equal((indexXml.match(/<lastmod>/g) || []).length, 6);
    assert.match(indexXml, /sitemap-guias\.xml/);
    assert.match(indexXml, /sitemap-pages\.xml/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("publishes self-referencing canonicals on indexable pages", async () => {
  for (const [path, canonical] of [
    ["/", "https://yugiohforbiddenmemories.com/"],
    ["/cartas/", "https://yugiohforbiddenmemories.com/cartas/"],
    ["/cartas/tipo/dragao/", "https://yugiohforbiddenmemories.com/cartas/tipo/dragao/"],
    ["/cartas/dark-magician/", "https://yugiohforbiddenmemories.com/cartas/dark-magician/"],
    ["/drops/", "https://yugiohforbiddenmemories.com/drops/"],
    ["/drops/heishin/", "https://yugiohforbiddenmemories.com/drops/heishin/"],
    ["/drops/heishin/s-pow/", "https://yugiohforbiddenmemories.com/drops/heishin/s-pow/"],
    ["/mods/", "https://yugiohforbiddenmemories.com/mods/"],
    ["/passwords/", "https://yugiohforbiddenmemories.com/passwords/"],
    ["/passwords/dragon/", "https://yugiohforbiddenmemories.com/passwords/dragao/"],
    ["/guias/", "https://yugiohforbiddenmemories.com/guias/"],
    ["/blog/", "https://yugiohforbiddenmemories.com/blog/"],
  ]) {
    const response = await render(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, new RegExp(`<link rel="canonical" href="${canonical}"`));
    assert.doesNotMatch(html, /yugiohforbiddenmemories\.com\.br/i);
  }
});

test("publishes clean Markdown alternatives for the primary pages", async () => {
  for (const [path, heading, canonical] of [
    ["/cartas.md", "# Catálogo de cartas", "/cartas/"],
    ["/drops.md", "# Drops de", "/drops/"],
    ["/passwords.md", "# Passwords de", "/passwords/"],
    ["/guias.md", "# Guias de", "/guias/"],
  ]) {
    const response = await render(path);
    const markdown = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/markdown; charset=utf-8$/i);
    assert.match(response.headers.get("link") ?? "", new RegExp(`<https://yugiohforbiddenmemories\\.com${canonical}>; rel="canonical"`));
    assert.match(markdown, new RegExp(heading));
    assert.doesNotMatch(markdown, /<(?:html|head|body|main|nav)\b/i);
  }
});

test("advertises Markdown alternatives from the primary HTML pages", async () => {
  for (const path of ["cartas", "drops", "passwords", "guias"]) {
    const response = await render(`/${path}/`);
    const html = await response.text();
    assert.match(html, new RegExp(`<link rel="alternate" href="https://yugiohforbiddenmemories\\.com/${path}\\.md" type="text/markdown"`));
  }
});

test("renders the Yu-Gi-Oh! Forbidden Memories home with its primary discovery paths", async () => {
  const response = await render("/");
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /<title>Yu-Gi-Oh! Forbidden Memories \(PS1\): Cartas, Fusões, Drops e Guias<\/title>/i);
  assert.match(html, /name="description" content="Yu-Gi-Oh! Forbidden Memories \(PS1\) em português:/i);
  assert.equal((html.match(/<h1\b/gi) || []).length, 1);
  assert.match(html, /<h1>Yu-Gi-Oh! Forbidden Memories<br\/><span>cartas, fusões, drops e passwords<\/span><\/h1>/i);
  const intro = html.match(/<section class="home-intro"[\s\S]*?<\/section>/i)?.[0] || "";
  const introWordCount = intro.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().split(" ").filter(Boolean).length;
  assert.ok(introWordCount >= 150 && introWordCount <= 300, `intro has ${introWordCount} words`);
  assert.match(html, /O que é Yu-Gi-Oh! Forbidden Memories\?/i);
  assert.match(html, /Como fazer fusões em Yu-Gi-Oh! Forbidden Memories\?/i);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /action="\/cartas\/"/);
  assert.match(html, /<meta name="theme-color" content="#08080A"/i);
  assert.match(html, /<link rel="shortcut icon" href="\/favicon\.ico"/i);
  assert.match(html, /<link rel="icon" href="\/favicon\.ico" type="image\/x-icon"/i);
  assert.match(html, /<link rel="icon" href="\/favicon-32x32\.png" type="image\/png" sizes="32x32"/i);
  assert.match(html, /<link rel="icon" href="\/favicon-16x16\.png" type="image\/png" sizes="16x16"/i);
  assert.match(html, /<link rel="apple-touch-icon" href="\/apple-touch-icon\.png" type="image\/png" sizes="180x180"/i);
  assert.match(html, /srcSet="\/bg-480\.webp 480w, \/bg-768\.webp 768w, \/bg-1200\.webp 1200w, \/bg\.webp 1717w"/i);
  assert.match(html, /sizes="100vw"/i);
  assert.match(html, /id="google-fonts-stylesheet" rel="preload" as="style"/i);
  assert.doesNotMatch(html, /id="google-fonts-stylesheet" rel="stylesheet"/i);
  assert.match(html, /O que você/);
  assert.match(html, /Mais <span>buscados/);
  assert.match(html, /Explorar <span>mais/);
  assert.doesNotMatch(html, /Espaço publicitário · Fase 2/);
  assert.match(html, /Ver todos os posts/);
  assert.match(html, /class="mobile-menu"/);
  assert.match(html, /aria-label="Menu de navegação"/);
  assert.match(html, /class="mobile-menu-featured"[\s\S]*href="\/passwords\/"[\s\S]*href="\/mods\/"/);
  for (const href of [
    "/cartas/dark-magician/",
    "/cartas/blue-eyes-white-dragon/",
    "/cartas/meteor-b-dragon/",
    "/cartas/red-eyes-b-dragon/",
    "/cartas/exodia-the-forbidden/",
    "/cartas/megamorph/",
  ]) assert.match(html, new RegExp(`href="${href}"`));
  assert.doesNotMatch(html, /href="\/cartas\/(?:red-eyes-black-dragon|exodia-the-forbidden-one)\//);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("uses canonical WordPress character links", async () => {
  const response = await render("/drops/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /href="\/drops\/weevil-underwood\/"/);
  assert.doesNotMatch(html, /href="\/drops\/weevil\/"/);
  assert.match(html, /RESPOSTA R.PIDA/i);
  assert.match(html, /class="drop-featured-grid"/);
  assert.match(html, /class="drop-card-preview"/);
  assert.match(html, /<dd>[1-9]\d*<\/dd><\/div><div><dt>Rela(?:Ã§Ãµ|çõ)es de drop<\/dt><dd>[1-9]\d*<\/dd>/);
  assert.match(html, /<table>/);
  assert.match(html, /"@type":"Dataset"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"BreadcrumbList"/);
});

for (const path of ["/cartas/", "/cartas/tipo/dragao/", "/drops/", "/drops/heishin/", "/mods/", "/passwords/", "/guias/", "/blog/"]) {
  test(`renders ${path}`, async () => {
    const response = await render(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  });
}

const portalRoutes = [
  ["/drops/seto-3rd/", /<h1>Seto 3rd<\/h1>/i, /"@type":"FAQPage"/],
  ["/drops/heishin/s-pow/", /<h1>Heishin<\/h1>/i, /"@type":"ItemList"/],
  ["/passwords/dragon/", /Passwords de cartas.*Drag/i, /"@type":"ItemList"/],
];

for (const [path, contentPattern, schemaPattern] of portalRoutes) {
  test(`renders complete portal content and schema for ${path}`, async () => {
    const response = await render(path);
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.match(html, contentPattern);
    assert.match(html, /application\/ld\+json/);
    assert.match(html, schemaPattern);
    assert.match(html, /class="(?:portal-page|fm-wrap fm-duelist-page)"/);
  });
}

test("does not inject local fallback posts, guides or mods", async () => {
  for (const path of ["/blog/", "/guias/", "/mods/"]) {
    const response = await render(path);
    const html = await response.text();
    assert.doesNotMatch(html, /cartas-mais-raras|como-conseguir-s-pow|mod-15-drop-x15/i);
  }
});

test("renders the responsive WordPress post layout with navigation and related content", async () => {
  const originalFetch = globalThis.fetch;
  const currentPost = {
    id: 201,
    slug: "como-jogar",
    date: "2026-09-12T12:00:00",
    modified: "2026-09-13T12:00:00",
    title: { rendered: "Como jogar Yu-Gi-Oh! Forbidden Memories no celular" },
    excerpt: { rendered: "<p>Aprenda passo a passo com os melhores emuladores.</p>" },
    content: { rendered: "<h2>Introdução</h2><p>Conteúdo introdutório do guia.</p><h2>O que você vai precisar</h2><p>Separe o jogo e um emulador.</p><h3>Emulador recomendado</h3><p>Configure os controles.</p>" },
    link: "https://wp.yugifbm.com/como-jogar/",
    _embedded: {
      "wp:featuredmedia": [{ source_url: "https://wp.yugifbm.com/celular.webp", alt_text: "Jogo no celular" }],
      "wp:term": [
        [{ id: 1, name: "Blog", slug: "blog", taxonomy: "category" }],
        [{ id: 2, name: "Mobile", slug: "mobile", taxonomy: "post_tag" }],
      ],
      author: [{ name: "ZaniLab" }],
    },
  };
  const relatedPost = {
    ...currentPost,
    id: 202,
    slug: "melhores-fusoes",
    title: { rendered: "Melhores fusões do jogo" },
    excerpt: { rendered: "<p>Veja as melhores combinações.</p>" },
    link: "https://wp.yugifbm.com/melhores-fusoes/",
  };

  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/wp-json/wp/v2/posts?slug=como-jogar")) return Response.json([currentPost]);
    if (url.includes("/wp-json/wp/v2/posts?per_page=8")) return Response.json([currentPost, relatedPost]);
    return originalFetch(input, init);
  };

  try {
    const response = await render("/blog/como-jogar/");
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /class="blog-post-page"/);
    assert.match(html, /class="blog-post-shell blog-post-layout"/);
    assert.match(html, /<h1>Como jogar Yu-Gi-Oh! Forbidden Memories no celular<\/h1>/);
    assert.match(html, /href="#introducao"/);
    assert.match(html, /<h2 id="introducao">Introdução<\/h2>/);
    assert.match(html, /class="blog-post-left"/);
    assert.match(html, /class="blog-post-right"/);
    assert.match(html, /Posts relacionados/);
    assert.match(html, /href="\/blog\/melhores-fusoes\/"/);
    assert.match(html, /Mobile/);
    assert.match(html, /min de leitura/);
    assert.match(html, /"@type":"BlogPosting"/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renders the semantic character drop table with card links, types and rates", async () => {
  const response = await render("/drops/heishin/s-pow/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /class="fm-table"/);
  assert.match(html, /class="drop-visual-grid"/);
  assert.match(html, /class="drop-card-stats"/);
  assert.match(html, /class="drop-card-tags"/);
  assert.match(html, /<th scope="col">Carta<\/th>/);
  assert.match(html, /<th scope="col">Tipo<\/th>/);
  assert.match(html, /class="fm-drop-rate"/);
  assert.match(html, /href="\/cartas\/meteor-b-dragon\/"/);
});

test("renders server-side pool tabs and marks the selected character pool", async () => {
  const response = await render("/drops/heishin/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /class="fm-pooltabs shell"/);
  assert.match(html, /href="\/drops\/heishin\/s-pow\/"/);
  assert.match(html, /href="\/drops\/heishin\/s-tec\/"/);
  assert.match(html, /href="\/drops\/heishin\/b-c-d\/"/);
  const poolResponse = await render("/drops/heishin/s-pow/");
  const poolHtml = await poolResponse.text();
  assert.match(poolHtml, /class="is-active" href="\/drops\/heishin\/s-pow\/"/);
  assert.doesNotMatch(poolHtml, /href="\/cartas\/dark-magician\/"/);
});

test("renders character drop search and card type filter", async () => {
  const response = await render("/drops/heishin/");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /placeholder="Nome, ID, tipo ou atributo\.\.\."/);
  assert.match(html, />Todos os tipos</);
  assert.match(html, /class="drop-filter-panel fm-inline-drop-filter"/);
});

test("renders the visual password catalog with answer-first content and complete schemas", async () => {
  const response = await render("/passwords/");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /class="password-answer-box"/);
  assert.match(html, /<title>Passwords Yu-Gi-Oh! Forbidden Memories: todos os c.digos/);
  assert.match(html, /property="og:title" content="Passwords Yu-Gi-Oh! Forbidden Memories: todos os c.digos"/);
  assert.match(html, /property="og:url" content="https:\/\/yugiohforbiddenmemories\.com\/passwords\/"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /Todos os passwords de Yu-Gi-Oh! Forbidden Memories \(PS1\).*Atualizado em 2026/);
  assert.match(html, /Passwords mais buscados/);
  assert.match(html, /class="password-visual-grid"/);
  assert.match(html, /class="password-visual-card"/);
  assert.match(html, /Nome, ID, password ou atributo/);
  assert.match(html, /name="tipo"/);
  assert.match(html, /Maior custo em estrelas/);
  assert.match(html, /Somente compráveis/);
  assert.match(html, /Guia completo de passwords/);
  assert.match(html, /Qual o password de estrelas infinitas/);
  assert.match(html, /Por que são .* passwords e não .* cartas/);
  assert.match(html, /O que significa custo de 999\.999 estrelas/);
  assert.match(html, /Quais as melhores cartas baratas/);
  assert.match(html, /class="password-faq-list"/);
  assert.match(html, /"@type":"CollectionPage"/);
  assert.match(html, /"@type":"Dataset"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"@type":"HowTo"/);
  assert.match(html, /"dateModified":"2026-09-27"/);
  assert.match(html, /"author":\{"@type":"Person","name":"Samuel"/);
  assert.match(html, /"publisher":\{"@type":"Organization"/);
  assert.match(html, /"creator":\{"@type":"Organization","name":"Yu-Gi-Oh! Forbidden Memories"/);
  assert.match(html, /"license":"https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/"/);
  assert.equal((html.match(/<h1[ >]/g) || []).length, 1);
  assert.doesNotMatch(html, /GUIA COMPLETO · SEO · AEO · GEO|CONTEÚDO SEO · AEO · GEO/);
  assert.doesNotMatch(html, /<h2><a href="\/cartas\//);

  const schemaMatch = html.match(/<script type="application\/ld\+json">([^]*?)<\/script>/);
  assert.ok(schemaMatch);
  const graph = JSON.parse(schemaMatch[1])["@graph"];
  const faqSchema = graph.find((item) => item["@type"] === "FAQPage");
  const faqSection = html.slice(html.indexOf('<section class="password-faq"'), html.indexOf('<script type="application/ld+json">'));
  const visibleAnswers = [...faqSection.matchAll(/<details[^>]*>[^]*?<p>([^]*?)<\/p>[^]*?<\/details>/g)]
    .map((match) => match[1].replace(/<[^>]+>/g, " ").replace(/<!--.*?-->/g, "").replace(/\s+/g, " ").trim());
  assert.equal(visibleAnswers.length, 8);
  assert.equal(faqSchema.mainEntity.length, 8);
  assert.deepEqual(visibleAnswers, faqSchema.mainEntity.map((item) => item.acceptedAnswer.text));
  for (const answer of visibleAnswers) {
    const wordCount = answer.split(/\s+/).length;
    assert.ok(wordCount >= 40 && wordCount <= 60, `FAQ answer has ${wordCount} words`);
  }
});

test("renders the accessible mobile navigation on every shared header", async () => {
  const response = await render("/");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /<details class="mobile-menu">/);
  assert.match(html, /<summary aria-label="Menu de navegação"><span aria-hidden="true" class="mobile-menu-icon"/);
  assert.match(html, /<nav class="mobile-menu-panel" aria-label="Navega(?:Ã§Ã£|çã)o mobile">/);
  assert.match(html, /class="mobile-menu-featured"[\s\S]*href="\/passwords\/"[\s\S]*href="\/mods\/"/);

  const cardResponse = await render("/cartas/red-eyes-b-dragon/");
  const cardHtml = await cardResponse.text();
  assert.equal(cardResponse.status, 200);
  assert.match(cardHtml, /class="exact-header"[\s\S]*<details class="mobile-menu">/);
  assert.match(cardHtml, /class="mobile-menu-featured"[\s\S]*href="\/passwords\/"[\s\S]*href="\/mods\/"/);
});

test("applies server-rendered password ordering", async () => {
  const response = await render("/passwords/?tipo=dragao&ordem=atk-desc");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /<option value="dragao" selected="">Dragon/);
  assert.match(html, /<option value="atk-desc" selected="">Maior ATK<\/option>/);
  const catalog = html.slice(html.indexOf('<div class="password-catalog-heading">'), html.indexOf('<article class="password-guide'));
  assert.ok(catalog.indexOf('href="/cartas/meteor-b-dragon/"') < catalog.indexOf('href="/cartas/blue-eyes-white-dragon/"'));
  assert.doesNotMatch(catalog, /href="\/cartas\/dark-magician\/"/);
});

test("keeps filtered password URLs canonical to the clean catalog", async () => {
  const response = await render("/passwords/?ordem=custo-asc&compraveis=1");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /rel="canonical" href="https:\/\/yugiohforbiddenmemories\.com\/passwords\/"/);
  assert.match(html, /name="compraveis" checked="" value="1"/);
});

test("renders visual type-specific password pages with a canonical URL", async () => {
  const response = await render("/passwords/dragon/");
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /class="password-visual-grid"/);
  assert.match(html, /class="password-metrics"/);
  assert.match(html, /rel="canonical" href="https:\/\/yugiohforbiddenmemories\.com\/passwords\/dragao\/"/);
  assert.match(html, /"@type":"Dataset"/);
  assert.match(html, /"@type":"FAQPage"/);
});

test("renders card detail metadata and answer-first content", async () => {
  const response = await render("/cartas/blue-eyes-white-dragon/");
  assert.equal(response.status, 200);
  const html = await response.text();
  assert.match(html, /<title>Blue-Eyes White Dragon: drops, password e stats \| Yu-Gi-Oh! Forbidden Memories<\/title>/i);
  assert.match(html, /Resposta rápida/i);
  assert.match(html, /89631139/);
  assert.match(html, /Quem <span>dropa/);
  assert.match(html, /href="\/drops\/seto-3rd\/"/);
  assert.match(html, /href="\/drops\/nitemare\/"/);
  assert.match(html, /class="cardtop"/);
  assert.match(html, /class="tabs"/);
  assert.match(html, /class="pwblock"/);
  assert.match(html, /class="pricegrid"/);
  assert.match(html, /class="detwrap"/);
  assert.match(html, /class="seo-guide"/);
  assert.match(html, /Guia completo: como conseguir/);
  assert.match(html, /<table>/);
  assert.match(html, /"@type":"Thing"/);
  assert.match(html, /"@type":"Dataset"/);
  assert.match(html, /"@type":"FAQPage"/);
  assert.match(html, /"name":"Início","item":"https:\/\/yugiohforbiddenmemories\.com\/"/);
  assert.match(html, /"name":"Cartas","item":"https:\/\/yugiohforbiddenmemories\.com\/cartas\/"/);
  assert.match(html, /"creator":\{"@type":"Organization","name":"Yu-Gi-Oh! Forbidden Memories"/);
  assert.match(html, /"license":"https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/"/);
  assert.match(html, /"hasPart":\["https:\/\/yugiohforbiddenmemories\.com\/cartas\/blue-eyes-white-dragon\/#drop-1"/);
  assert.doesNotMatch(html, /"@type":"DataFeedItem"/);
  assert.match(html, /"@id":"https:\/\/yugiohforbiddenmemories\.com\/cartas\/blue-eyes-white-dragon\/#faq"/);
  assert.match(html, /id="drop-1"/);
  assert.ok(html.indexOf('id="precos"') < html.indexOf("seo-guide"));
  assert.ok(html.indexOf("seo-guide") < html.indexOf("faq-exact"));
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /property="og:image"/);
  assert.match(html, /name="twitter:image"/);
  assert.match(html, /\/cards\/blue-eyes-white-dragon\.png/);
});

test("uses the supplied card artwork across visual card surfaces", async () => {
  const response = await render("/");
  assert.equal(response.status, 200);
  const html = await response.text();
  for (const image of [
    "blue-eyes-white-dragon.png",
    "dark-magician.jpg",
    "meteor-b-dragon.png",
    "red-eyes-black-dragon.jpg",
    "exodia-the-forbidden-one.jpg",
    "megamorph.png",
  ]) assert.match(html, new RegExp(`/cards/${image.replace(".", "\\.")}`));
});

test("filters the card catalog by visual monster type and special category", async () => {
  const dragonResponse = await render("/cartas/?tipo=tipo-dragao");
  const dragonHtml = await dragonResponse.text();
  assert.equal(dragonResponse.status, 200);
  assert.match(dragonHtml, /data-analytics-content-id="tipo-dragao"/);
  assert.match(dragonHtml, /class="card-filter-option is-active"[^>]*href="\/cartas\/\?tipo=tipo-dragao"/);
  assert.match(dragonHtml, /data-search-results-count="32"/);

  const trapResponse = await render("/cartas/?tipo=categoria-armadilha");
  const trapHtml = await trapResponse.text();
  assert.equal(trapResponse.status, 200);
  assert.match(trapHtml, /data-analytics-content-id="categoria-armadilha"/);
  assert.match(trapHtml, /data-search-results-count="10"/);
});

test("loads Google Tag Manager globally only when a valid GTM_ID is configured", async () => {
  const previousGtmId = process.env.GTM_ID;
  process.env.GTM_ID = "GTM-TEST123";

  try {
    const response = await render("/guias/");
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /id="google-tag-manager"/);
    assert.match(html, /googletagmanager\.com\/gtm\.js/);
    assert.match(html, /googletagmanager\.com\/ns\.html\?id=GTM-TEST123/);
    assert.match(html, /view_search_results/);
    assert.match(html, /search_term/);
    assert.match(html, /yfm:analytics/);
  } finally {
    if (previousGtmId === undefined) delete process.env.GTM_ID;
    else process.env.GTM_ID = previousGtmId;
  }
});

test("renders a responsive affiliate campaign without blocking the page when YFM Ads responds", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/wp-json/yfm-ads/v1/campaign")) return Response.json({
      id: 77,
      campaign_id: "yfm-77",
      campaign_name: "Controle retro",
      advertiser: "Loja de teste",
      placement: "passwords_inline",
      format: "billboard",
      destination_url: "https://example.com/produto?ref=yfm",
      disclosure: "Link de afiliado",
      creatives: {
        desktop: { type: "image", url: "https://cdn.example.com/banner.webp", width: 1200, height: 300, mime_type: "image/webp", alt: "Controle retro para PlayStation" },
        mobile: { type: "image", url: "https://cdn.example.com/banner-mobile.webp", width: 600, height: 100, mime_type: "image/webp", alt: "Controle retro para PlayStation" },
      },
    });
    return originalFetch(input, init);
  };

  try {
    const response = await render("/passwords/");
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /data-ad-placement="passwords_inline"/);
    assert.match(html, /data-promotion-id="yfm-77"/);
    assert.match(html, /rel="sponsored noopener noreferrer"/);
    assert.match(html, /srcSet="https:\/\/cdn\.example\.com\/banner-mobile\.webp"/);
    assert.match(html, />Link de afiliado</);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renders the cards campaign after the filters and before the first card", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/wp-json/yfm-ads/v1/campaign")) return Response.json({
      id: 78,
      campaign_id: "yfm-78",
      campaign_name: "Banner do catalogo",
      advertiser: "Loja de teste",
      placement: "cards_inline",
      format: "billboard",
      destination_url: "https://example.com/cartas?ref=yfm",
      disclosure: "Link de afiliado",
      creatives: {
        desktop: { type: "image", url: "https://cdn.example.com/cartas.webp", width: 1200, height: 300, mime_type: "image/webp", alt: "Produtos de Yu-Gi-Oh!" },
      },
    });
    return originalFetch(input, init);
  };

  try {
    const response = await render("/cartas/");
    const html = await response.text();
    assert.equal(response.status, 200);
    const filtersIndex = html.indexOf("card-filter-carousel");
    const adIndex = html.indexOf('data-ad-placement="cards_inline"');
    assert.ok(filtersIndex >= 0, "card filters are rendered");
    assert.ok(adIndex > filtersIndex, "campaign is rendered after the card filters");

    const source = await readFile(new URL("../app/cartas/page.tsx", import.meta.url), "utf8");
    const slotIndex = source.indexOf('placement="cards_inline"');
    const gridIndex = source.indexOf('className="catalog-grid"');
    assert.ok(slotIndex >= 0 && gridIndex > slotIndex, "campaign slot precedes the card grid in the component tree");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("renders the WordPress mod API fields in the card-aligned detail layout", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes("/wp-json/fm/v1/mod/")) return Response.json({
      id: 1548,
      nome: "Yugioh Forbidem Memories &#8211; Mod 15 DROP 15x",
      slug: "yugioh-forbidem-memories-mod-15-drop-15x",
      versao: "1.0",
      autor: "Comunidade / ferramenta Drop More Cards",
      drop_multiplier: "15",
      tags: ["Drop Multiplier", "mod 15"],
      imagem: "https://wp.yugifbm.com/mod-15.webp",
      link_download: "https://example.com/download",
      changelog: "<h3>O que é o mod</h3><p>Conteúdo completo do mod.</p>",
      faq: [["O que é o mod?", "É uma modificação do jogo."]],
    });
    return originalFetch(input, init);
  };

  try {
    const response = await render("/mods/yugioh-forbidem-memories-mod-15-drop-15x/");
    const html = await response.text();
    assert.equal(response.status, 200);
    assert.match(html, /class="modtop"/);
    assert.match(html, /Yugioh Forbidem Memories/);
    assert.match(html, /Comunidade \/ ferramenta/);
    assert.match(html, />15x</);
    assert.match(html, /id="guia"/);
    assert.match(html, /id="download"/);
    assert.match(html, /id="faq"/);
    assert.match(html, /"@type":"SoftwareApplication"/);
    assert.match(html, /"@type":"FAQPage"/);
    assert.match(html, /data-analytics-event="mod_download_click"/);
    assert.match(html, /data-analytics-content-id="yugioh-forbidem-memories-mod-15-drop-15x"/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
