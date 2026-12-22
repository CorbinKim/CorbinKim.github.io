// Run: node --test test/seo.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import {frontmatterModule} from "../plugins/post-frontmatter.js";
import {isPaperReview, pageTitle, shareTitle} from "../src/blog/postTitle.js";
import {timeline} from "../src/data/resume.js";
import {site} from "../src/data/site.js";
import {
  homePage,
  notFoundPage,
  postPage,
  readPosts
} from "../tools/site-feeds.js";
import {homeJsonLd} from "../tools/structured-data.js";

const at = p => fileURLToPath(new URL("../" + p, import.meta.url));
const SHELL = fs.readFileSync(at("index.html"), "utf8");
const POSTS = readPosts(at("test/fixtures/posts"));
const SITE = {siteUrl: site.url, siteName: site.name};
const REVIEW = "\n- Authors: A et al.\n- Venue: V 2026\n\n# Intro\n";

const canonicals = html =>
  [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]*)"/g)].map(
    m => m[1]
  );
const jsonLd = html =>
  [
    ...html.matchAll(
      /<script type="application\/ld\+json">([\s\S]*?)<\/script>/g
    )
  ].map(m => JSON.parse(m[1]));
const unescape = s =>
  s
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const titleOf = html => unescape(/<title>([\s\S]*?)<\/title>/.exec(html)[1]);

test("isPaperReview: only a text that starts with Authors and Venue", () => {
  assert.equal(isPaperReview(REVIEW), true);
  assert.equal(isPaperReview('---\ntitle: "T"\n---\n' + REVIEW), true);
  assert.equal(
    isPaperReview(('---\ntitle: "T"\n---\n' + REVIEW).replace(/\n/g, "\r\n")),
    true
  );
  assert.equal(isPaperReview("Text first\n" + REVIEW), false);
  assert.equal(isPaperReview("- Authors: A\n\nText"), false);
  assert.equal(isPaperReview("- Venue: V\n- Authors: A"), false);
  assert.equal(isPaperReview(""), false);
  assert.equal(isPaperReview(undefined), false);
});

test("pageTitle: excerpt for short titles, 'Paper Review' only for reviews", () => {
  const post = {title: "TSVer", excerpt: "About claims", paperReview: true};
  assert.equal(pageTitle(post, "Me"), "TSVer Paper Review: About claims | Me");
  assert.equal(
    pageTitle({...post, paperReview: false}, "Me"),
    "TSVer: About claims | Me"
  );
  assert.equal(pageTitle({...post, excerpt: ""}, "Me"), "TSVer | Me");
  const long = "A long title that already says what the post is about";
  assert.equal(pageTitle({...post, title: long}, "Me"), long + " | Me");
  assert.equal(shareTitle(post), "TSVer: About claims");
  assert.equal(shareTitle({...post, title: long}), long);
});

test("every post: static <title> equals the app's document.title", async () => {
  assert.ok(POSTS.length > 0);
  for (const post of POSTS) {
    const source = fs.readFileSync(
      at(`test/fixtures/posts/${post.slug}${post.ext}`),
      "utf8"
    );
    const code = await frontmatterModule(source);
    const head = await import(
      "data:text/javascript," + encodeURIComponent(code)
    );
    // as src/blog/postRegistry.js builds it
    const app = {
      title: head.default.title || post.slug,
      excerpt: head.default.excerpt || "",
      paperReview: head.paperReview
    };
    assert.equal(
      titleOf(postPage(SHELL, post, SITE)),
      pageTitle(app, site.name),
      post.slug
    );
  }
});

test("canonical: home and each post have exactly their own, 404 has none", () => {
  assert.deepEqual(canonicals(homePage(SHELL, SITE)), [site.url + "/"]);
  for (const post of POSTS)
    assert.deepEqual(canonicals(postPage(SHELL, post, SITE)), [
      `${site.url}/blog/${post.slug}/`
    ]);
  assert.deepEqual(canonicals(notFoundPage(SHELL)), []);
  assert.deepEqual(
    canonicals(fs.readFileSync(at("admin/index.html"), "utf8")),
    []
  );
});

test("JSON-LD: WebSite + Person on home only, posts name the same Person", () => {
  const home = jsonLd(homePage(SHELL, SITE));
  assert.equal(home.length, 1);
  const [website, person] = home[0]["@graph"];
  assert.equal(website["@type"], "WebSite");
  assert.equal(person["@type"], "Person");
  assert.equal(website.author["@id"], person["@id"]);
  assert.deepEqual(person.sameAs, [
    "https://github.com/CorbinKim",
    "https://www.linkedin.com/in/corbinkim/"
  ]);
  for (const post of POSTS) {
    const data = jsonLd(postPage(SHELL, post, SITE));
    assert.equal(data.length, 1, post.slug);
    assert.equal(data[0]["@type"], "BlogPosting");
    assert.equal(data[0].author["@id"], person["@id"]);
    assert.equal(data[0].author.url, person.url);
  }
  assert.deepEqual(jsonLd(notFoundPage(SHELL)), []);
});

test("Person states only what the site shows, and no email address", () => {
  const data = homeJsonLd();
  const person = data["@graph"][1];
  const orgs = timeline.map(t => t.org).join("\n");
  for (const org of [...person.affiliation, person.alumniOf])
    assert.ok(orgs.includes(org.name), org.name);
  assert.ok(timeline[0].title.startsWith(person.jobTitle));
  assert.ok(fs.existsSync(at("public/profile.png")));
  assert.ok(!JSON.stringify(data).includes("@ncsu.edu"));
  assert.doesNotMatch(JSON.stringify(data), /mailto:/);
});

test("index.html: every title is site.title", () => {
  const titles = [
    ...SHELL.matchAll(
      /(?:name|property)="(?:title|og:title|twitter:title)"\s+content="([^"]*)"/g
    )
  ].map(m => unescape(m[1]));
  assert.deepEqual([titleOf(SHELL), ...titles], Array(4).fill(site.title));
});
