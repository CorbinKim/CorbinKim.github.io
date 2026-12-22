// Run: node --test test/post-meta.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import {postMeta} from "../src/blog/postMeta.js";

test("postMeta: hand-written values get the types the pages expect", () => {
  assert.deepEqual(
    postMeta({title: 2026, date: 2026, tags: "LLM", cover: 5}, "s"),
    {
      title: "2026",
      date: "2026",
      excerpt: "",
      tags: [], // `tags: LLM` used to blank the home page
      cover: "",
      draft: false
    }
  );
  assert.deepEqual(postMeta({tags: ["a", 6, null]}, "s").tags, [
    "a",
    "6",
    "null"
  ]);
});

test("postMeta: no front matter at all", () => {
  for (const data of [undefined, null, "text"])
    assert.deepEqual(postMeta(data, "my-post"), {
      title: "my-post",
      date: "",
      excerpt: "",
      tags: [],
      cover: "",
      draft: false
    });
});
