// The one place that turns a post's front matter into what the site shows, used
// by the app (postRegistry.js) and by the build (tools/site-feeds.js). Whatever
// was written by hand (`tags: LLM`, a number as title), every field comes out
// with the type its readers expect.

/** @returns {{title: string, date: string, excerpt: string, tags: string[],
 *             cover: string, draft: boolean}} */
export function postMeta(data, slug) {
  const fm = data && typeof data === "object" ? data : {};
  return {
    title: String(fm.title || slug),
    date: String(fm.date || ""),
    excerpt: String(fm.excerpt || ""),
    tags: Array.isArray(fm.tags) ? fm.tags.map(String) : [],
    // optional header picture (a site path such as /img/blog/<slug>/cover.png)
    cover: typeof fm.cover === "string" ? fm.cover : "",
    draft: fm.draft === true
  };
}
