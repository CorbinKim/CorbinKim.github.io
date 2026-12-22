// Run: node --test test/post-images.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import {checkImages} from "../plugins/post-images.js";

const kinds = (md, options) =>
  checkImages(md, options).map(({kind, line}) => `${line} ${kind}`);

test("tells which addresses can work on the site", () => {
  for (const [url, kind] of [
    ["/img/blog/a/b.png#w=50,align=center", "site"],
    ["</img/blog/a/my picture.png>", "site"],
    ["/img/blog/__draft__/b.png", "draft"],
    ["https://example.com/a.png", "https"],
    ["HTTPS://example.com/a.png", "https"],
    ["http://example.com/a.png", "http"],
    ["data:image/png;base64,AAAA", "data"],
    ["app://local/Users/x/a.png?1", "dead"],
    ["file:///Users/x/a.png", "dead"],
    ["blob:https://corbinkim.github.io/1-2-3", "dead"],
    ["capacitor://localhost/a.png", "dead"],
    ["//example.com/a.png", "dead"],
    ["a.png", "dead"],
    ["../img/a.png", "dead"],
    ["", "dead"]
  ])
    assert.deepEqual(kinds(`Text\n\n![Alt](${url})\n`), [`3 ${kind}`], url);
});

test("finds pictures wherever Markdown allows them, with their line", () => {
  const md = [
    "Inline ![a](x.png) text",
    "",
    "> - quote ![b](/img/b.png)",
    "",
    "| t |",
    "| --- |",
    "| ![c](file:///c.png) |",
    "",
    "[![d](app://d)](https://example.com)",
    "",
    "![e][ref] and ![e][none]",
    "",
    "[ref]: blob:e"
  ].join("\n");
  assert.deepEqual(kinds(md), [
    "1 dead",
    "3 site",
    "7 dead",
    "9 dead",
    "11 dead"
  ]);
});

test("code, math and escaped text are not pictures", () => {
  const md = [
    "`![a](app://a)` and `[[b]]`",
    "",
    "```md",
    "![[c.png]]",
    "![d](file:///d.png)",
    "```",
    "",
    "$$",
    "[[1, 2], [3, 4]]",
    "$$",
    "",
    "$M = [[1]]$ and \\![e](app://e)"
  ].join("\n");
  assert.deepEqual(kinds(md), []);
});

test("Obsidian links and embeds are pointed out", () => {
  assert.deepEqual(kinds("a [[Note]]\nb ![[pic.png]]\n\n\\[\\[c]]\n"), [
    "1 wikilink",
    "2 wikilink",
    "4 wikilink" // what typing [[ in the visual editor writes
  ]);
  assert.deepEqual(kinds("See [[1]](https://example.com).\n"), []);
});

test("the cover, and <img> in .mdx only", () => {
  assert.deepEqual(kinds("x", {cover: "app://a.png"}), ["0 dead"]);
  assert.deepEqual(kinds("x", {cover: "/img/a.png"}), ["0 site"]);
  const md = 'Text\n\n<div>\n  <img\n    alt="" src="a.png" />\n</div>\n';
  assert.deepEqual(kinds(md), []);
  assert.deepEqual(kinds(md, {mdx: true}), ["4 dead"]);
});

test("messages name the picture, long addresses shortened", () => {
  const [{message}] = checkImages(`![](app://${"x".repeat(500)})`);
  assert.match(message, /^the picture "app:\/\/x+\.\.\." does not work/);
  assert.ok(message.length < 200);
});
