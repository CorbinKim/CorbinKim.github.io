// Run: node --test test/post-frontmatter.test.js
//
// The Writing list reads each post's front matter through
// plugins/post-frontmatter.js instead of importing the whole compiled post.
// It must see exactly what the post module's `frontmatter` export holds.
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {evaluate} from "@mdx-js/mdx";
import runtime from "react/jsx-runtime.js";
import remarkFrontmatter from "remark-frontmatter";
import remarkMdxFrontmatter from "remark-mdx-frontmatter";
import postFrontmatter, {
  frontmatterModule,
  hasMath,
  readFrontmatter
} from "../plugins/post-frontmatter.js";
import {readPosts, renderArticleBody} from "../tools/site-feeds.js";

const POSTS = fileURLToPath(new URL("../src/blog/posts/", import.meta.url));

async function mdxFrontmatter(value, format = "md") {
  const mod = await evaluate(
    {value, path: "/x/post." + format},
    {
      ...runtime,
      format,
      remarkPlugins: [remarkFrontmatter, remarkMdxFrontmatter]
    }
  );
  return mod.frontmatter;
}

const SAMPLES = {
  plugin:
    '---\ntitle: "A \\"quoted\\" title"\ndate: "2026-11-24"\nexcerpt: ""\ntags: ["Fact Verification","Time series"]\ncover: "/img/blog/x/c.png"\n---\n\n- Authors: X\n',
  yamlStyle:
    "---\ntitle: Plain YAML, no quotes\ndate: 2026-10-11\ndraft: true\ntags:\n  - A\n  - B\n---\n\nBody\n",
  none: "# No front matter\n\nBody\n",
  notAtTop: "Text first\n\n---\ntitle: x\n---\n",
  hrInBody: '---\ntitle: "T"\n---\n\nA\n\n---\n\nB\n'
};

for (const [name, source] of Object.entries(SAMPLES)) {
  test(`readFrontmatter equals the MDX module's frontmatter export: ${name}`, async () => {
    assert.deepEqual(readFrontmatter(source), await mdxFrontmatter(source));
  });
}

test("readFrontmatter equals the MDX export for every post in src/blog/posts", async () => {
  const files = fs.readdirSync(POSTS).filter(f => /\.mdx?$/.test(f));
  assert.ok(files.length > 0);
  for (const file of files) {
    const source = fs.readFileSync(path.join(POSTS, file), "utf8");
    const format = file.endsWith(".mdx") ? "mdx" : "md";
    assert.deepEqual(
      readFrontmatter(source),
      await mdxFrontmatter(source, format),
      file
    );
  }
});

test("the plugin only answers ?frontmatter imports, with a virtual .js id", async () => {
  const plugin = postFrontmatter();
  const ctx = {resolve: async id => ({id: "/abs/" + id.replace("./", "")})};
  assert.equal(await plugin.resolveId.call(ctx, "./posts/a.md", "/x"), null);
  const id = await plugin.resolveId.call(ctx, "./posts/a.md?frontmatter", "/x");
  assert.match(id, /^\0post-frontmatter:\/abs\/posts\/a\.md\.frontmatter\.js$/);
  assert.equal(plugin.load.call({}, "/abs/posts/a.md"), null);
});

test("hasMath: inline, display and raw LaTeX environments; not prices or code", () => {
  for (const text of [
    "Energy $E = mc^2$ here.",
    "$$\n\\sum_i x_i\n$$",
    "\\begin{equation}\n  a = b \\label{eq:x}\n\\end{equation}",
    "- item with $x$",
    "| a | $b$ |\n|---|---|\n| 1 | 2 |"
  ]) {
    assert.equal(hasMath(text), true, text);
  }
  for (const text of [
    "No math here.",
    "Costs \\$5 and \\$10.",
    "Code: `$x$` and\n\n```\n$$ y $$\n```",
    '---\ntitle: "$x$ in the title only"\n---\n\nBody',
    ""
  ]) {
    assert.equal(hasMath(text), false, text);
  }
});

test("hasMath agrees with the rendered article for every post in src/blog/posts", () => {
  let checked = 0;
  for (const post of readPosts(POSTS)) {
    if (post.ext === ".mdx") continue; // .mdx bodies are not rendered by site-feeds
    const rendered = /<math[\s>]/.test(renderArticleBody(post.body));
    assert.equal(hasMath(post.body), rendered, post.slug);
    checked++;
  }
  assert.ok(checked > 0);
});

test("the front matter module exports hasMath", async () => {
  assert.match(
    await frontmatterModule('---\ntitle: "T"\n---\n\n$x$\n'),
    /^export const hasMath = true;$/m
  );
  assert.match(
    await frontmatterModule("Plain text"),
    /^export const hasMath = false;$/m
  );
});
