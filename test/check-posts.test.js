// Run: node --test test/check-posts.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {stringify} from "../src/admin/frontmatter.js";
import {
  assertPosts,
  checkFrontmatter,
  checkPosts
} from "../tools/check-posts.js";

const POSTS = fileURLToPath(new URL("../src/blog/posts", import.meta.url));
const check = yaml => checkFrontmatter(`---\n${yaml}\n---\n\nBody\n`);
const clean = {errors: [], warnings: []};

test("every published post passes", () => {
  assert.deepEqual(checkPosts(POSTS), clean);
});

test("what the Obsidian plugin writes passes, whatever the title", () => {
  const q = s => JSON.stringify(String(s ?? ""));
  for (const title of [
    'A "quoted" title: with # and \\ [brackets]',
    "--- yes: no, true",
    "한국어 – “curly” \u2028 \t tab",
    "2026-11-24",
    "true",
    ""
  ])
    for (const cover of [undefined, "/img/blog/a/fig-1.png"])
      assert.deepEqual(
        check(
          [
            `title: ${q(title)}`,
            `date: ${q("2026-11-24")}`,
            `excerpt: ${q(title)}`,
            `tags: ${JSON.stringify([title, "AI-RAN"])}`,
            ...(cover ? [`cover: ${q(cover)}`] : [])
          ].join("\n")
        ),
        clean,
        title
      );
});

test("what the editor writes passes", () => {
  const data = {
    title: "T: x",
    date: "2026-02-28",
    excerpt: "",
    tags: [],
    draft: true,
    redirect_from: ["old"]
  };
  assert.deepEqual(checkFrontmatter(stringify({data, body: "x"})), clean);
  assert.deepEqual(checkFrontmatter("Just text\n"), clean);
  assert.deepEqual(check("title: Plain text\ndate: 2024-02-29"), clean);
});

test("draft must be a real true / false", () => {
  for (const value of ['"true"', "yes", "'false'", "1", "[true]"])
    assert.match(
      check(`draft: ${value}`).errors.join(),
      /^draft is .*draft: true/
    );
  assert.deepEqual(check("draft: true"), clean);
  assert.deepEqual(check("draft: false"), clean);
});

test("dates must exist", () => {
  for (const value of [
    '"2026-02-30"',
    '"2026-13-01"',
    '"Invalid date"', // moment's text for a date it cannot read
    "2026",
    "24/11/2026",
    '"2026-11-24Tnoon"'
  ])
    assert.match(
      check(`date: ${value}`).errors.join(),
      /^date is .*YYYY-MM-DD/
    );
  assert.deepEqual(check('date: "2026-11-24T09:30:00Z"'), clean);
  assert.deepEqual(check('date: ""'), clean);
});

test("nested and broken YAML", () => {
  assert.match(
    check("title: T\nseo:\n  image: a.png").errors.join(),
    /^seo has nested values/
  );
  assert.match(check("title: [unterminated").errors.join(), /cannot be read/);
  assert.match(
    check("title:\n  - a").errors.join(),
    /^title has nested values/
  );
  assert.match(check("- a\n- b").errors.join(), /must be lines/);
  assert.match(
    checkFrontmatter('---\ntitle: "T"\n\nBody\n').errors.join(),
    /never closed/
  );
});

test("tags that are not a list only warn", () => {
  const {errors, warnings} = check("tags: LLM");
  assert.deepEqual(errors, []);
  assert.match(warnings.join(), /tags is "LLM", not a list/);
});

test("the build stops with one message that names every file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-posts-"));
  try {
    const w = (file, yaml) =>
      fs.writeFileSync(path.join(dir, file), `---\n${yaml}\n---\n\nx\n`);
    w("a.md", 'title: "A"');
    w("a.mdx", 'title: "A again"');
    w("b.md", 'draft: "true"');
    w("_scratch.md", "draft: maybe");
    assert.throws(
      () => assertPosts(dir),
      err =>
        /^2 problem\(s\)/.test(err.message) &&
        /a\.mdx: has the same address \(\/blog\/a\/\) as a\.md/.test(
          err.message
        ) &&
        /b\.md: draft is "true"/.test(err.message)
    );
    assert.deepEqual(checkPosts(path.join(dir, "missing")), clean);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});
