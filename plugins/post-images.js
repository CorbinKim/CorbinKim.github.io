// Which pictures of a post will not show on the site? One check for both ways in:
// the editor asks before it publishes (src/admin/views/publish.js), the build
// asks about every post (tools/check-posts.js), so a post pushed by the Obsidian
// plugin or by hand is looked at too.
//
// Pure module (no DOM, no files), unit-tested in test/post-images.test.js. The text
// is parsed, not searched: code, math and escaped characters do not count.
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import remarkParse from "remark-parse";
import {unified} from "unified";

const parser = unified().use(remarkParse).use(remarkMath).use(remarkGfm);

/** Where the editor keeps a picture until the post is published (config.js). */
const DRAFT_FOLDER = "/img/blog/__draft__/";

const shorten = url => (url.length > 70 ? `${url.slice(0, 67)}...` : url);

/** @returns {"site"|"draft"|"https"|"http"|"data"|"dead"} what the address is:
 *  `http` may or may not load on an https page; `data` is dropped by
 *  rehype-safe-urls.js; `dead` never loads (app:, file:, blob:, a file name) */
function kindOf(url) {
  if (url.startsWith(DRAFT_FOLDER)) return "draft";
  if (url.startsWith("/img/")) return "site";
  const scheme = /^(https?|data):/i.exec(url)?.[1].toLowerCase();
  return scheme ?? "dead";
}

const TEXT = {
  draft: "was never uploaded: publish the post from the editor",
  https:
    "is loaded from another website: it disappears when that site removes or blocks it",
  http: "has an http:// address, which browsers may block on this site",
  data: "is pasted into the text as data, which the site does not show",
  dead: "does not work on the site: its address must start with /img/ or https://"
};

/**
 * @param {string} body   Markdown of the post, without its front matter
 * @param {{cover?: string, mdx?: boolean}} o  mdx: `<img src="...">` counts too
 *        (in a .md post the site ignores HTML)
 * @returns {Array<{kind: string, line: number, url: string, message: string}>}
 *   every picture, `kind` as in kindOf (a "site" one has no message: whether the
 *   file exists is for the caller to say), and every "wikilink"; `line` counts
 *   from 1 in `body`, 0 is the cover
 */
export function checkImages(body, {cover, mdx = false} = {}) {
  const source = String(body ?? "");
  const found = [];
  const picture = (url, line) => {
    const kind = kindOf(url);
    const name = url ? `"${shorten(url)}"` : "without an address";
    found.push({
      kind,
      line,
      url,
      message: kind === "site" ? "" : `the picture ${name} ${TEXT[kind]}`
    });
  };
  if (cover) picture(String(cover), 0);

  const tree = parser.parse(source);
  const addresses = new Map(); // [name]: address, for ![alt][name]
  const collect = node => {
    if (node.type === "definition" && !addresses.has(node.identifier))
      addresses.set(node.identifier, node.url);
    node.children?.forEach(collect);
  };
  collect(tree);
  const visit = node => {
    const line = node.position?.start.line ?? 1;
    if (node.type === "image") picture(node.url, line);
    else if (node.type === "imageReference")
      picture(addresses.get(node.identifier) ?? "", line);
    else if (node.type === "html" && mdx) {
      for (const m of node.value.matchAll(
        /<img\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)')/gi
      ))
        picture(m[1] ?? m[2], line + newlines(node.value.slice(0, m.index)));
    } else if (node.type === "text") {
      for (const m of node.value.matchAll(/!?\[\[/g)) {
        const embed = m[0].startsWith("!");
        found.push({
          kind: "wikilink",
          line: line + newlines(node.value.slice(0, m.index)),
          url: "",
          message: `"${m[0]}" is Obsidian's way to write ${
            embed ? "a picture" : "a link"
          }: readers will see the brackets`
        });
      }
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  return found;
}

/** `/img/my%20fig.png` -> `/img/my fig.png`: the name of the file */
export function decodePath(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path; // a plain % in the name
  }
}

const newlines = text => text.split("\n").length - 1;
