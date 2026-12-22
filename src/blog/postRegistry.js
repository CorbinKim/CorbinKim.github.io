// Auto-discovers every .md / .mdx file under ./posts (Vite's import.meta.glob,
// resolved at build time — no manual index to maintain) and normalizes each
// into { slug, body, loadBody, title, date, excerpt, tags }.
//
// Only the front matter is part of the page's main JavaScript (read by
// plugins/post-frontmatter.js, the same YAML remark-mdx-frontmatter exposes as
// the post module's `frontmatter` export): the Writing list needs nothing
// else. Each post body is its own chunk, fetched when the post is opened
// (`loadBody()` fetches the component and keeps it in `body`; see PostBody in
// BlogPost.jsx), so the home page does not grow with every post. KaTeX's
// stylesheet comes with the body, and only for posts that contain math
// (`hasMath`).
//
// .md  = plain Markdown written by the /admin editor (no JSX / expressions)
// .mdx = hand-written posts that need JSX
//
// Files starting with "_" are never bundled (negative glob). Posts with
// `draft: true` are hidden from the list and the /blog/:slug route in
// production builds (shown under `vite dev`) — but note they ARE still
// compiled (into their own chunk), so `draft` is not a privacy feature.

// {default: front matter, coverImage: {width, height, srcSet} | null,
//  hasMath: boolean, paperReview: boolean}
const heads = import.meta.glob(["./posts/*.{md,mdx}", "!./posts/_*"], {
  query: "?frontmatter",
  eager: true
});
const bodies = import.meta.glob(["./posts/*.{md,mdx}", "!./posts/_*"]);

const loadKatexCss = () => import("katex/dist/katex.min.css");

export const posts = Object.entries(heads)
  .map(([path, head]) => {
    const slug = path.replace("./posts/", "").replace(/\.mdx?$/, "");
    const fm = head.default || {};
    const load = bodies[path];
    return {
      slug,
      body: null,
      loadBody() {
        return Promise.all([load(), head.hasMath && loadKatexCss()]).then(
          ([mod]) => (this.body = mod.default)
        );
      },
      title: fm.title || slug,
      date: fm.date || null,
      excerpt: fm.excerpt || "",
      paperReview: head.paperReview,
      // optional header picture (a site path such as /img/blog/<slug>/cover.png)
      cover: fm.cover || "",
      // its size and WebP copies, made at build time (tools/blog-images.js)
      coverImage: (fm.cover && head.coverImage) || null,
      tags: fm.tags || [],
      draft: fm.draft === true
    };
  })
  .filter(p => !p.draft || import.meta.env.DEV)
  .sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0));

export function getPost(slug) {
  return posts.find(p => p.slug === slug);
}
