// A post's title for search results, browser tabs and share previews. Used by
// the static post pages (tools/site-feeds.js) and by the app (BlogPost.jsx), so
// both always agree. The heading on the page stays the post's plain title.
//
//   "TSVer" + excerpt, a paper review ->
//   "TSVer Paper Review: Evaluating Fact Verification ... | Corbin Kim"
//
// Many posts are named after a paper's short name, which says little on its
// own. The distinctive words come first because search results cut long titles
// at the end. A title that is long already is kept as it is.
const SHORT_TITLE = 40;

/** Is the post a paper review? Its text then starts with the list
 *  "- Authors: ..." / "- Venue: ...". Takes the text with or without its front
 *  matter. */
export function isPaperReview(source) {
  const body = String(source ?? "").replace(
    /^\uFEFF?---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/,
    ""
  );
  return /^\s*[-*+][ \t]+Authors:[^\n]*\n\s*[-*+][ \t]+Venue:/.test(body);
}

const expands = ({title, excerpt}) =>
  Boolean(excerpt) && title.length <= SHORT_TITLE;

/** <title> / document.title */
export function pageTitle(post, siteName) {
  const {title, excerpt, paperReview} = post;
  const text = expands(post)
    ? `${title}${paperReview ? " Paper Review" : ""}: ${excerpt}`
    : title;
  return `${text} | ${siteName}`;
}

/** og:title / twitter:title: share cards show the site name separately. */
export function shareTitle(post) {
  return expands(post) ? `${post.title}: ${post.excerpt}` : post.title;
}
