// Dependency-free rehype plugin (plain ESM).
//
//   <table>...</table>
//     -> <div class="mt-table-scroll" tabindex="0"><table>...</table></div>
//
// A wide table (many columns, long words) is wider than a phone screen. On its
// own it pushes the whole page sideways; inside this box only the table scrolls
// (styles in src/blog/Blog.scss, .mt-table-scroll). tabindex lets keyboard users
// scroll it too. A table already inside such a box is left alone, so running
// the plugin twice changes nothing. Only hast `element` tables (what Markdown
// produces) are wrapped; JSX written by hand in .mdx is not touched.
export const TABLE_SCROLL_CLASS = "mt-table-scroll";

const isWrapper = node =>
  node.type === "element" &&
  node.tagName === "div" &&
  [].concat(node.properties?.className || []).includes(TABLE_SCROLL_CLASS);

function walk(node) {
  if (!node.children || isWrapper(node)) return;
  node.children = node.children.map(child => {
    if (child.type === "element" && child.tagName === "table") {
      return {
        type: "element",
        tagName: "div",
        properties: {className: [TABLE_SCROLL_CLASS], tabIndex: 0},
        children: [child]
      };
    }
    walk(child);
    return child;
  });
}

export default function rehypeTableScroll() {
  return tree => {
    walk(tree);
  };
}
