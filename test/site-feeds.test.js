// Run: node --test test/site-feeds.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  coverPreloadTag,
  articleNoscript,
  cleanRedirects,
  clip,
  description,
  homeNoscript,
  shellDescription,
  withNoscript,
  plainText,
  postAssets,
  postPage,
  preloadTags,
  readPosts,
  redirectPage,
  redirectPages,
  renderFeedBody,
  rssXml,
  searchIndex,
  sitemapXml
} from "../tools/site-feeds.js";

const SITE = {
  siteUrl: "https://example.github.io",
  siteName: "Corbin Kim",
  siteDescription: "Notes & papers",
  defaultImage: "/profile.png"
};

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "posts-"));
  const w = (f, s) => fs.writeFileSync(path.join(dir, f), s);
  w(
    "newer.md",
    '---\ntitle: "A <b>newer</b> & \\"quoted\\" post"\ndate: "2026-10-01"\nexcerpt: "Short & sweet"\ntags: ["ML", "ECE-591"]\ncover: "/img/blog/newer/cover.png"\n---\n\nBody with $x^2$ and a [link](/blog/older).\n\n![](/img/blog/newer/a.png "Cap")\n\n```py\nprint(1)\n```\n'
  );
  w(
    "older.md",
    '---\ntitle: "Older"\ndate: "2026-09-01"\n---\n\nNo excerpt here, so the first words of the text are used as the description of this page.\n'
  );
  w(
    "hand.mdx",
    '---\ntitle: "Hand written"\ndate: "2026-09-15"\n---\n\nimport X from "./x"\n\n<X />\n\nText of the mdx post.\n'
  );
  w(
    "secret.md",
    '---\ntitle: "Hidden draft"\ndate: "2026-10-05"\ndraft: true\n---\n\nnot public\n'
  );
  w("_scratch.md", '---\ntitle: "Underscore"\n---\n\nx\n');
  w("broken.md", "---\ntitle: [unterminated\n---\n\nx\n");
  return dir;
}

test("readPosts: newest first, drafts / underscore / unparsable files left out", () => {
  const posts = readPosts(fixture());
  assert.deepEqual(
    posts.map(p => p.slug),
    ["newer", "hand", "older"]
  );
  assert.equal(posts[0].cover, "/img/blog/newer/cover.png");
  assert.deepEqual(posts[0].tags, ["ML", "ECE-591"]);
  assert.equal(readPosts("/nonexistent/dir").length, 0);
});

test("readPosts: a post is not lost to an unusual character in its title", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "posts-"));
  // U+2028 comes along when a title is pasted from a PDF
  fs.writeFileSync(
    path.join(dir, "p.md"),
    '\ufeff---\r\ntitle: "A\u2028B"\r\n---\r\n\r\nBody\r\n'
  );
  const [post] = readPosts(dir);
  assert.deepEqual([post.title, post.body], ["A\u2028B", "Body\n"]);
});

test("plainText: no markup, math value kept, mdx import lines dropped", () => {
  const posts = readPosts(fixture());
  assert.match(
    plainText(posts[0].body),
    /^Body with x\^2 and a link and \. print\(1\)$|Body with x\^2 and a link/
  );
  assert.doesNotMatch(plainText(posts[1].body), /import X/);
});

const SHELL = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Corbin Kim | Portfolio</title>
    <meta
      name="title"
      content="Corbin Kim | Portfolio"
    />
    <meta name="description" content="site description" />
    <meta property="og:type" content="website" />
    <meta property="og:title" content="Site" />
    <meta property="twitter:card" content="summary_large_image" />
    <link rel="icon" href="/favicon.svg" />
    <script type="module" src="/assets/index-abc.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

test("postPage: replaces the site's head tags with the post's, keeps the rest", () => {
  const post = readPosts(fixture())[0];
  const html = postPage(SHELL, post, SITE);
  assert.match(
    html,
    /<title>A &lt;b&gt;newer&lt;\/b&gt; &amp; &quot;quoted&quot; post: Short &amp; sweet \| Corbin Kim<\/title>/
  );
  assert.match(
    html,
    /<meta name="description" content="Short &amp; sweet" \/>/
  );
  assert.match(
    html,
    /<meta property="og:url" content="https:\/\/example.github.io\/blog\/newer\/" \/>/
  );
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/example.github.io\/img\/blog\/newer\/cover.png" \/>/
  );
  assert.match(
    html,
    /<meta name="twitter:card" content="summary_large_image" \/>/
  );
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/example.github.io\/blog\/newer\/" \/>/
  );
  assert.match(html, /<meta property="article:tag" content="ECE-591" \/>/);
  // the site-level tags are gone (one title, one description, no stale og:title "Site")
  assert.equal((html.match(/<title>/g) || []).length, 1);
  assert.equal((html.match(/name="description"/g) || []).length, 1);
  assert.doesNotMatch(html, /content="Site"|site description|Portfolio/);
  // everything the app needs survives
  assert.match(
    html,
    /<script type="module" src="\/assets\/index-abc.js"><\/script>/
  );
  assert.match(html, /<div id="root"><\/div>/);
  assert.match(html, /<meta charset="utf-8" \/>/);
});

test("postPage: no cover -> the default image (wide card); no excerpt -> text", () => {
  const post = readPosts(fixture()).find(p => p.slug === "older");
  const html = postPage(SHELL, post, SITE); // defaultImage given as a plain path
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(
    html,
    /og:image" content="https:\/\/example.github.io\/profile.png"/
  );
  assert.doesNotMatch(html, /og:image:width|og:image:alt/);
  assert.match(
    html,
    /name="description" content="No excerpt here, so the first words/
  );
});

test("postPage: the built-in default card comes with its size and alt text", () => {
  const posts = readPosts(fixture());
  const {defaultImage, ...site} = SITE;
  const html = postPage(
    SHELL,
    posts.find(p => p.slug === "older"),
    site
  );
  assert.match(
    html,
    /og:image" content="https:\/\/example.github.io\/og-default.png"/
  );
  assert.match(html, /<meta property="og:image:width" content="1200" \/>/);
  assert.match(html, /<meta property="og:image:height" content="630" \/>/);
  assert.match(
    html,
    /<meta property="og:image:alt" content="Corbin Kim, [^"]+" \/>/
  );
  assert.match(
    html,
    /<meta name="twitter:image:alt" content="Corbin Kim, [^"]+" \/>/
  );
  // a post with a cover keeps its cover and gets no default size/alt
  const withCover = postPage(SHELL, posts[0], site);
  assert.match(
    withCover,
    /og:image" content="https:\/\/example.github.io\/img\/blog\/newer\/cover.png"/
  );
  assert.doesNotMatch(withCover, /og:image:width|og:image:alt/);
});

test("postPage: JSON-LD is valid JSON and cannot close the script tag", () => {
  const post = {
    ...readPosts(fixture())[0],
    title: "x</script><script>alert(1)</script>"
  };
  const html = postPage(SHELL, post, SITE);
  const m = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(
    html
  );
  const data = JSON.parse(m[1].replace(/\\u003c/g, "<"));
  assert.equal(data["@type"], "BlogPosting");
  assert.equal(data.headline, post.title);
  assert.ok(!/<script>alert/.test(html));
});

test("rssXml: items newest first, absolute links, full text only for .md", () => {
  const xml = rssXml(readPosts(fixture()), SITE);
  assert.match(xml, /<title>Corbin Kim<\/title>/);
  assert.match(xml, /<description>Notes &amp; papers<\/description>/);
  const order = [
    ...xml.matchAll(
      /<link>https:\/\/example.github.io\/blog\/([^</]+)\/<\/link>/g
    )
  ].map(m => m[1]);
  assert.deepEqual(order, ["newer", "hand", "older"]);
  assert.match(xml, /<pubDate>Thu, 01 Oct 2026 12:00:00 GMT<\/pubDate>/);
  assert.match(
    xml,
    /<enclosure url="https:\/\/example.github.io\/img\/blog\/newer\/cover.png" type="image\/png"/
  );
  const items = xml.split("<item>").slice(1);
  assert.match(items[0], /<content:encoded><!\[CDATA\[/);
  assert.doesNotMatch(
    items[1],
    /content:encoded/,
    "the hand-written .mdx post only gets its excerpt"
  );
  // links and pictures inside the text are absolute, math is MathML
  assert.match(items[0], /href="https:\/\/example.github.io\/blog\/older"/);
  assert.match(
    items[0],
    /<figure[^>]*><img src="https:\/\/example.github.io\/img\/blog\/newer\/a.png"/
  );
  assert.match(items[0], /<math/);
  assert.doesNotMatch(items[0], /katex-html/);
});

test("rssXml: ]]> inside content cannot break out of CDATA", () => {
  const posts = [
    {
      slug: "x",
      ext: ".md",
      title: "t",
      date: "2026-10-01",
      excerpt: "e",
      tags: [],
      cover: "",
      body: "text ]]> more"
    }
  ];
  const xml = rssXml(posts, SITE);
  assert.ok(
    !/\]\]> more/.test(xml.replace("]]]]><![CDATA[>", "")) ||
      xml.includes("]]]]><![CDATA[>")
  );
});

test("sitemapXml lists the home page and every post", () => {
  const xml = sitemapXml(readPosts(fixture()), SITE);
  assert.equal((xml.match(/<url>/g) || []).length, 4);
  assert.match(xml, /<loc>https:\/\/example.github.io\/<\/loc>/);
  assert.match(
    xml,
    /<loc>https:\/\/example.github.io\/blog\/newer\/<\/loc><lastmod>2026-10-01<\/lastmod>/
  );
});

test("slugs with spaces are percent-encoded in URLs", () => {
  const post = {
    slug: "copy of post",
    ext: ".md",
    title: "t",
    date: "",
    excerpt: "e",
    tags: [],
    cover: "",
    body: ""
  };
  assert.match(sitemapXml([post], SITE), /blog\/copy%20of%20post\/</);
});

test("searchIndex carries searchable plain text", () => {
  const idx = searchIndex(readPosts(fixture()));
  assert.equal(idx.length, 3);
  assert.deepEqual(Object.keys(idx[0]).sort(), [
    "date",
    "excerpt",
    "slug",
    "tags",
    "text",
    "title"
  ]);
  assert.match(idx[0].text, /Body with/);
});

test("searchIndex: the end of a long post is searchable too", () => {
  const [post] = readPosts(fixture());
  const body = "word ".repeat(20000) + "needle";
  assert.match(searchIndex([{...post, body}])[0].text, /needle$/);
});

test("renderFeedBody turns site-relative URLs into absolute ones", () => {
  assert.match(
    renderFeedBody("![](/a.png) [x](/b)", SITE.siteUrl),
    /src="https:\/\/example.github.io\/a.png"[\s\S]*href="https:\/\/example.github.io\/b"/
  );
});

// ---- renamed posts: former addresses redirect to the current one ----------------------------

test("cleanRedirects keeps plain path segments only", () => {
  assert.deepEqual(cleanRedirects(["old-a", " old-b ", "old-a"]), [
    "old-a",
    "old-b"
  ]);
  assert.deepEqual(cleanRedirects("single"), ["single"]);
  assert.deepEqual(
    cleanRedirects([
      "a/b",
      "..",
      ".",
      "x?y",
      "z#w",
      "",
      "back\\slash",
      "tab\there"
    ]),
    []
  );
  assert.deepEqual(cleanRedirects(undefined), []);
  assert.deepEqual(cleanRedirects(null), []);
});

test("readPosts reads redirect_from from the front matter", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "posts-"));
  fs.writeFileSync(
    path.join(dir, "moved.md"),
    '---\ntitle: "Moved"\ndate: "2026-10-01"\nredirect_from: ["first-name", "second-name"]\n---\n\nBody\n'
  );
  const [post] = readPosts(dir);
  assert.deepEqual(post.redirectFrom, ["first-name", "second-name"]);
});

test("redirectPage points at the current address and cannot be broken out of", () => {
  const html = redirectPage({slug: "new-name"}, SITE);
  assert.match(
    html,
    /<link rel="canonical" href="https:\/\/example.github.io\/blog\/new-name\/" \/>/
  );
  assert.match(
    html,
    /<meta http-equiv="refresh" content="0; url=\/blog\/new-name\/" \/>/
  );
  assert.match(html, /location.replace\("\/blog\/new-name\/"\)/);
  assert.match(html, /<meta name="robots" content="noindex" \/>/);
  const nasty = redirectPage({slug: 'a"</script><b>'}, SITE);
  assert.ok(!nasty.includes("</script><b>"));
  assert.ok(!/<b>/.test(nasty));
});

test("redirectPages: a real post's address wins, the newer post keeps a contested one", () => {
  const posts = [
    {slug: "newest", redirectFrom: ["old-1", "shared", "taken"]},
    {slug: "taken", redirectFrom: []},
    {slug: "older", redirectFrom: ["shared", "old-2"]}
  ];
  const map = redirectPages(posts);
  assert.deepEqual([...map.keys()].sort(), ["old-1", "old-2", "shared"]);
  assert.equal(map.get("shared").slug, "newest");
  assert.equal(map.get("old-2").slug, "older");
  assert.equal(map.has("taken"), false);
});

test("postAssets: each post's body chunk and the KaTeX stylesheet", () => {
  const bundle = {
    "assets/index-a.js": {
      type: "chunk",
      fileName: "assets/index-a.js",
      isEntry: true,
      facadeModuleId: "/r/index.html",
      imports: []
    },
    "assets/tsver-b.js": {
      type: "chunk",
      fileName: "assets/tsver-b.js",
      isDynamicEntry: true,
      facadeModuleId: "/r/src/blog/posts/tsver.md",
      imports: ["assets/index-a.js", "assets/shared-c.js"]
    },
    "assets/hand-d.js": {
      type: "chunk",
      fileName: "assets/hand-d.js",
      isDynamicEntry: true,
      facadeModuleId: "C:\\r\\src\\blog\\posts\\hand.mdx",
      imports: []
    },
    "assets/shared-c.js": {
      type: "chunk",
      fileName: "assets/shared-c.js",
      facadeModuleId: null,
      imports: []
    },
    "assets/editor-e.js": {
      type: "chunk",
      fileName: "assets/editor-e.js",
      isDynamicEntry: true,
      facadeModuleId: "/r/src/admin/editor.js",
      imports: []
    },
    "assets/katex-f.css": {
      type: "asset",
      fileName: "assets/katex-f.css",
      names: ["katex.css"],
      originalFileNames: ["node_modules/katex/dist/katex.min.css"]
    },
    "assets/index-g.css": {
      type: "asset",
      fileName: "assets/index-g.css",
      names: ["index.css"],
      originalFileNames: []
    }
  };
  const {bodyFiles, bodyCss} = postAssets(bundle, "/");
  assert.deepEqual(Object.fromEntries(bodyFiles), {
    tsver: ["/assets/tsver-b.js", "/assets/shared-c.js"],
    hand: ["/assets/hand-d.js"]
  });
  assert.deepEqual(bodyCss, ["/assets/katex-f.css"]);
});

test("postPage: preload hints for the body chunk and stylesheet", () => {
  const post = readPosts(fixture())[0];
  const html = postPage(SHELL, post, {
    ...SITE,
    preload: ["/assets/newer-1.js", "/assets/katex-2.css", "/assets/newer-1.js"]
  });
  assert.equal(
    (
      html.match(
        /<link rel="modulepreload" crossorigin href="\/assets\/newer-1.js" \/>/g
      ) || []
    ).length,
    1
  );
  assert.match(
    html,
    /<link rel="preload" as="style" crossorigin href="\/assets\/katex-2.css" \/>/
  );
  // without the option: no hints (and nothing else changes)
  assert.doesNotMatch(postPage(SHELL, post, SITE), /preload/);
  assert.deepEqual(preloadTags(['/a".js']), [
    '<link rel="modulepreload" crossorigin href="/a&quot;.js" />'
  ]);
});

test("postPage: a measured cover gets its size and a preload of its WebP copy", () => {
  const post = readPosts(fixture())[0];
  const cover = {
    width: 1470,
    height: 650,
    srcSet:
      "/img/blog/newer/cover.720w.webp 720w, /img/blog/newer/cover.1440w.webp 1440w"
  };
  const html = postPage(SHELL, post, {...SITE, cover});
  assert.match(html, /<meta property="og:image:width" content="1470" \/>/);
  assert.match(html, /<meta property="og:image:height" content="650" \/>/);
  assert.match(
    html,
    /<link rel="preload" as="image" type="image\/webp" imagesrcset="\/img\/blog\/newer\/cover\.720w\.webp 720w, \/img\/blog\/newer\/cover\.1440w\.webp 1440w" imagesizes="\(max-width: 720px\) calc\(100vw - 48px\), 672px" fetchpriority="high" \/>/
  );
  // og:image stays the original (feeds and share previews keep it)
  assert.match(
    html,
    /<meta property="og:image" content="https:\/\/example.github.io\/img\/blog\/newer\/cover.png" \/>/
  );
  // a cover without WebP copies: size only
  const plain = postPage(SHELL, post, {...SITE, cover: {...cover, srcSet: ""}});
  assert.match(plain, /og:image:width" content="1470"/);
  assert.doesNotMatch(plain, /as="image"/);
  assert.deepEqual(coverPreloadTag(""), []);
  // a post without a cover ignores the option
  const older = readPosts(fixture()).find(p => p.slug === "older");
  assert.doesNotMatch(postPage(SHELL, older, {...SITE, cover}), /as="image"/);
});

const DT_BODY =
  "- Authors: Gürses et al.\n- Venue: IEEE Communications Magazine, 2025\n\n# Introduction\n\n## Background and motivation\n\nAutonomous vehicle networks (AVN) must adapt.\nSecond line.\n\n| a | b |\n| - | - |\n| c | d |\n";

test("plainText: blocks, list items and table cells are separate words", () => {
  assert.equal(
    plainText(DT_BODY),
    "Authors: Gürses et al. Venue: IEEE Communications Magazine, 2025 Introduction Background and motivation Autonomous vehicle networks (AVN) must adapt. Second line. a b c d"
  );
  assert.equal(plainText("a  \nb"), "a b"); // hard line break
  assert.equal(plainText("**bold**text and `code`"), "boldtext and code");
});

test("description: excerpt, else the prose (no metadata list, headings, tables)", () => {
  assert.equal(description({excerpt: "Given", body: DT_BODY}), "Given");
  assert.equal(
    description({excerpt: "", body: DT_BODY}),
    "Autonomous vehicle networks (AVN) must adapt. Second line."
  );
  // no paragraph at all: falls back to all the text
  assert.equal(
    description({excerpt: "", body: "# Only\n\n- a\n- b"}),
    "Only a b"
  );
});

test("clip: word boundary, ellipsis, never longer than max", () => {
  const long = "word ".repeat(80).trim();
  const out = clip(long, 200);
  assert.ok(out.length <= 200, out.length);
  assert.match(out, /word\u2026$/);
  assert.equal(clip("short", 200), "short");
  assert.equal(clip("x".repeat(300), 10), "xxxxxxxxx\u2026");
});

test("withNoscript replaces the shell's <noscript>, or adds one", () => {
  const shell =
    '<html><head></head><body>\n<noscript>You need to enable JavaScript to run this app.</noscript>\n<div id="root"></div></body></html>';
  const out = withNoscript(shell, "<p>Hi $& $1</p>");
  assert.equal(
    out,
    '<html><head></head><body>\n<noscript><p>Hi $& $1</p></noscript>\n<div id="root"></div></body></html>'
  );
  assert.match(
    withNoscript("<body class=x><div></div></body>", "<p>A</p>"),
    /^<body class=x>\n {4}<noscript><p>A<\/p><\/noscript><div>/
  );
  // a "</noscript" in the content (e.g. in an alt attribute) cannot end it early
  const evil = withNoscript(
    shell,
    '<img alt="</noscript><script>x()</script>">'
  );
  assert.equal((evil.match(/<\/noscript/gi) || []).length, 1);
});

test("one <h1> per post page: the body's headings start at <h2>", () => {
  const body = "# One\n\n## Two\n\n# Three[^1]\n\n[^1]: note\n";
  const post = {slug: "p", ext: ".md", title: "T", tags: [], body};
  const page = articleNoscript(post, {siteName: "Corbin Kim"});
  assert.deepEqual(page.match(/<h\d/g), ["<h1", "<h2", "<h3", "<h2", "<h2"]);
  assert.match(page, /<h2 class="sr-only" id="footnote-label">/);
  assert.match(page, /href="#user-content-fn-1" id="user-content-fnref-1"/);
  const feed = renderFeedBody(body, SITE.siteUrl);
  assert.deepEqual(feed.match(/<h\d/g), ["<h2", "<h3", "<h2", "<h2"]);
});

test("articleNoscript: the post rendered (math as MathML, tables in a scroll box)", () => {
  const post = {
    slug: "p",
    ext: ".md",
    title: "T <x>",
    date: "2026-11-24",
    excerpt: "",
    tags: ["A & B"],
    cover: "/img/blog/p/c.png",
    body: "Text $x^2$\n\n$$\ny=1\n$$\n\n| a |\n| - |\n| 1 |\n\n<script>alert(1)</script>"
  };
  const html = articleNoscript(post, {siteName: "Corbin Kim"});
  assert.match(html, /<h1>T &lt;x&gt;<\/h1>/);
  assert.match(html, /November 24, 2026/);
  assert.match(
    html,
    /<span class="mt-badge mt-badge--neutral">A &amp; B<\/span>/
  );
  assert.match(html, /<img src="\/img\/blog\/p\/c.png" alt="" \/>/);
  assert.match(html, /<math[^>]*>[\s\S]*<\/math>/);
  assert.match(html, /<math[^>]*display="block"/);
  assert.match(html, /<div class="mt-table-scroll" tabindex="0"><table>/);
  assert.doesNotMatch(html, /<script/);
  // hand-written .mdx: excerpt only
  const mdx = articleNoscript(
    {...post, ext: ".mdx", excerpt: "Just <this>", body: "<X />"},
    {siteName: "Corbin Kim"}
  );
  assert.match(
    mdx,
    /<div class="mt-article-body"><p>Just &lt;this&gt;<\/p><\/div>/
  );
});

test("postPage: the shell's <noscript> becomes the article", () => {
  const post = readPosts(fixture())[0];
  const shell = SHELL.replace(
    "<body>",
    "<body><noscript>You need to enable JavaScript to run this app.</noscript>"
  );
  const html = postPage(shell, post, SITE);
  assert.doesNotMatch(html, /You need to enable JavaScript/);
  assert.equal((html.match(/<noscript>/g) || []).length, 1);
  assert.match(
    html,
    /<noscript>[\s\S]*<article class="mt-article">[\s\S]*Body with[\s\S]*<\/noscript>/
  );
});

test("homeNoscript: intro and every post with its link, date and description", () => {
  const posts = readPosts(fixture());
  const html = homeNoscript(posts, {
    siteName: "Corbin Kim",
    intro: "Hello &amp; welcome"
  });
  assert.match(html, /<h1 class="mt-h2">Corbin Kim<\/h1>/);
  assert.match(html, /<p class="mt-sub">Hello &amp; welcome<\/p>/);
  assert.deepEqual(
    [...html.matchAll(/href="(\/blog\/[^"]+)"/g)].map(m => m[1]),
    ["/blog/newer/", "/blog/hand/", "/blog/older/"]
  );
  assert.match(html, /Oct 2026/);
  assert.match(html, /<p class="mt-writing-excerpt">Short &amp; sweet<\/p>/);
  assert.match(html, /No excerpt here, so the first words/);
  assert.match(html, /href="\/feed.xml"/);
});

test("shellDescription reads index.html's description", () => {
  assert.equal(
    shellDescription(
      '<meta\n      name="description"\n      content="A &amp; B <c>"\n    />'
    ),
    "A &amp; B &lt;c>"
  );
  assert.equal(shellDescription("<head></head>"), "");
});
