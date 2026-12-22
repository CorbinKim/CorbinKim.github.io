import {useLayoutEffect, useRef} from "react";
import {useLocation, useNavigationType} from "react-router";

// The element a #hash names. An address can carry any text there ("/#100%"),
// also text that is not valid percent-encoding.
function hashTarget(hash) {
  const raw = hash.slice(1);
  try {
    return document.getElementById(decodeURIComponent(raw));
  } catch {
    return document.getElementById(raw);
  }
}

// A screen reader says nothing by itself when React swaps the page, and the
// keyboard focus was on a link that is gone. Focusing the new page's heading
// (or that of the section asked for) reads it out and lets Tab go on from there.
function focusHeading(target) {
  const el =
    target?.querySelector("h1, h2") || target || document.querySelector("h1");
  if (!el) return;
  if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
  el.focus({preventScroll: true});
}

/* Where the page is scrolled to, and the focus set to, after a navigation inside
   the app (the browser only does this by itself for full page loads):
   - a link to a new page starts at its top, a link to "/#writing" at that
     section, also on a fresh load of such an address (the browser looks for the
     anchor before React has drawn the page). At once: the smooth scrolling of
     index.css is for moving within a page;
   - Back / Forward: the browser restores the earlier position, so only the
     focus is set.
   Render it after <Routes>, so the new page is in the document already. */
export default function ScrollManager() {
  const {hash, key, pathname} = useLocation();
  const type = useNavigationType();
  const shown = useRef(null); // the path drawn before this navigation

  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = pathname;
    const first = before === null;
    const newPage = !first && before !== pathname;
    const target = hash ? hashTarget(hash) : null;
    if (first || type !== "POP") {
      if (hash)
        target?.scrollIntoView({
          behavior: first || newPage ? "instant" : "auto"
        });
      else if (newPage) window.scrollTo({top: 0, behavior: "instant"});
    }
    if (newPage) focusHeading(target);
  }, [hash, key, pathname, type]);

  return null;
}
