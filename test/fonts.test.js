// Self-hosted fonts: no third-party font host anywhere, the editor's policy
// allows fonts only from itself.
import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {adminPolicy} from "../tools/admin-csp.js";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");

test("no page or stylesheet loads Google Fonts", () => {
  for (const file of [
    "../index.html",
    "../admin/index.html",
    "../src/admin/preview.js",
    "../src/fonts.css"
  ]) {
    assert.doesNotMatch(read(file), /fonts\.(googleapis|gstatic)\.com/, file);
  }
});

test("editor CSP: fonts and styles only from the site itself", () => {
  const policy = adminPolicy().join("; ");
  assert.doesNotMatch(policy, /googleapis|gstatic/);
  assert.match(policy, /font-src 'self' data:(;|$)/);
  assert.match(policy, /style-src 'self' 'unsafe-inline'(;|$)/);
});

test("fonts.css: variable Montserrat + IBM Plex Mono, all from @fontsource", () => {
  const imports = [...read("../src/fonts.css").matchAll(/@import "([^"]+)"/g)];
  assert.deepEqual(
    imports.map(m => m[1]),
    [
      "@fontsource-variable/montserrat/wght.css",
      "@fontsource/ibm-plex-mono/400.css",
      "@fontsource/ibm-plex-mono/500.css",
      "@fontsource/ibm-plex-mono/600.css"
    ]
  );
  for (const [, spec] of imports) {
    const css = fs.readFileSync(
      new URL(`../node_modules/${spec}`, import.meta.url),
      "utf8"
    );
    const faces = css.match(/@font-face/g).length;
    assert.equal(css.match(/font-display: swap/g).length, faces, spec);
  }
});

test("the site's font stacks use the variable Montserrat first", () => {
  for (const file of [
    "../src/home/Home.scss",
    "../src/blog/Blog.scss",
    "../src/admin/admin.css"
  ]) {
    assert.match(
      read(file),
      /"Optimistic VF", "Montserrat Variable", "Montserrat",/,
      file
    );
  }
  assert.match(
    fs.readFileSync(
      new URL(
        "../node_modules/@fontsource-variable/montserrat/wght.css",
        import.meta.url
      ),
      "utf8"
    ),
    /font-family: 'Montserrat Variable';[^}]*font-weight: 100 900;/
  );
});
