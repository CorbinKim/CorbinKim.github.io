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
// The module gets a virtual id ending in ".js" so the Markdown/MDX plugins
// (which strip queries and look at the extension) never compile it as a post.
import fs from "node:fs";
import remarkFrontmatter from "remark-frontmatter";
import remarkParse from "remark-parse";
import {unified} from "unified";
import {parse as parseYaml} from "yaml";

const QUERY = "?frontmatter";
const PREFIX = "\0post-frontmatter:";
const SUFFIX = ".frontmatter.js";

const parser = unified().use(remarkParse).use(remarkFrontmatter);

/** Front matter of a post's source text (undefined when it has none). */
export function readFrontmatter(source) {
  const tree = parser.parse(String(source ?? ""));
  const node = tree.children.find(child => child.type === "yaml");
  return node ? parseYaml(node.value) : undefined;
}

export default function postFrontmatter() {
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
      const data = readFrontmatter(fs.readFileSync(file, "utf8"));
      return `export default ${JSON.stringify(data ?? null)};`;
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
