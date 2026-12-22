// Run: node --test test/rehype-table-scroll.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import {evaluate} from "@mdx-js/mdx";
import runtime from "react/jsx-runtime.js";
import ReactDOMServer from "react-dom/server.js";
import React from "react";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {unified} from "unified";
import rehypeTableScroll from "../plugins/rehype-table-scroll.js";

const TABLE = "| a | b |\n| - | - |\n| 1 | 2 |";

async function siteHtml(value) {
  const mod = await evaluate(
    {value, path: "/x/post.md"},
    {
      ...runtime,
      format: "md",
      remarkPlugins: [remarkGfm],
      rehypePlugins: [rehypeTableScroll]
    }
  );
  return ReactDOMServer.renderToStaticMarkup(React.createElement(mod.default));
}

const html = (value, twice = false) => {
  const p = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
  p.use(rehypeTableScroll);
  if (twice) p.use(rehypeTableScroll);
  return String(p.use(rehypeStringify).processSync(value));
};

test("a Markdown table is wrapped in a focusable scroll box (site/MDX)", async () => {
  const out = await siteHtml(TABLE);
  assert.match(
    out,
    /^<div class="mt-table-scroll" tabindex="0"><table>[\s\S]*<\/table><\/div>$/
  );
});

test("a table is wrapped in the preview pipeline too", () => {
  assert.match(
    html(TABLE),
    /^<div class="mt-table-scroll" tabindex="0"><table>[\s\S]*<\/table><\/div>$/
  );
});

test("running the plugin twice does not double-wrap", () => {
  assert.equal(html(TABLE, true), html(TABLE));
  assert.equal(html(TABLE, true).match(/mt-table-scroll/g).length, 1);
});

test("tables nested in other blocks are wrapped; other content untouched", () => {
  const out = html(`> ${TABLE.split("\n").join("\n> ")}\n\nText`);
  assert.match(out, /<blockquote>\s*<div class="mt-table-scroll"/);
  assert.match(out, /<p>Text<\/p>/);
  assert.equal(html("Just text"), "<p>Just text</p>");
});
