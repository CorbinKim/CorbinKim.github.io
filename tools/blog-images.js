// Build-time WebP copies of blog pictures (public/img/blog/<slug>/<name>).
//
// The Publish plugin writes the original PNG/JPEGs and rewrites them on every
// Update, so the originals stay exactly as they are; this only ADDS smaller
// files to the built site:
//
//   /img/blog/<slug>/<name>.<width>w.webp   (one per width, at most 1440 px)
//
// <name> keeps its extension (fig.png.720w.webp): fig.png and fig.jpg in one
// post are different pictures and need different copies.
//
// plus each original's width/height. plugins/rehype-picture.js turns a post's
// <img> into <picture> (WebP source + the original as fallback, with
// width/height), and the post's cover gets the same treatment through
// plugins/post-frontmatter.js. Nothing is written into public/: the files
// are generated into a cache (node_modules/.cache/blog-images, keyed by the
// original's content) and emitted into the build, or served by the dev server.
//
// Each width is encoded twice, lossy (photos) and near-lossless (diagrams
// and screenshots: sharper and usually smaller), and the smaller one is kept.
// When even that is not smaller than the original, the picture is left as
// the original alone.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const URL_PREFIX = "/img/blog/";
export const MAX_WIDTH = 1440;
// 400: list thumbnails; 720: phone screens and the 672px column at 1x;
// 1440: the column on 2x screens
export const WIDTHS = [400, 720, MAX_WIDTH];
const SOURCE = /\.(png|jpe?g)$/i;
const VERSION = "1"; // bump to regenerate every cached file

/** Widths to generate for an original `width` px wide (ascending). A smaller
 *  step is skipped when it is within 15% of the largest one. */
export function targetWidths(width, widths = WIDTHS, max = MAX_WIDTH) {
  const top = Math.min(width, max);
  const out = widths.filter(w => w < top && w < top * 0.85);
  out.push(top);
  return out;
}

/** "/img/blog/a/b%20c.png#w=50" -> "a/b c.png" (relative to public/img/blog),
 *  or null for anything that is not a picture inside that folder. */
export function blogImagePath(src) {
  if (typeof src !== "string" || !src.startsWith(URL_PREFIX)) return null;
  let rel = src.slice(URL_PREFIX.length).split(/[?#]/)[0];
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return null;
  }
  if (!SOURCE.test(rel)) return null;
  const parts = rel.split("/");
  if (parts.some(p => !p || p === "." || p === "..") || rel.includes("\\"))
    return null;
  return rel;
}

/** URL of one generated width: "/img/blog/a/fig.png" -> "/img/blog/a/fig.png.720w.webp"
 *  (the original URL's encoding is kept). */
export function variantUrl(src, width) {
  return src.split(/[?#]/)[0] + `.${width}w.webp`;
}

/** "a.400w.webp 400w, a.720w.webp 720w" */
export const srcSet = variants =>
  variants.map(v => `${v.url} ${v.width}w`).join(", ");

// a few files at a time (sharp itself is multi-threaded)
function limiter(n) {
  let active = 0;
  const queue = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    const {fn, resolve, reject} = queue.shift();
    fn()
      .then(resolve, reject)
      .finally(() => {
        active--;
        next();
      });
  };
  return fn =>
    new Promise((resolve, reject) => {
      queue.push({fn, resolve, reject});
      next();
    });
}

/**
 * @param {{publicDir: string, cacheDir: string, log?: (msg: string) => void}} o
 * @returns the service: get(src) resolves to
 *   {width, height, variants: [{width, url, file, bytes}]} or null
 */
export function createBlogImages({publicDir, cacheDir, log = () => {}}) {
  const root = path.join(publicDir, "img", "blog");
  const results = new Map(); // src without fragment -> Promise<info|null>
  const files = new Map(); // variant url -> cache file
  const limit = limiter(4);
  let sharpModule;
  const loadSharp = async () =>
    (sharpModule ??= (await import("sharp")).default);

  async function encode(sharp, input, width, file) {
    if (fs.existsSync(file)) return fs.statSync(file).size;
    const resized = () =>
      sharp(input)
        .rotate() // apply EXIF orientation
        .resize({width, withoutEnlargement: true});
    const [lossy, nearLossless] = await Promise.all([
      resized().webp({quality: 80, effort: 5}).toBuffer(),
      resized().webp({nearLossless: true, quality: 60, effort: 5}).toBuffer()
    ]);
    const best = nearLossless.length < lossy.length ? nearLossless : lossy;
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file + ".tmp", best);
    fs.renameSync(file + ".tmp", file);
    return best.length;
  }

  async function build(src, rel) {
    const abs = path.join(root, rel);
    if (!abs.startsWith(root + path.sep) || !fs.existsSync(abs)) return null;
    const sharp = await loadSharp();
    const input = fs.readFileSync(abs);
    const meta = await sharp(input).metadata();
    if (!meta.width || !meta.height) return null;
    const turned = (meta.orientation || 1) >= 5; // 90/270 degrees
    const width = turned ? meta.height : meta.width;
    const height = turned ? meta.width : meta.height;
    const hash = crypto
      .createHash("sha1")
      .update(VERSION)
      .update(input)
      .digest("hex")
      .slice(0, 16);
    const variants = [];
    for (const w of targetWidths(width)) {
      const file = path.join(cacheDir, `${hash}-${w}.webp`);
      const bytes = await encode(sharp, input, w, file);
      variants.push({width: w, url: variantUrl(src, w), file, bytes});
    }
    // no gain: keep the original only
    if (variants[variants.length - 1].bytes >= input.length) {
      log(`${rel}: WebP not smaller, original kept`);
      return {width, height, variants: []};
    }
    for (const v of variants) files.set(v.url, v.file);
    return {width, height, variants};
  }

  return {
    get(src) {
      const rel = blogImagePath(src);
      if (!rel) return Promise.resolve(null);
      const key = src.split(/[?#]/)[0];
      if (!results.has(key)) {
        results.set(
          key,
          limit(() => build(key, rel)).catch(err => {
            log(`${rel}: ${err.message}`);
            return null;
          })
        );
      }
      return results.get(key);
    },
    /** every generated file so far: [{url, file}] */
    async files() {
      await Promise.all(results.values());
      return [...files].map(([url, file]) => ({url, file}));
    },
    /** cache file of a generated URL (dev server) */
    fileFor(url) {
      return files.get(url.split(/[?#]/)[0]) || null;
    }
  };
}

/** Vite plugin: emits the generated files into the build and serves them in
 *  `vite dev` / `vite preview`-less dev. */
export function blogImagesPlugin(images) {
  return {
    name: "blog-images",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || "").split("?")[0];
        if (!url.startsWith(URL_PREFIX) || !url.endsWith(".webp"))
          return next();
        // the URL keeps the Markdown's percent-encoding
        const file = images.fileFor(url) || images.fileFor(decodeURI(url));
        if (!file || !fs.existsSync(file)) return next();
        res.setHeader("Content-Type", "image/webp");
        res.setHeader("Cache-Control", "no-cache");
        fs.createReadStream(file).pipe(res);
      });
    },
    async generateBundle() {
      for (const {url, file} of await images.files()) {
        this.emitFile({
          type: "asset",
          fileName: decodeURIComponent(url.slice(1)),
          source: fs.readFileSync(file)
        });
      }
    }
  };
}
