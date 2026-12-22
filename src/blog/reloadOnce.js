// A post body that cannot be downloaded usually means the site was published
// again while this tab was open: the old file is gone, and a reload fetches the
// new page. Do that once per post. The mark is set before the reload and only
// removed when a body has loaded, so a file that stays unavailable never makes
// the page reload in a loop.
const key = slug => "post-reload:" + slug;

/** Reloads the page unless that was already tried (or cannot help: offline, or
 *  no storage to remember it in). @returns {boolean} whether it reloads */
export function reloadOnce(slug, win = window) {
  try {
    if (win.navigator.onLine === false) return false;
    if (win.sessionStorage.getItem(key(slug))) return false;
    win.sessionStorage.setItem(key(slug), "1");
  } catch {
    return false; // storage is blocked
  }
  win.location.reload();
  return true;
}

export function bodyLoaded(slug, win = window) {
  try {
    win.sessionStorage.removeItem(key(slug));
  } catch {
    // storage is blocked: nothing was stored either
  }
}
