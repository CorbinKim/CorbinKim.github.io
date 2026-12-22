// Run: node --test test/reload-once.test.js
import {test} from "node:test";
import assert from "node:assert/strict";
import {bodyLoaded, reloadOnce} from "../src/blog/reloadOnce.js";

function fakeWindow({onLine = true, storage = true} = {}) {
  const items = new Map();
  const win = {
    reloads: 0,
    navigator: {onLine},
    location: {reload: () => win.reloads++},
    sessionStorage: {
      getItem: k => items.get(k) ?? null,
      setItem: (k, v) => items.set(k, v),
      removeItem: k => items.delete(k)
    }
  };
  if (!storage)
    Object.defineProperty(win, "sessionStorage", {
      get() {
        throw new Error("SecurityError");
      }
    });
  return win;
}

test("a post that stays unavailable reloads the page once, not in a loop", () => {
  const win = fakeWindow();
  assert.equal(reloadOnce("a", win), true);
  assert.equal(reloadOnce("a", win), false);
  assert.equal(reloadOnce("a", win), false);
  assert.equal(win.reloads, 1);
  assert.equal(reloadOnce("b", win), true); // each post has its own try
});

test("after the body has loaded, a later failure may reload again", () => {
  const win = fakeWindow();
  reloadOnce("a", win);
  bodyLoaded("a", win);
  assert.equal(reloadOnce("a", win), true);
  assert.equal(win.reloads, 2);
});

test("no reload when offline or when it could not be remembered", () => {
  const offline = fakeWindow({onLine: false});
  assert.equal(reloadOnce("a", offline), false);
  const blocked = fakeWindow({storage: false});
  assert.equal(reloadOnce("a", blocked), false);
  bodyLoaded("a", blocked);
  assert.equal(offline.reloads + blocked.reloads, 0);
});
