import {test} from "node:test";
import assert from "node:assert/strict";
import {publicCspMeta, publicPolicy} from "../tools/public-csp.js";

const directive = (policy, name) => policy.find(d => d.startsWith(name + " "));

test("public pages run only the site's own scripts", () => {
  assert.equal(directive(publicPolicy(), "script-src"), "script-src 'self'");
  assert.equal(directive(publicPolicy(), "frame-src"), undefined);
});

test("giscus is allowed only when comments are on", () => {
  const policy = publicPolicy({giscus: true});
  assert.equal(
    directive(policy, "script-src"),
    "script-src 'self' https://giscus.app"
  );
  assert.equal(directive(policy, "frame-src"), "frame-src https://giscus.app");
});

test("the policy goes into the portfolio's page, not the editor's", () => {
  const {handler} = publicCspMeta(publicPolicy()).transformIndexHtml;
  const admin = handler("<html>", {path: "/admin/index.html"});
  assert.equal(admin, "<html>");
  const home = handler("<html>", {path: "/index.html"});
  assert.equal(home.tags[0].attrs["http-equiv"], "Content-Security-Policy");
});
