// Build step for the public site (Vite plugin). After `vite build` it adds, next
// to the single-page app in build/:
//
//   blog/<slug>/index.html   the app shell with THIS post's title, description,
//                            Open Graph / Twitter tags and JSON-LD in <head>.
//                            Link unfurlers (Slack, KakaoTalk, iMessage, X ...)
//                            do not run JavaScript, and an unknown path used to
//                            be answered with 404.html; now they get a real page.
//   index.html               the home page, plus structured data and <noscript>
//   404.html                 the app shell for unknown addresses (GitHub Pages
//                            serves it), without the home page's canonical
//                            link and structured data
//   feed.xml                 RSS 2.0, newest first, full text for Markdown posts
//   sitemap.xml              home page + posts
//   search-index.json        title / excerpt / tags / plain text, for the search
//                            box in the Writing section
//
// The posts are read from src/blog/posts/*.md|mdx (front matter as the pages read
// it, plugins/post-frontmatter.js). Drafts (`draft: true`) and files
// starting with "_" are left out, exactly like the site does. The build stops when
// a post's front matter has a mistake (tools/check-posts.js).
import fs from "node:fs";
import path from "node:path";
import rehypeKatex from "rehype-katex";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {toString} from "mdast-util-to-string";
import {unified} from "unified";
import rehypeBodyHeadings from "../plugins/rehype-body-headings.js";
import rehypeFigure from "../plugins/rehype-figure.js";
import {hasMath, readPost} from "../plugins/post-frontmatter.js";
import {ARTICLE_SIZES} from "../plugins/rehype-picture.js";
import rehypeSafeUrls from "../plugins/rehype-safe-urls.js";
import rehypeTableScroll from "../plugins/rehype-table-scroll.js";
import {
  katexMacros,
  remarkMathEnvironments,
  wrapRawEnvironments
} from "../plugins/math-env.js";
import remarkCallouts from "../plugins/remark-callouts.js";
import {postMeta} from "../src/blog/postMeta.js";
import {isPaperReview, pageTitle, shareTitle} from "../src/blog/postTitle.js";
import {srcSet} from "./blog-images.js";
import {assertPosts} from "./check-posts.js";
import {homeJsonLd, personId} from "./structured-data.js";

const slugOf = file => file.replace(/\.mdx?$/, "");

/** @returns {Array<{slug, ext, title, date, excerpt, tags, cover, paperReview, body}>} newest first */
// `redirect_from: [old-slug, ...]` in a post's front matter: earlier addresses of
// the post (the editor adds the old one when a post's link is changed). Anything
// that could not be a single path segment is ignored.
export function cleanRedirects(value) {
  const list = Array.isArray(value) ? value : value ? [value] : [];
  return [
    ...new Set(
      list
        .map(v => String(v).trim())
        .filter(
          v => v && v !== "." && v !== ".." && !/[\\/?#\u0000-\u001f]/.test(v)
        )
    )
  ];
}

export function readPosts(dir) {
  if (!fs.existsSync(dir)) return [];
  const posts = [];
  for (const file of fs.readdirSync(dir).sort()) {
    if (!/\.mdx?$/.test(file) || file.startsWith("_")) continue;
    try {
      const {data, body} = readPost(
        fs.readFileSync(path.join(dir, file), "utf8")
      );
      const {draft, ...meta} = postMeta(data, slugOf(file));
      if (draft) continue;
      posts.push({
        slug: slugOf(file),
        ext: file.endsWith(".mdx") ? ".mdx" : ".md",
        ...meta,
        paperReview: isPaperReview(body),
        redirectFrom: cleanRedirects(data.redirect_from),
        body
      });
    } catch (err) {
      console.warn(`[site-feeds] skipped ${file}: ${err.message}`);
    }
  }
  return posts.sort(
    (a, b) =>
      new Date(b.date || 0) - new Date(a.date || 0) ||
      a.slug.localeCompare(b.slug)
  );
}

// ---- redirect pages for renamed posts --------------------------------------------

/** A tiny static page at a post's former address that sends the visitor (and
 *  search engines, through the canonical link) to the current one. GitHub Pages
 *  cannot send real 301s, but it serves any <slug>/index.html we write. */
export function redirectPage(post, {siteUrl}) {
  const target = `/blog/${encodeURIComponent(post.slug)}/`;
  const abs = siteUrl + target;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Redirecting…</title>
<meta name="robots" content="noindex" />
<link rel="canonical" href="${esc(abs)}" />
<meta http-equiv="refresh" content="0; url=${esc(target)}" />
<script>location.replace(${JSON.stringify(target).replace(
    /</g,
    "\\u003c"
  )});</script>
</head>
<body>
<p>This post moved to <a href="${esc(target)}">${esc(abs)}</a>.</p>
</body>
</html>
`;
}

/** Former addresses -> the page to write for each. A real post's own address
 *  always wins, and when two posts claim the same old address the newer post
 *  (the list is newest first) keeps it. */
export function redirectPages(posts) {
  const taken = new Set(posts.map(p => p.slug));
  const out = new Map();
  for (const post of posts) {
    for (const from of post.redirectFrom ?? []) {
      if (taken.has(from) || out.has(from)) continue;
      out.set(from, post);
    }
  }
  return out;
}

// ---- escaping ---------------------------------------------------------------------
const esc = s =>
  String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
const cdata = s =>
  `<![CDATA[${String(s).replace(/]]>/g, "]]]]><![CDATA[>")}]]>`;

export const absolute = (siteUrl, p) =>
  /^https?:\/\//i.test(p) ? p : siteUrl + (p.startsWith("/") ? p : "/" + p);
// With the trailing slash: GitHub Pages serves each post as a directory
// (blog/<slug>/index.html) and 301-redirects the slash-less address to it, so the
// slash form is the one canonical URL.
const postUrl = (siteUrl, slug) =>
  `${siteUrl}/blog/${encodeURIComponent(slug)}/`;
const rfc822 = date => {
  const d = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + "T12:00:00Z" : date
  );
  return Number.isNaN(d.getTime()) ? null : d.toUTCString();
};

// ---- plain text (description fallback, search) ------------------------------------
const textProcessor = unified().use(remarkParse).use(remarkMath).use(remarkGfm);

// Nodes whose children are blocks (or table cells): their texts are separate
// words, so they are joined with a space. mdast-util-to-string alone glues
// "Authors: X" + "Venue: Y" + "Introduction" into "Authors: XVenue: YIntroduction".
const BLOCK_PARENTS = new Set([
  "root",
  "blockquote",
  "list",
  "listItem",
  "table",
  "tableRow",
  "footnoteDefinition"
]);

function flatText(node) {
  if (node.type === "break") return " ";
  if (!node.children) return toString(node); // text, code, math, image alt ...
  return node.children
    .map(flatText)
    .join(BLOCK_PARENTS.has(node.type) ? " " : "");
}

function parseBody(markdown) {
  const body = String(markdown || "")
    .split("\n")
    .filter(line => !/^\s*(import|export)\s/.test(line)) // hand-written .mdx
    .join("\n");
  return textProcessor.parse(body);
}

const squash = text => text.replace(/\s+/g, " ").trim();

export function plainText(markdown) {
  return squash(flatText(parseBody(markdown)));
}

/** At most `max` characters, cut at a word boundary, with an ellipsis. */
export function clip(text, max = 200) {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return (
    (space > max * 0.6 ? cut.slice(0, space) : cut).replace(
      /[\s,.;:\u2013\u2014-]+$/,
      ""
    ) + "\u2026"
  );
}

/** A post's description: its excerpt, else the start of its prose (top-level
 *  paragraphs: not the Authors/Venue list, headings, code, tables or math). */
export function description(post) {
  if (post.excerpt) return post.excerpt;
  const tree = parseBody(post.body);
  const prose = squash(
    tree.children
      .filter(n => n.type === "paragraph")
      .map(flatText)
      .join(" ")
  );
  return clip(prose || squash(flatText(tree)));
}

// ---- per-post page ---------------------------------------------------------------
/** Share picture for pages without a cover (public/og-default.png). A string
 *  (just a path) is accepted too. */
export const DEFAULT_IMAGE = {
  src: "/og-default.png",
  width: 1200,
  height: 630,
  alt: "Corbin Kim, Wireless Communications Researcher at NC State University"
};
const CANONICAL = /[ \t]*<link\s+rel="canonical"[\s\S]*?\/>\n?/g;
const HEAD_TAGS = [
  /<title>[\s\S]*?<\/title>/g,
  /<meta\s+(?:name|property)="(?:title|description|og:[^"]*|twitter:[^"]*)"[\s\S]*?\/>/g,
  CANONICAL
];

/** JSON cannot contain "</script>": "<" is escaped. */
const jsonLdTag = data =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(
    /</g,
    "\\u003c"
  )}</script>`;

/** The home page with its structured data (WebSite + Person) in <head>. */
export function homePage(html, {siteUrl}) {
  const tag = jsonLdTag(homeJsonLd(siteUrl));
  return html.replace("</head>", () => `  ${tag}\n  </head>`);
}

/** The home page as 404.html: the same app, which then draws "Page not found",
 *  but an unknown address must not claim to be the home page. */
export function notFoundPage(home) {
  return home.replace(CANONICAL, "");
}

/** <link> hints that start fetching the files a post page needs before the
 *  app asks for them (the post body chunk, KaTeX's stylesheet): `.js` files get
 *  modulepreload, `.css` files a non-blocking preload. `crossorigin` matches
 *  the requests Vite's loader makes, so the browser reuses these downloads. */
export function preloadTags(files) {
  return [...new Set(files || [])].map(file =>
    file.endsWith(".css")
      ? `<link rel="preload" as="style" crossorigin href="${esc(file)}" />`
      : `<link rel="modulepreload" crossorigin href="${esc(file)}" />`
  );
}

/** <link> that starts fetching the cover's WebP copy (the largest thing on a
 *  post's first screen) before the app renders it; the browser picks the same
 *  width from `imagesrcset`/`imagesizes` as from the <picture> later. Browsers
 *  without WebP skip it (`type`). */
export function coverPreloadTag(srcSet, sizes = ARTICLE_SIZES) {
  if (!srcSet) return [];
  return [
    `<link rel="preload" as="image" type="image/webp" imagesrcset="${esc(
      srcSet
    )}" imagesizes="${esc(sizes)}" fetchpriority="high" />`
  ];
}

/** The built index.html with this post's metadata in <head>. `preload`: site
 *  paths of the files this post's page will load (see preloadTags). `cover`:
 *  the cover's {width, height, srcSet} from tools/blog-images.js, if known. */
export function postPage(
  shell,
  post,
  {siteUrl, siteName, defaultImage: defaultOption, preload = [], cover = null}
) {
  const defaultImage =
    typeof defaultOption === "string"
      ? {src: defaultOption}
      : defaultOption || DEFAULT_IMAGE;
  let html = shell;
  for (const re of HEAD_TAGS) html = html.replace(re, "");
  const url = postUrl(siteUrl, post.slug);
  const desc = description(post);
  const title = pageTitle(post, siteName);
  const shared = shareTitle(post);
  const image = absolute(siteUrl, post.cover || defaultImage.src);
  // the default card's size and description are known; a cover's size is
  // known when the build measured it
  const imageMeta = post.cover
    ? cover && cover.width
      ? [
          `<meta property="og:image:width" content="${esc(cover.width)}" />`,
          `<meta property="og:image:height" content="${esc(cover.height)}" />`
        ]
      : []
    : [
        ...(defaultImage.width
          ? [
              `<meta property="og:image:width" content="${esc(
                defaultImage.width
              )}" />`,
              `<meta property="og:image:height" content="${esc(
                defaultImage.height
              )}" />`
            ]
          : []),
        ...(defaultImage.alt
          ? [
              `<meta property="og:image:alt" content="${esc(
                defaultImage.alt
              )}" />`,
              `<meta name="twitter:image:alt" content="${esc(
                defaultImage.alt
              )}" />`
            ]
          : [])
      ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BlogPosting",
    headline: post.title,
    description: desc,
    url,
    mainEntityOfPage: url,
    image: [image],
    author: {
      "@type": "Person",
      "@id": personId(siteUrl),
      name: siteName,
      url: `${siteUrl}/`
    },
    ...(post.date ? {datePublished: post.date} : {}),
    ...(post.tags.length ? {keywords: post.tags.join(", ")} : {})
  };
  const head = [
    `<title>${esc(title)}</title>`,
    `<meta name="title" content="${esc(title)}" />`,
    `<meta name="description" content="${esc(desc)}" />`,
    `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="article" />`,
    `<meta property="og:site_name" content="${esc(siteName)}" />`,
    `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:title" content="${esc(shared)}" />`,
    `<meta property="og:description" content="${esc(desc)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    ...imageMeta,
    ...(post.date
      ? [
          `<meta property="article:published_time" content="${esc(
            post.date
          )}" />`
        ]
      : []),
    ...post.tags.map(
      t => `<meta property="article:tag" content="${esc(t)}" />`
    ),
    // covers and the default card (1200x630) are both wide pictures
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(shared)}" />`,
    `<meta name="twitter:description" content="${esc(desc)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    ...(post.cover && cover ? coverPreloadTag(cover.srcSet) : []),
    ...preloadTags(preload),
    jsonLdTag(jsonLd)
  ].join("\n    ");
  html = withNoscript(html, articleNoscript(post, {siteName}));
  return html.replace("</head>", () => `    ${head}\n  </head>`);
}

// ---- <noscript> content -------------------------------------------------------------
// Readers without JavaScript and fetchers that do not run it (link previews,
// some crawlers, read-it-later and AI tools) get the article itself, or on the
// home page a short intro and the list of posts, instead of "You need to enable
// JavaScript". Browsers with JavaScript never render (or download) any of it.
const NOSCRIPT = /<noscript>[\s\S]*?<\/noscript>/;

// With scripting on, the HTML parser ends a <noscript> at the first
// "</noscript" anywhere, even inside an attribute value: never let one through.
const noscriptSafe = html => html.replace(/<\/noscript/gi, "&lt;/noscript");

/** `html` with its <noscript> block (the app shell has one) set to `inner`. */
export function withNoscript(html, inner) {
  const block = `<noscript>${noscriptSafe(inner)}</noscript>`;
  return NOSCRIPT.test(html)
    ? html.replace(NOSCRIPT, () => block)
    : html.replace(/<body[^>]*>/, open => `${open}\n    ${block}`);
}

const localDate = iso =>
  new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + "T00:00:00" : iso);
function formatDate(iso, options) {
  if (!iso) return "";
  const d = localDate(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("en-US", options);
}
const badge = text =>
  `<span class="mt-badge mt-badge--neutral">${esc(text)}</span>`;

/** A post page's <noscript>: the same article the app draws (BlogPost.jsx),
 *  with math as MathML. Hand-written .mdx may contain JSX: excerpt only. */
export function articleNoscript(post, {siteName}) {
  const date = formatDate(post.date, {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
  const body =
    post.ext === ".md"
      ? renderArticleBody(post.body)
      : post.excerpt
      ? `<p>${esc(post.excerpt)}</p>`
      : "";
  return [
    "",
    `<div class="mt mt-blog">`,
    `<nav class="mt-nav"><a class="mt-wordmark" href="/">${esc(
      siteName
    )}</a><a class="mt-nav-back" href="/#writing">← Back</a></nav>`,
    `<main id="main">`,
    `<article class="mt-article">`,
    `<header class="mt-article-head">`,
    ...(date ? [badge(date)] : []),
    `<h1>${esc(post.title)}</h1>`,
    ...(post.tags.length
      ? [`<div class="mt-post-tags">${post.tags.map(badge).join("")}</div>`]
      : []),
    `</header>`,
    ...(post.cover
      ? [
          `<figure class="mt-article-cover"><img src="${esc(
            post.cover
          )}" alt="" /></figure>`
        ]
      : []),
    `<div class="mt-article-body">${body}</div>`,
    `</article>`,
    `</main>`,
    `</div>`,
    ""
  ].join("\n");
}

/** The home page's <noscript>: name, the site description and every post
 *  (the Writing list, Writing.jsx). `intro` is HTML-escaped text. */
export function homeNoscript(posts, {siteName, intro}) {
  const items = posts.map(
    p =>
      `<li><a class="mt-writing-card" href="/blog/${encodeURIComponent(
        p.slug
      )}/">${
        p.date
          ? badge(formatDate(p.date, {month: "short", year: "numeric"}))
          : ""
      }<h3 class="mt-writing-title">${esc(
        p.title
      )}</h3><p class="mt-writing-excerpt">${esc(description(p))}</p></a></li>`
  );
  return [
    "",
    `<main class="mt">`,
    `<section class="mt-section">`,
    `<h1 class="mt-h2">${esc(siteName)}</h1>`,
    ...(intro ? [`<p class="mt-sub">${intro}</p>`] : []),
    `</section>`,
    `<section class="mt-section" id="writing">`,
    `<h2 class="mt-h2">Writing</h2>`,
    ...(items.length
      ? [`<ul class="mt-writing-list">`, ...items, `</ul>`]
      : []),
    `<p class="mt-sub"><a href="/feed.xml">RSS feed</a></p>`,
    `</section>`,
    `</main>`,
    ""
  ].join("\n");
}

/** The home page's description (index.html <meta name="description">), as
 *  HTML-escaped text. */
export function shellDescription(shell) {
  const m = /<meta\s+name="description"\s+content="([^"]*)"/.exec(shell);
  return m ? m[1].replace(/</g, "&lt;") : "";
}

// ---- feed -------------------------------------------------------------------------------
// MathML (not KaTeX's CSS-dependent HTML) so formulas survive in a feed reader.
function absolutizeLinks(siteUrl) {
  const fix = node => {
    if (node.type === "element" && node.properties) {
      for (const attr of ["src", "href"]) {
        const v = node.properties[attr];
        if (typeof v === "string" && v.startsWith("/") && !v.startsWith("//"))
          node.properties[attr] = siteUrl + v;
      }
    }
    node.children?.forEach(fix);
  };
  return fix; // a unified plugin returns the transformer
}

function bodyProcessor({siteUrl, tableScroll} = {}) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkMath)
    .use(remarkMathEnvironments)
    .use(remarkGfm)
    .use(remarkCallouts)
    .use(remarkRehype)
    .use(rehypeSafeUrls)
    .use(rehypeBodyHeadings)
    .use(rehypeKatex, {
      output: "mathml",
      strict: "ignore",
      throwOnError: false,
      macros: katexMacros
    })
    .use(rehypeFigure);
  if (tableScroll) processor.use(rehypeTableScroll);
  if (siteUrl) processor.use(absolutizeLinks, siteUrl);
  return processor.use(rehypeStringify);
}

export function renderFeedBody(markdown, siteUrl) {
  return String(
    bodyProcessor({siteUrl}).processSync(wrapRawEnvironments(markdown))
  );
}

/** The post body as static HTML for the page's <noscript> (math as MathML,
 *  which browsers draw without KaTeX's CSS or fonts). */
export function renderArticleBody(markdown) {
  return String(
    bodyProcessor({tableScroll: true}).processSync(
      wrapRawEnvironments(String(markdown ?? ""))
    )
  );
}

export function rssXml(
  posts,
  {siteUrl, siteName, siteDescription, limit = 30}
) {
  const items = posts.slice(0, limit).map(post => {
    const url = postUrl(siteUrl, post.slug);
    const date = rfc822(post.date);
    // hand-written .mdx may contain JSX: feed readers only get the excerpt
    const content =
      post.ext === ".md" ? renderFeedBody(post.body, siteUrl) : "";
    return [
      "    <item>",
      `      <title>${esc(post.title)}</title>`,
      `      <link>${esc(url)}</link>`,
      `      <guid isPermaLink="true">${esc(url)}</guid>`,
      ...(date ? [`      <pubDate>${date}</pubDate>`] : []),
      ...post.tags.map(t => `      <category>${esc(t)}</category>`),
      `      <description>${esc(description(post))}</description>`,
      ...(content
        ? [`      <content:encoded>${cdata(content)}</content:encoded>`]
        : []),
      ...(post.cover
        ? [
            `      <enclosure url="${esc(
              absolute(siteUrl, post.cover)
            )}" type="image/${enclosureType(post.cover)}" length="0" />`
          ]
        : []),
      "    </item>"
    ].join("\n");
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(siteName)}</title>
    <link>${esc(siteUrl)}/</link>
    <description>${esc(siteDescription)}</description>
    <language>en</language>
    <atom:link href="${esc(
      siteUrl
    )}/feed.xml" rel="self" type="application/rss+xml" />
${items.join("\n")}
  </channel>
</rss>
`;
}

function enclosureType(file) {
  const ext = file.split(/[?#]/)[0].split(".").pop().toLowerCase();
  return ext === "jpg"
    ? "jpeg"
    : ["png", "gif", "webp", "avif", "jpeg"].includes(ext)
    ? ext
    : "png";
}

// ---- sitemap / search ---------------------------------------------------------------------
export function sitemapXml(posts, {siteUrl}) {
  const urls = [
    `  <url><loc>${esc(siteUrl)}/</loc></url>`,
    ...posts.map(
      p =>
        `  <url><loc>${esc(postUrl(siteUrl, p.slug))}</loc>${
          /^\d{4}-\d{2}-\d{2}$/.test(p.date)
            ? `<lastmod>${p.date}</lastmod>`
            : ""
        }</url>`
    )
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join("\n")}
</urlset>
`;
}

export function searchIndex(posts) {
  return posts.map(p => ({
    slug: p.slug,
    title: p.title,
    excerpt: p.excerpt,
    tags: p.tags,
    date: p.date,
    text: plainText(p.body) // all of it: a cut would hide the rest from the search
  }));
}

// ---- post body chunks -------------------------------------------------------------
const POST_MODULE = /[\\/]src[\\/]blog[\\/]posts[\\/]([^\\/]+)\.mdx?$/;

/** From a Rollup/Vite bundle: each post's lazily loaded body chunk (with the
 *  non-entry chunks it imports) and the KaTeX stylesheet that
 *  src/blog/postRegistry.js loads next to every body. */
export function postAssets(bundle, base = "/") {
  const bodyFiles = new Map();
  const bodyCss = [];
  const url = file => base + file;
  for (const item of Object.values(bundle)) {
    if (item.type === "chunk" && item.isDynamicEntry) {
      const m = POST_MODULE.exec(item.facadeModuleId || "");
      if (!m) continue;
      const shared = (item.imports || []).filter(f => !bundle[f]?.isEntry);
      bodyFiles.set(m[1], [item.fileName, ...shared].map(url));
    } else if (
      item.type === "asset" &&
      item.fileName.endsWith(".css") &&
      [...(item.originalFileNames || []), ...(item.names || [])].some(n =>
        /katex(\.min)?\.css$/.test(n)
      )
    ) {
      bodyCss.push(url(item.fileName));
    }
  }
  return {bodyFiles, bodyCss};
}

// ---- Vite plugin -----------------------------------------------------------------------------
/** @param {{siteUrl: string, siteName: string, siteDescription: string,
 *           defaultImage?: string | {src, width?, height?, alt?},
 *           postsDir?: string}} options */
export function siteFeeds(options) {
  const {
    siteUrl,
    siteName,
    siteDescription,
    defaultImage = DEFAULT_IMAGE,
    // tools/blog-images.js service: cover sizes and WebP copies
    images = null
  } = options;
  let outDir = "";
  let root = "";
  let base = "/";
  let publicDir = "";
  // filled from the bundle: post slug -> its body chunk (+ shared chunks it
  // imports), and the stylesheets loaded together with a body (KaTeX)
  let bodyFiles = new Map();
  let bodyCss = [];
  const postsDir = () =>
    path.resolve(root, options.postsDir || "src/blog/posts");
  return {
    name: "site-feeds",
    apply: "build",
    configResolved(config) {
      root = config.root;
      base = config.base || "/";
      publicDir = config.publicDir;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    // front matter mistakes and dead pictures stop the build before anything is
    // written
    buildStart() {
      assertPosts(postsDir(), {publicDir});
    },
    generateBundle(_, bundle) {
      ({bodyFiles, bodyCss} = postAssets(bundle, base));
    },
    async closeBundle() {
      const posts = readPosts(postsDir());
      const shellFile = path.join(outDir, "index.html");
      if (!fs.existsSync(shellFile)) return; // not the portfolio build
      const shell = fs.readFileSync(shellFile, "utf8");
      const out = (file, text) => {
        fs.mkdirSync(path.dirname(path.join(outDir, file)), {recursive: true});
        fs.writeFileSync(path.join(outDir, file), text);
      };
      for (const post of posts) {
        const info = images && post.cover ? await images.get(post.cover) : null;
        out(
          `blog/${post.slug}/index.html`,
          postPage(shell, post, {
            siteUrl,
            siteName,
            defaultImage,
            // KaTeX's stylesheet only where the app will load it
            preload: [
              ...(bodyFiles.get(post.slug) || []),
              ...(hasMath(post.body) ? bodyCss : [])
            ],
            cover: info && {
              width: info.width,
              height: info.height,
              srcSet: srcSet(info.variants)
            }
          })
        );
      }
      const home = withNoscript(
        shell,
        homeNoscript(posts, {
          siteName,
          intro: shellDescription(shell) || esc(siteDescription)
        })
      );
      out("index.html", homePage(home, {siteUrl}));
      out("404.html", notFoundPage(home));
      const moved = redirectPages(posts);
      for (const [from, post] of moved)
        out(`blog/${from}/index.html`, redirectPage(post, {siteUrl}));
      out("feed.xml", rssXml(posts, {siteUrl, siteName, siteDescription}));
      out("sitemap.xml", sitemapXml(posts, {siteUrl}));
      out("search-index.json", JSON.stringify(searchIndex(posts)));
      console.log(
        `[site-feeds] ${posts.length} post page(s)${
          moved.size ? `, ${moved.size} redirect(s)` : ""
        }, feed.xml, sitemap.xml, search-index.json`
      );
    }
  };
}
