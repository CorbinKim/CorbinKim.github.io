// Run: node --test test/roundtrip.test.js
//
// Opens posts in the visual editor's own parser and serialiser, types two
// characters and compares the result with the original: nothing else may change.
// The posts are copies (test/fixtures): Markdown written in another style is
// valid too, and there the editor may change the style but not the meaning.
// This is the editor of src/admin/editor.js itself; only its screen is missing
// (node has no DOM), which the Markdown side does not need.
import {before, test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {registerHooks} from "node:module";
import {ParserReady, SerializerReady} from "@milkdown/kit/core";
import {parserCtx, serializerCtx} from "@milkdown/kit/core";
import {Transform} from "@milkdown/kit/prose/transform";
import {readPost} from "../plugins/post-frontmatter.js";
import {renderBody} from "../src/admin/markdown.js";
import {toSiteMd} from "../src/admin/postprocess.js";

const POSTS = new URL("./fixtures/posts/", import.meta.url);

let parse;
let serialize;

before(async () => {
  registerHooks({
    load: (url, context, next) =>
      url.endsWith(".css")
        ? {format: "module", source: "", shortCircuit: true}
        : next(url, context)
  });
  const {buildCrepe} = await import("../src/admin/editor.js");
  // The least that lets Milkdown start; its timers are DOM events.
  const events = new EventTarget();
  for (const name of [
    "addEventListener",
    "removeEventListener",
    "dispatchEvent"
  ])
    globalThis[name] = events[name].bind(events);
  globalThis.document = {createElement: () => ({}), body: {}};
  const {crepe} = buildCrepe({root: {}, markdown: ""});
  const ready = new Promise(resolve =>
    crepe.editor.use(ctx => async () => {
      await Promise.all([ctx.wait(ParserReady), ctx.wait(SerializerReady)]);
      // after the plugins that wrap the parser (mathenv.js)
      setTimeout(() => resolve(ctx));
    })
  );
  crepe.create().catch(() => {}); // stops where the screen would be drawn
  const ctx = await ready;
  parse = md => ctx.get(parserCtx)(md);
  serialize = doc => toSiteMd(ctx.get(serializerCtx)(doc));
});

/** Two characters typed at the end of the first paragraph. */
function type(doc) {
  let at = -1;
  doc.descendants((node, pos, parent) => {
    if (at < 0 && node.type.name === "paragraph" && parent === doc)
      if (node.lastChild?.isText) at = pos + node.nodeSize - 1;
    return at < 0;
  });
  return new Transform(doc).insert(at, doc.type.schema.text("xy")).doc;
}

/** Padding in tables and spaces at the end of a line are not content. */
const canonical = md =>
  md
    .trim()
    .split("\n")
    .map(line =>
      /^\s*\|/.test(line)
        ? line.replace(/ +/g, " ").replace(/-{3,}/g, "---")
        : line.trimEnd()
    );

test("typing in a post changes nothing else in it", () => {
  let pictures = 0;
  for (const file of fs.readdirSync(POSTS)) {
    const {body} = readPost(fs.readFileSync(new URL(file, POSTS), "utf8"));
    const before = canonical(body);
    const after = canonical(serialize(type(parse(body))));
    const changed = after.filter((line, i) => line !== before[i]);
    assert.equal(after.length, before.length, file);
    assert.equal(changed.length, 1, `${file}:\n${changed.join("\n")}`);
    assert.match(changed[0], /xy$/, file);
    pictures += body.match(/^!\[[^\]]+\]\(/gm)?.length ?? 0;
  }
  assert.ok(pictures > 0, "no picture with alt text in the fixtures");
});

test("Markdown in another style may be rewritten, but reads the same", () => {
  for (const md of [
    "* a\n* b\n    * c\n\n+ d\n\n1) e\n2) f\n",
    "One\n===\n\nTwo\n---\n\n***\n\n__bold__ and _italic_\n",
    'A [link][r], [r] and ![pic][p].\n\n[r]: https://a.org "T"\n[p]: /img/p.png\n',
    "~~~py\nx = 1 # [[a]] $5\n~~~\n\n    indented\n",
    "a | b\n--|:-:\n\\$5 | $z$\n",
    "Line  \nbreak, <https://a.org/x_y>, &copy; and \\$5[^n].\n\n[^n]: Note.\n",
    "Math $$ \\$5 + y $$ inline.\n\n$$\na == b\n$$\n",
    "> [!TIP] Tip\n> > [!WARNING] Nested\n> > deep **marked**\n",
    "![](/img/a.png) ![b](/img/b.png) ![](/img/c.png)\n"
  ]) {
    const saved = serialize(parse(md));
    assert.equal(renderBody(saved), renderBody(md), saved);
    assert.equal(serialize(parse(saved)), saved, "saving again changes it");
  }
});

test("a picture keeps alt text, caption and size apart", () => {
  for (const md of [
    '![A diagram](/img/blog/a/b.png#w=50,align=center "Figure 1")\n',
    '![](/img/blog/a/b.png "Only a caption")\n',
    "![한국어 설명](/img/blog/a/b.png)\n",
    "![1.00](/img/blog/a/b.png)\n",
    "![](/img/blog/a/b.png)\n"
  ])
    assert.equal(serialize(parse(md)), md);
  const {attrs} = parse('![Alt](/a.png "Cap")\n').firstChild;
  assert.deepEqual(
    {...attrs},
    {
      src: "/a.png",
      caption: "Cap",
      ratio: 1,
      alt: "Alt"
    }
  );
});

test("alt text that the Obsidian plugin escapes means the same afterwards", () => {
  const alt = String.raw`\[a\] \*b\* \_c\_ \{d\} \<e\> \| \~ \$5 \= \& \`f\` \\`;
  const doc = parse(`![${alt}](/img/blog/a/b.png)\n`);
  assert.equal(
    doc.firstChild.attrs.alt,
    "[a] *b* _c_ {d} <e> | ~ $5 = & `f` \\"
  );
  assert.ok(parse(serialize(doc)).eq(doc));
});

test("special characters before bold text are escaped once", () => {
  // the text right before a mark takes a path of its own in editor.js
  for (const text of ["a { b } < c $5 ", "a \\\\ { b ", "C:\\\\dir \\* { "]) {
    const doc = parse(`${text}**x**\n`);
    const out = serialize(doc);
    assert.ok(parse(out).eq(doc), out);
    assert.doesNotMatch(out, /(?<!\\)[{}<]/);
  }
});
