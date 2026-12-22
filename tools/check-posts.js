// Front matter validation of every post, run by the build (tools/site-feeds.js).
//
// A mistake in the block between the --- lines used to pass silently and show up
// on the site: `draft: "true"` publishes the draft, an impossible date reads
// "Invalid Date", nested values mean nothing to the site and keep the post from
// opening in the editor. The
// build stops instead and says which file to fix. Everything the editor and the
// Publish plugin write passes, and so does leaving a field out.
import fs from "node:fs";
import path from "node:path";
import {readFrontmatter} from "../plugins/post-frontmatter.js";

const firstLine = err => String(err.message).split("\n")[0].replace(/:$/, "");
const shown = value => JSON.stringify(value);

/** A calendar date, YYYY-MM-DD, optionally with a time ("2026-11-24T09:00Z"). */
function isDate(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T.+)?$/.exec(value);
  if (!m || Number.isNaN(new Date(value).getTime())) return false;
  // new Date() turns 30 February into 2 March
  const day = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return day.getUTCMonth() === +m[2] - 1 && day.getUTCDate() === +m[3];
}

/** Problems in one post's front matter. `errors` stop the build. */
export function checkFrontmatter(source) {
  const errors = [];
  const warnings = [];
  const result = {errors, warnings};
  let data;
  try {
    data = readFrontmatter(source);
  } catch (err) {
    errors.push(`the front matter cannot be read: ${firstLine(err)}`);
    return result;
  }
  if (data === undefined || data === null) {
    if (data === undefined && /^\ufeff?---[ \t]*\r?\n/.test(source))
      errors.push(
        "the front matter is never closed: a line with --- is missing"
      );
    return result;
  }
  if (typeof data !== "object" || Array.isArray(data)) {
    errors.push("the front matter must be lines of the form `name: value`");
    return result;
  }

  const {draft, date, tags} = data;
  if (draft != null && typeof draft !== "boolean")
    errors.push(
      `draft is ${shown(draft)}: write \`draft: true\` (no quotes) to hide ` +
        "the post, or remove the line to publish it"
    );
  if (date != null && date !== "" && !isDate(String(date)))
    errors.push(
      `date is ${shown(
        date
      )}: write an existing day as YYYY-MM-DD, such as "2026-11-24"`
    );
  for (const [key, value] of Object.entries(data)) {
    const text = ["title", "excerpt", "cover"].includes(key);
    if (value && typeof value === "object" && (text || !Array.isArray(value)))
      errors.push(
        `${key} has nested values: write one text on the same line, such as \`${key}: "..."\``
      );
  }
  if (tags != null && !Array.isArray(tags))
    warnings.push(
      `tags is ${shown(
        tags
      )}, not a list, and is ignored: write \`tags: ["LLM"]\``
    );
  return result;
}

/** Problems in all posts of a folder, each as "<file>: <what is wrong>". */
export function checkPosts(dir) {
  const errors = [];
  const warnings = [];
  const files = new Map(); // slug -> file
  const names = fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
  for (const file of names) {
    if (!/\.mdx?$/.test(file) || file.startsWith("_")) continue;
    const slug = file.replace(/\.mdx?$/, "");
    if (files.has(slug))
      errors.push(
        `${file}: has the same address (/blog/${slug}/) as ${files.get(
          slug
        )}: ` + "rename or remove one of them"
      );
    files.set(slug, file);
    const found = checkFrontmatter(
      fs.readFileSync(path.join(dir, file), "utf8")
    );
    errors.push(...found.errors.map(e => `${file}: ${e}`));
    warnings.push(...found.warnings.map(w => `${file}: ${w}`));
  }
  return {errors, warnings};
}

/** For the build: throws one error that lists everything to fix. */
export function assertPosts(dir, warn = console.warn) {
  const {errors, warnings} = checkPosts(dir);
  for (const w of warnings) warn(`[posts] ${w}`);
  if (errors.length)
    throw new Error(
      `${errors.length} problem(s) in the posts' front matter (${dir}):\n` +
        errors.map(e => `  - ${e}`).join("\n")
    );
}
