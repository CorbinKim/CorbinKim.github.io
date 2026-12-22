// Dependency-free rehype plugin (plain ESM), after rehype-katex: display
// equations can be reached with the Tab key.
//
// A wide equation scrolls sideways in its own box (.katex-display in
// src/blog/Blog.scss); without tabindex only a mouse or a finger can scroll it
// in browsers that do not focus scroll boxes by themselves (Safari). The same
// as rehype-table-scroll does for tables.
export default function rehypeEquationFocus() {
  const walk = node => {
    const classes = [].concat(node.properties?.className || []);
    if (node.type === "element" && classes.includes("katex-display")) {
      Object.assign(node.properties, {
        tabIndex: 0,
        role: "group",
        ariaLabel: "Equation"
      });
      return;
    }
    node.children?.forEach(walk);
  };
  return walk;
}
