// Checks of every post, run by the build (tools/site-feeds.js): its front matter,
// and whether its pictures will show.
//
// A mistake in the block between the --- lines used to pass silently and show up
// on the site: `draft: "true"` publishes the draft, an impossible date reads
// "Invalid Date", nested values mean nothing to the site and keep the post from
// opening in the editor. The
// build stops instead and says which file to fix. Everything the editor and the
// Publish plugin write passes, and so does leaving a field out.
import fs from "node:fs";
import path from "node:path";
import {readFrontmatter, readPost} from "../plugins/post-frontmatter.js";
import {checkImages, decodePath} from "../plugins/post-images.js";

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

/** Problems with the pictures of one post, with the line in the file. A picture
 *  that cannot show stops the build. http: and data: addresses only warn: the
 *  Obsidian plugin lets them through, and its posts must always deploy.
 *  @param {(address: string) => boolean} exists  is there such a file in public/? */
export function checkPictures(source, {mdx = false, exists} = {}) {
  const errors = [];
  const warnings = [];
  let post;
  try {
    post = readPost(source);
  } catch {
    return {errors, warnings}; // checkFrontmatter reports it
  }
  const text = source.replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
  const above = text
    .slice(0, text.length - post.body.length)
    .split("\n").length;
  const cover = typeof post.data?.cover === "string" ? post.data.cover : "";
  for (const {kind, line, url, message} of checkImages(post.body, {
    cover,
    mdx
  })) {
    const where = line ? `line ${above + line - 1}` : "cover";
    if (kind === "site") {
      const file = url.split(/[?#]/)[0];
      if (exists && !exists(file) && !exists(decodePath(file)))
        errors.push(
          `${where}: the picture "${file}" does not exist (public${file})`
        );
    } else if (kind === "dead" || kind === "draft")
      errors.push(`${where}: ${message}`);
    else warnings.push(`${where}: ${message}`);
  }
  return {errors, warnings};
}

/** Problems in all posts of a folder, each as "<file>: <what is wrong>".
 *  @param {string} publicDir  the site's public folder; without it pictures are
 *         not looked up there */
export function checkPosts(dir, {publicDir} = {}) {
  let exists;
  if (publicDir) {
    // a listing, not fs.exists: upper and lower case differ on the web server
    const folder = path.join(publicDir, "img");
    const names = fs.existsSync(folder)
      ? fs.readdirSync(folder, {recursive: true})
      : [];
    const files = new Set(
      names.map(n => `/img/${n.split(path.sep).join("/")}`)
    );
    exists = address => files.has(address);
  }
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
    const source = fs.readFileSync(path.join(dir, file), "utf8");
    for (const found of [
      checkFrontmatter(source),
      checkPictures(source, {mdx: file.endsWith(".mdx"), exists})
    ]) {
      errors.push(...found.errors.map(e => `${file}: ${e}`));
      warnings.push(...found.warnings.map(w => `${file}: ${w}`));
    }
  }
  return {errors, warnings};
}

/** For the build: throws one error that lists everything to fix. */
export function assertPosts(dir, {warn = console.warn, publicDir} = {}) {
  const {errors, warnings} = checkPosts(dir, {publicDir});
  for (const w of warnings) warn(`[posts] ${w}`);
  if (errors.length)
    throw new Error(
      `${errors.length} problem(s) in the posts (${dir}):\n` +
        errors.map(e => `  - ${e}`).join("\n")
    );
}
