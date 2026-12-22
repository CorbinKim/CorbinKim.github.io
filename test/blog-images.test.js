// Run: node --test test/blog-images.test.js
//
// Build-time WebP copies of blog pictures (tools/blog-images.js) and the
// <picture> markup made from them (plugins/rehype-picture.js).
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import rehypeStringify from "rehype-stringify";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import {unified} from "unified";
import rehypeFigure from "../plugins/rehype-figure.js";
import rehypePicture, {ARTICLE_SIZES} from "../plugins/rehype-picture.js";
import {frontmatterModule} from "../plugins/post-frontmatter.js";
import {
  blogImagePath,
  blogImagesPlugin,
  createBlogImages,
  srcSet,
  targetWidths,
  variantUrl
} from "../tools/blog-images.js";

test("targetWidths: at most 1440, steps below the original, no near-duplicates", () => {
  assert.deepEqual(targetWidths(3000), [400, 720, 1440]);
  assert.deepEqual(targetWidths(1528), [400, 720, 1440]);
  assert.deepEqual(targetWidths(1470), [400, 720, 1440]);
  assert.deepEqual(targetWidths(788), [400, 788]);
  assert.deepEqual(targetWidths(800), [400, 800]); // 720 is within 15%
  assert.deepEqual(targetWidths(900), [400, 720, 900]);
  assert.deepEqual(targetWidths(440), [440]);
  assert.deepEqual(targetWidths(120), [120]);
});

test("blogImagePath: only PNG/JPEG under /img/blog/, no escaping the folder", () => {
  assert.equal(blogImagePath("/img/blog/a/b.png"), "a/b.png");
  assert.equal(blogImagePath("/img/blog/a/b.JPG#w=50"), "a/b.JPG");
  assert.equal(blogImagePath("/img/blog/a/b%20c.jpeg?x=1"), "a/b c.jpeg");
  for (const bad of [
    "/img/other/b.png",
    "https://x.org/img/blog/a/b.png",
    "/img/blog/a/b.gif",
    "/img/blog/a/b.svg",
    "/img/blog/../x.png",
    "/img/blog/a/%2e%2e/x.png",
    "/img/blog//b.png",
    "/img/blog/a/%E0%A4%A.png",
    undefined
  ]) {
    assert.equal(blogImagePath(bad), null, String(bad));
  }
});

test("variantUrl / srcSet", () => {
  assert.equal(
    variantUrl("/img/blog/a/fig.png#w=5", 720),
    "/img/blog/a/fig.png.720w.webp"
  );
  assert.equal(
    variantUrl("/img/blog/a/x.y.jpeg", 400),
    "/img/blog/a/x.y.jpeg.400w.webp"
  );
  assert.notEqual(
    variantUrl("/img/blog/a/fig.png", 720),
    variantUrl("/img/blog/a/fig.jpg", 720)
  );
  assert.equal(
    srcSet([
      {url: "/a.400w.webp", width: 400},
      {url: "/a.720w.webp", width: 720}
    ]),
    "/a.400w.webp 400w, /a.720w.webp 720w"
  );
});

test("the React cover and the rehype step use the same sizes", () => {
  const jsx = fs.readFileSync(
    new URL("../src/blog/Picture.jsx", import.meta.url),
    "utf8"
  );
  assert.ok(jsx.includes(`export const ARTICLE_SIZES = "${ARTICLE_SIZES}";`));
});

// a temporary public/ with a few pictures
async function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "blog-images-"));
  const blog = path.join(dir, "public", "img", "blog", "post");
  fs.mkdirSync(blog, {recursive: true});
  // a photo-like picture (smooth waves + grain): WebP is much smaller than PNG
  const W = 1600;
  const H = 900;
  const pixels = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      for (let c = 0; c < 3; c++)
        pixels[(y * W + x) * 3 + c] =
          128 +
          90 * Math.sin(x / (9 + c * 4)) * Math.cos(y / (13 + c * 3)) +
          ((x * 31 + y * 17 + c * 7) % 13);
  await sharp(pixels, {raw: {width: W, height: H, channels: 3}})
    .png()
    .toFile(path.join(blog, "big.png"));
  // a repetitive pattern PNG compresses well and WebP does not beat
  const P = 300 * 200 * 3;
  const pattern = Buffer.alloc(P);
  let seed = 1;
  for (let i = 0; i < P; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    pattern[i] = seed >> 23;
  }
  await sharp(pattern, {raw: {width: 300, height: 200, channels: 3}})
    .png()
    .toFile(path.join(blog, "pattern.png"));
  // a JPEG stored sideways (EXIF orientation 6 = rotate 90 degrees)
  await sharp({
    create: {width: 600, height: 300, channels: 3, background: "#808080"}
  })
    .jpeg()
    .withMetadata({orientation: 6})
    .toFile(path.join(blog, "turned.jpg"));
  const images = createBlogImages({
    publicDir: path.join(dir, "public"),
    cacheDir: path.join(dir, "cache")
  });
  return {dir, images};
}

test("createBlogImages: sizes, WebP copies, the original kept when not smaller", async () => {
  const {dir, images} = await fixture();
  try {
    const big = await images.get("/img/blog/post/big.png#w=50");
    assert.equal(big.width, 1600);
    assert.equal(big.height, 900);
    assert.deepEqual(
      big.variants.map(v => v.width),
      [400, 720, 1440]
    );
    assert.equal(big.variants[2].url, "/img/blog/post/big.png.1440w.webp");
    for (const v of big.variants) {
      const meta = await sharp(v.file).metadata();
      assert.equal(meta.format, "webp");
      assert.equal(meta.width, v.width);
      assert.equal(meta.height, Math.round((900 * v.width) / 1600));
    }
    // memoized: the same object for the same picture
    assert.equal(await images.get("/img/blog/post/big.png"), big);

    const pattern = await images.get("/img/blog/post/pattern.png");
    assert.deepEqual(
      {
        width: pattern.width,
        height: pattern.height,
        variants: pattern.variants
      },
      {width: 300, height: 200, variants: []}
    );

    const turned = await images.get("/img/blog/post/turned.jpg");
    assert.deepEqual([turned.width, turned.height], [300, 600]);

    assert.equal(await images.get("/img/blog/post/missing.png"), null);
    assert.equal(await images.get("/img/elsewhere/big.png"), null);

    const files = await images.files();
    assert.deepEqual(
      files.map(f => f.url).sort(),
      [
        "/img/blog/post/big.png.1440w.webp",
        "/img/blog/post/big.png.400w.webp",
        "/img/blog/post/big.png.720w.webp",
        ...turned.variants.map(v => v.url)
      ].sort()
    );
    assert.equal(
      images.fileFor("/img/blog/post/big.png.720w.webp"),
      big.variants[1].file
    );

    // the build emits every file under its URL
    const emitted = [];
    await blogImagesPlugin(images).generateBundle.call({
      emitFile: f => emitted.push(f)
    });
    assert.deepEqual(
      emitted.map(f => f.fileName).sort(),
      files.map(f => f.url.slice(1)).sort()
    );
    assert.ok(emitted.every(f => f.type === "asset" && f.source.length > 0));
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

test("createBlogImages: a second run reuses the cache", async () => {
  const {dir, images} = await fixture();
  try {
    const first = await images.get("/img/blog/post/big.png");
    const stamp = fs.statSync(first.variants[0].file).mtimeMs;
    const again = createBlogImages({
      publicDir: path.join(dir, "public"),
      cacheDir: path.join(dir, "cache")
    });
    const second = await again.get("/img/blog/post/big.png");
    assert.equal(second.variants[0].file, first.variants[0].file);
    assert.equal(fs.statSync(second.variants[0].file).mtimeMs, stamp);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

// rehype-picture with a stand-in for the image service
const fakeImages = {
  async get(src) {
    if (src === "/img/blog/p/a.png")
      return {
        width: 1528,
        height: 1006,
        variants: [
          {width: 720, url: "/img/blog/p/a.720w.webp"},
          {width: 1440, url: "/img/blog/p/a.1440w.webp"}
        ]
      };
    if (src === "/img/blog/p/small.png")
      return {width: 40, height: 20, variants: []};
    return null;
  }
};
const render = async md =>
  String(
    await unified()
      .use(remarkParse)
      .use(remarkRehype)
      .use(rehypeFigure)
      .use(rehypePicture, {images: fakeImages})
      .use(rehypeStringify)
      .process(md)
  );

test("rehype-picture: WebP <source> + the original <img> with its size", async () => {
  const html = await render("![](/img/blog/p/a.png)");
  assert.equal(
    html,
    `<p><picture><source type="image/webp" srcset="/img/blog/p/a.720w.webp 720w, /img/blog/p/a.1440w.webp 1440w" sizes="${ARTICLE_SIZES}"><img src="/img/blog/p/a.png" alt="" loading="lazy" decoding="async" width="1528" height="1006"></picture></p>`
  );
});

test("rehype-picture: captions, the editor's size fragment, links", async () => {
  const figure = await render('![](/img/blog/p/a.png#w=50 "Cap")');
  assert.match(
    figure,
    /^<figure style="width:50%;max-width:100%"><picture><source type="image\/webp" srcset="[^"]+"[^>]*><img src="\/img\/blog\/p\/a\.png" alt="" loading="lazy" decoding="async" width="1528" height="1006"><\/picture><figcaption>Cap<\/figcaption><\/figure>$/
  );
  const linked = await render("[![](/img/blog/p/a.png)](https://x.org)");
  assert.match(linked, /<a href="https:\/\/x\.org"><picture><source /);
});

test("rehype-picture: size only when there is no WebP, other pictures untouched", async () => {
  assert.equal(
    await render("![](/img/blog/p/small.png)"),
    '<p><img src="/img/blog/p/small.png" alt="" loading="lazy" decoding="async" width="40" height="20"></p>'
  );
  assert.equal(
    await render("![](/img/blog/p/gone.png) ![](https://x.org/a.png)"),
    '<p><img src="/img/blog/p/gone.png" alt="" loading="lazy" decoding="async"> <img src="https://x.org/a.png" alt="" loading="lazy" decoding="async"></p>'
  );
  // no service: nothing changes
  const plain = String(
    await unified()
      .use(remarkParse)
      .use(remarkRehype)
      .use(rehypePicture)
      .use(rehypeStringify)
      .process("![](/img/blog/p/a.png)")
  );
  assert.equal(plain, '<p><img src="/img/blog/p/a.png" alt=""></p>');
});

test("front matter module: the cover's size and WebP copies", async () => {
  const source = '---\ntitle: "T"\ncover: "/img/blog/p/a.png"\n---\n\nBody\n';
  const code = await frontmatterModule(source, {images: fakeImages});
  assert.match(
    code,
    /^export default \{"title":"T","cover":"\/img\/blog\/p\/a\.png"\};$/m
  );
  assert.match(
    code,
    /^export const coverImage = \{"width":1528,"height":1006,"srcSet":"\/img\/blog\/p\/a\.720w\.webp 720w, \/img\/blog\/p\/a\.1440w\.webp 1440w"\};$/m
  );
  // no local file paths in the browser's code
  assert.doesNotMatch(code, /cache|node_modules|\.\//);
  for (const [text, images] of [
    [source, undefined],
    ['---\ntitle: "T"\n---\n', fakeImages],
    ['---\ncover: "https://x.org/c.png"\n---\n', fakeImages]
  ]) {
    assert.match(
      await frontmatterModule(text, {images}),
      /^export const coverImage = null;$/m
    );
  }
});
