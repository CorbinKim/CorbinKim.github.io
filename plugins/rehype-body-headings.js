// Dependency-free rehype plugin (plain ESM): the headings of a post's body move
// one level down (`# Introduction` -> <h2>, `##` -> <h3> ...).
//
// The post's title is the page's <h1>, and a page should have one. Posts are
// written with `#` for their sections (the editor, the Publish plugin), so the
// level changes here instead of in the posts. src/blog/Blog.scss gives each
// level the size it had before. <h6> has no level below it and stays.
//
// The hidden "Footnotes" heading that remark-rehype adds is already an <h2>.
// Run once, on the way to HTML; JSX headings in a hand-written .mdx are left as
// written.
const LEVEL = /^h([1-5])$/;

function walk(node) {
  if (node.type === "element" && node.properties?.id !== "footnote-label") {
    const m = LEVEL.exec(node.tagName);
    if (m) node.tagName = "h" + (Number(m[1]) + 1);
  }
  node.children?.forEach(walk);
}

export default function rehypeBodyHeadings() {
  return walk;
}
