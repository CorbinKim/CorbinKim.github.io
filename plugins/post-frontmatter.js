// Vite plugin: a post's front matter on its own, without the post body.
//
//   import.meta.glob("./posts/*.md", {query: "?frontmatter", import: "default", eager: true})
//
// gives { "./posts/<slug>.md": {title, date, ...} } for every post, so the
// Writing list (and the page head) can be drawn without bundling every post
// body into the home page's JavaScript; the bodies are imported lazily (see
// src/blog/postRegistry.js). The front matter is read exactly the way
// remark-mdx-frontmatter reads it for the post module's `frontmatter` export:
// the first YAML block found by remark-frontmatter, parsed with `yaml`.
//
// The module also exports `coverImage`: the cover's size and WebP copies
// ({width, height, srcSet}, see tools/blog-images.js) when `images` is given
// and the cover is a blog picture, else null; and `hasMath`: whether the post
// has any $...$ / $$...$$ / \begin{equation} math, so KaTeX's stylesheet is
// only loaded for posts that need it; and `paperReview` (see
// src/blog/postTitle.js), which the page title depends on.
//
// The module gets a virtual id ending in ".js" so the Markdown/MDX plugins
// (which strip queries and look at the extension) never compile it as a post.
import fs from "node:fs";
import remarkFrontmatter from "remark-frontmatter";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import {unified} from "unified";
import {parse as parseYaml} from "yaml";
import {isPaperReview} from "../src/blog/postTitle.js";
import {srcSet} from "../tools/blog-images.js";
import {wrapRawEnvironments} from "./math-env.js";

const QUERY = "?frontmatter";
const PREFIX = "\0post-frontmatter:";
const SUFFIX = ".frontmatter.js";

const parser = unified().use(remarkParse).use(remarkFrontmatter);

/** A post's source text as {data, body}: its front matter (undefined when it has
 *  none) and the Markdown after it. The one reader for the pages, the feed, the
 *  search index and the build's checks. Throws on broken YAML. */
export function readPost(source) {
  const text = String(source ?? "")
    .replace(/^\ufeff/, "")
    .replace(/\r\n?/g, "\n");
  const node = parser.parse(text).children.find(child => child.type === "yaml");
  if (!node) return {data: undefined, body: text};
  return {
    data: parseYaml(node.value),
    body: text.slice(node.position.end.offset).replace(/^\n{1,2}/, "")
  };
}

/** Front matter of a post's source text (undefined when it has none). */
export const readFrontmatter = source => readPost(source).data;

const mathParser = unified()
  .use(remarkParse)
  .use(remarkFrontmatter)
  .use(remarkMath);

/** Does the post's text contain math (what rehype-katex will render)? Parsed
 *  the way the site parses it: raw \begin{equation} blocks wrapped first. */
export function hasMath(source) {
  const tree = mathParser.parse(wrapRawEnvironments(String(source ?? "")));
  const walk = node =>
    node.type === "math" ||
    node.type === "inlineMath" ||
    (node.children || []).some(walk);
  return walk(tree);
}

/** Source of the virtual module for a post's text. */
export async function frontmatterModule(source, {images} = {}) {
  const data = readFrontmatter(source);
  const info =
    images && typeof data?.cover === "string"
      ? await images.get(data.cover)
      : null;
  const coverImage = info
    ? {width: info.width, height: info.height, srcSet: srcSet(info.variants)}
    : null;
  return (
    `export default ${JSON.stringify(data ?? null)};\n` +
    `export const coverImage = ${JSON.stringify(coverImage)};\n` +
    `export const hasMath = ${hasMath(source)};\n` +
    `export const paperReview = ${isPaperReview(source)};\n`
  );
}

/** @param {{images?: ReturnType<import("../tools/blog-images.js").createBlogImages>}} o */
export default function postFrontmatter({images} = {}) {
  return {
    name: "post-frontmatter",
    enforce: "pre",
    async resolveId(source, importer) {
      if (!source.endsWith(QUERY)) return null;
      const resolved = await this.resolve(
        source.slice(0, -QUERY.length),
        importer,
        {
          skipSelf: true
        }
      );
      return resolved ? PREFIX + resolved.id + SUFFIX : null;
    },
    load(id) {
      if (!id.startsWith(PREFIX)) return null;
      const file = id.slice(PREFIX.length, -SUFFIX.length);
      return frontmatterModule(fs.readFileSync(file, "utf8"), {images});
    },
    // `vite dev`: a saved post also refreshes its front matter module
    handleHotUpdate({file, modules, server}) {
      const mod = server.moduleGraph.getModuleById(PREFIX + file + SUFFIX);
      if (!mod) return undefined;
      server.moduleGraph.invalidateModule(mod);
      return [...modules, mod];
    }
  };
}
