// Smoke test of the built site (after `npm run build`): npm run smoke [dir]
//
// Opens home, a post and an unknown address in headless Chrome, plus the cases
// that once left the page blank (a malformed #hash, a post body that cannot be
// downloaded), and looks at what React has drawn. Chrome's own --dump-dom does
// the work, so this needs no package; GitHub's Ubuntu runners have Chrome.
// Elsewhere set CHROME to the browser's path when it is not found.
import {execFile} from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const dir = path.resolve(process.argv[2] || "build");
const CHROMES = [
  process.env.CHROME,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
];
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".webp": "image/webp",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2"
};

/** The build as GitHub Pages serves it: folders by their index.html, 404.html
 *  for the rest. JavaScript files whose name starts with `missing` are gone. */
function serve(missing) {
  const loads = []; // HTML pages asked for
  // address -> file, listed beforehand: a request never becomes a path
  const files = new Map();
  for (const entry of fs.readdirSync(dir, {recursive: true})) {
    const url = "/" + entry.split(path.sep).join("/");
    if (missing && url.startsWith(`/assets/${missing}`)) continue;
    if (fs.statSync(path.join(dir, entry)).isDirectory()) continue;
    files.set(url, path.join(dir, entry));
    if (url.endsWith("/index.html"))
      files.set(url.slice(0, -"index.html".length), path.join(dir, entry));
  }
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url.split("?")[0]);
    const found = files.has(url);
    const file = files.get(url) || path.join(dir, "404.html");
    if (file.endsWith(".html") && !path.extname(url)) loads.push(url);
    res.writeHead(found ? 200 : 404, {
      "Content-Type": TYPES[path.extname(file)] || "application/octet-stream"
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise(resolve =>
    server.listen(0, "127.0.0.1", () =>
      resolve({
        server,
        loads,
        origin: `http://127.0.0.1:${server.address().port}`
      })
    )
  );
}

function dumpDom(chrome, url) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "smoke-"));
  const args = [
    "--headless",
    "--disable-gpu",
    "--no-first-run",
    // the runner's sandbox setup varies; the pages are our own build
    ...(process.env.CI ? ["--no-sandbox"] : []),
    `--user-data-dir=${profile}`,
    "--virtual-time-budget=10000", // waits for requests and timers, not 10 s
    "--dump-dom",
    url
  ];
  return new Promise((resolve, reject) =>
    execFile(
      chrome,
      args,
      {timeout: 30000, killSignal: "SIGKILL", maxBuffer: 1 << 26},
      (err, html) => {
        fs.rmSync(profile, {recursive: true, force: true, maxRetries: 5});
        if (html) resolve(html);
        else reject(err || new Error("Chrome returned nothing"));
      }
    )
  );
}

// ---- what is on the page ----------------------------------------------------
const text = html =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/** What React has drawn: everything in #root (the static <noscript> is not). */
const drawn = html => html.split('<div id="root">')[1] || "";
const headings = html =>
  [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map(m => text(m[1]));
const bodyText = html =>
  text(html.split('class="mt-article-body"')[1]?.split("</article>")[0] || "");

function expect(ok, message) {
  if (!ok) throw new Error(message);
}
function expectHeading(root, title) {
  const h1 = headings(root);
  expect(
    h1.length === 1 && h1[0] === title,
    `one <h1> "${title}" expected, found ${JSON.stringify(h1)}` +
      (root.length < 50 ? " (the page is blank)" : "")
  );
}

async function main() {
  const chrome = CHROMES.find(file => file && fs.existsSync(file));
  if (!chrome) throw new Error("Chrome not found: set CHROME to its path");
  const posts = JSON.parse(
    fs.readFileSync(path.join(dir, "search-index.json"), "utf8")
  );
  const owner = "Corbin Kim";
  const site = await serve();

  const home = root => {
    expectHeading(root, owner);
    const cards = root.split('class="mt-writing-title"').length - 1;
    expect(
      cards === posts.length,
      `${posts.length} posts, ${cards} in the list`
    );
  };
  const checks = {
    home: [site.origin + "/", home],
    "malformed #hash": [site.origin + "/#100%", home],
    "unknown address": [
      site.origin + "/no-such-page",
      root => expectHeading(root, "Page not found")
    ]
  };
  // the newest post is the one most likely to bring something new
  const post = posts[0];
  const title = post?.title.replace(/\s+/g, " ").trim();
  const outage = await serve(post?.slug);
  if (post) {
    const address = `/blog/${encodeURIComponent(post.slug)}/`;
    checks[`post ${post.slug}`] = [
      site.origin + address,
      root => {
        expectHeading(root, title);
        const {length} = bodyText(root);
        expect(
          length > post.text.length / 2,
          `only ${length} characters of text`
        );
      }
    ];
    checks["post body missing"] = [
      outage.origin + address,
      root => {
        expectHeading(root, title);
        expect(
          /role="alert"[\s\S]*Reload the page/.test(root),
          "no message with a reload link"
        );
        const loads = outage.loads.filter(url => url === address).length;
        expect(loads === 2, `page loaded ${loads} times, expected 2`);
      }
    ];
  }

  let failed = 0;
  await Promise.all(
    Object.entries(checks).map(async ([name, [url, check]]) => {
      try {
        check(drawn(await dumpDom(chrome, url)));
        console.log(`ok      ${name}`);
      } catch (err) {
        failed++;
        console.error(`FAILED  ${name}: ${err.message}`);
      }
    })
  );
  site.server.close();
  outage.server.close();
  process.exitCode = failed ? 1 : 0;
}

await main();
