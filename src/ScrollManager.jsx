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

/* Where the page is scrolled to after a navigation inside the app (the browser
   only does this by itself for full page loads):
   - a link to a new page starts at its top, a link to "/#writing" at that
     section, also on a fresh load of such an address (the browser looks for the
     anchor before React has drawn the page);
   - Back / Forward: the browser restores the earlier position, so hands off.
   Render it after <Routes>, so the new page is in the document already. */
export default function ScrollManager() {
  const {hash, key, pathname} = useLocation();
  const type = useNavigationType();
  const shown = useRef(null); // the path drawn before this navigation

  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = pathname;
    if (before !== null && type === "POP") return;
    if (hash) {
      hashTarget(hash)?.scrollIntoView();
    } else if (before !== null && before !== pathname) {
      window.scrollTo(0, 0);
    }
  }, [hash, key, pathname, type]);

  return null;
}
