// Run: node --test test/rehype-headings.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import rehypeKatex from "rehype-katex";
import rehypeStringify from "rehype-stringify";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {unified} from "unified";
import rehypeBodyHeadings from "../plugins/rehype-body-headings.js";
import rehypeEquationFocus from "../plugins/rehype-equation-focus.js";

const render = md =>
  String(
    unified()
      .use(remarkParse)
      .use(remarkMath)
      .use(remarkRehype)
      .use(rehypeBodyHeadings)
      .use(rehypeKatex)
      .use(rehypeEquationFocus)
      .use(rehypeStringify)
      .processSync(md)
  );

test("body headings move one level down, h6 stays", () => {
  assert.equal(
    render("# a\n\n## b\n\n##### e\n\n###### f\n\n> # quoted"),
    "<h2>a</h2>\n<h3>b</h3>\n<h6>e</h6>\n<h6>f</h6>\n<blockquote>\n<h2>quoted</h2>\n</blockquote>"
  );
});

test("display equations can be focused, inline math cannot", () => {
  const html = render("Inline $x$.\n\n$$\ny = 1\n$$\n");
  assert.equal(html.match(/tabindex/g).length, 1);
  assert.match(
    html,
    /<span class="katex-display" tabindex="0" role="group" aria-label="Equation">/
  );
});
