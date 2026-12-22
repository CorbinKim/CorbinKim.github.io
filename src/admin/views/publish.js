// Publish / delete dialogs: one atomic commit through the GitHub API, then
// follow the Pages deploy workflow until the site is live.
import {h, append, clear} from "../dom.js";
import {IMAGES_DIR, POSTS_DIR, SITE_URL} from "../config.js";
import {checkImages, decodePath} from "../../../plugins/post-images.js";
import {setDraftFlag, stringify} from "../frontmatter.js";
import {
  cleanTags,
  finalizeBody,
  draftImageNames,
  finalizeCover,
  isBlankBody,
  isValidSlug,
  mapLimit,
  redirectsAfterRename,
  rewriteImageDir,
  suggestSlug
} from "../postprocess.js";
import {isHidden} from "../posts.js";
import {deleteDraft, listImages} from "../store.js";
import {createDialog} from "../ui.js";

/** The copy in the private drafts repository (if any) must not outlive the
 *  story; failures only leave a stale draft there, never block the publish. */
function removeSyncedCopy(ctx, id) {
  ctx.sync?.remove(id).catch(() => {});
}

/** A problem the owner can fix (shown as-is, not a bug). */
class UserError extends Error {}

/** The dialogs stay open for a while: another tab may save a newer version of
 *  the story meanwhile, which must be neither overwritten nor thrown away. */
function assertCurrent(isCurrent) {
  if (!isCurrent())
    throw new UserError(
      "Nothing was changed: another tab has a newer version of this story. Continue there, or reload this page to load that version here."
    );
}

const KEPT_NOTE =
  "Another tab saved a newer version of this story in the meantime. It was kept as a draft.";

const DOT = {pending: "○", active: "…", done: "✓", fail: "✗"};

function oneLine(text, max = 72) {
  const s = String(text).replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

/** The files one publish commits: the post, plus every image it references.
 *  When an edited post gets a new slug (its link changes) the commit also moves
 *  the post file and its picture folder, and the old address is kept as a
 *  `redirect_from` entry so old links still reach the post. */
async function buildFiles(draft, slug, gh) {
  const renamed = draft.kind === "edit" && !!draft.slug && slug !== draft.slug;
  const names = draftImageNames(draft);
  const stored = new Map(
    (await listImages(draft.id)).map(i => [i.name, i.blob])
  );
  const missing = names.filter(n => !stored.has(n));
  if (missing.length) {
    throw new UserError(
      `These images are no longer stored in this browser: ${missing.join(
        ", "
      )}. ` + "Delete them from the story and insert them again."
    );
  }
  const path =
    renamed || !draft.path ? `${POSTS_DIR}/${slug}${draft.ext}` : draft.path;

  let body = finalizeBody(draft.body, slug);
  let cover = finalizeCover(draft.cover, slug);
  const extra = {...draft.extra};
  const deletes = [];
  const moved = new Map(); // new path -> bytes of a picture that moves with the post
  if (renamed) {
    body = rewriteImageDir(body, draft.slug, slug);
    cover = rewriteImageDir(cover, draft.slug, slug);
    extra.redirect_from = redirectsAfterRename(
      extra.redirect_from,
      draft.slug,
      slug
    );
    deletes.push(draft.path);
    const oldDir = `${IMAGES_DIR}/${draft.slug}`;
    const pictures = await gh.listTree(oldDir);
    await mapLimit(pictures, 4, async f => {
      const {bytes} = await gh.readBytes(f.path);
      moved.set(
        `${IMAGES_DIR}/${slug}/${f.path.slice(oldDir.length + 1)}`,
        bytes
      );
    });
    deletes.push(...pictures.map(f => f.path));
  }

  const text = stringify({
    data: {
      ...extra,
      title: draft.title.trim(),
      date: draft.date,
      excerpt: draft.excerpt.trim(),
      tags: cleanTags(draft.tags),
      cover: cover || undefined,
      draft: isHidden(draft) ? true : undefined
    },
    body
  });
  const writes = [{path, text}];
  for (const name of names) {
    const target = `${IMAGES_DIR}/${slug}/${name}`;
    moved.delete(target); // a fresh upload of the same name wins
    writes.push({
      path: target,
      bytes: new Uint8Array(await stored.get(name).arrayBuffer())
    });
  }
  for (const [target, bytes] of moved) writes.push({path: target, bytes});
  return {path, writes, deletes, renamed};
}

/** What the owner must fix before publishing (`problems`) and what they should
 *  know (`warnings`). */
function reviewOf(draft) {
  const problems = [];
  const warnings = [];
  if (!draft.title.trim()) problems.push("Add a title.");
  if (isBlankBody(draft.body)) problems.push("The story is empty.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date || ""))
    problems.push("Pick a valid date.");
  const pictures = checkImages(draft.body, {
    cover: draft.cover,
    mdx: draft.ext === ".mdx"
  });
  for (const {kind, line, message} of pictures) {
    if (kind === "site" || kind === "draft") continue;
    const text = `${line ? `Line ${line}` : "Cover"}: ${message}.`;
    if (kind === "https" || kind === "wikilink") warnings.push(text);
    else problems.push(`${text} Remove it and add the picture again.`);
  }
  return {
    problems,
    warnings,
    // the visual editor shows no line numbers
    linesNote: pictures.some(p => p.line && p.message && p.kind !== "draft")
      ? "Line numbers count in Markdown mode (button “Markdown”)."
      : ""
  };
}

/** Pictures the story takes from the site (/img/...) must be there: a missing
 *  one would stop the build of the whole site (tools/check-posts.js). */
async function assertPicturesExist(draft, gh) {
  const pictures = checkImages(draft.body, {
    cover: draft.cover,
    mdx: draft.ext === ".mdx"
  }).filter(p => p.kind === "site");
  if (!pictures.length) return;
  const files = new Set((await gh.listTree("public/img")).map(f => f.path));
  const missing = pictures.filter(({url}) => {
    const file = `public${url.split(/[?#]/)[0]}`;
    return !files.has(file) && !files.has(decodePath(file));
  });
  if (missing.length)
    throw new UserError(
      `Nothing was changed: these pictures are not on the site (any more): ${missing
        .map(({line, url}) => `${url} (${line ? `line ${line}` : "cover"})`)
        .join(", ")}. Remove them and add the pictures again.`
    );
}

// ---- progress list ----------------------------------------------------------------

function progressList(steps) {
  const items = new Map();
  const el = h(
    "ul",
    {class: "progress"},
    steps.map(([id, label]) => {
      const dot = h("span", {class: "dot"}, DOT.pending);
      const text = h("span", null, label);
      const li = h("li", null, dot, text);
      items.set(id, {li, dot, text, label});
      return li;
    })
  );
  return {
    el,
    set(id, state, detail) {
      const it = items.get(id);
      it.dot.textContent = DOT[state];
      it.li.className = state === "pending" ? "" : `is-${state}`;
      it.text.textContent = detail ? `${it.label} — ${detail}` : it.label;
    }
  };
}

/** Follows the deploy workflow for `commitSha`. Never throws for a closed
 *  dialog; returns {state, url}. */
async function trackDeploy(gh, commitSha, progress, signal) {
  progress.set("build", "active", "waiting for GitHub Actions");
  let status;
  try {
    status = await gh.getDeployStatus(commitSha, {
      wait: true,
      signal,
      onUpdate: s => {
        if (s.state === "queued") progress.set("build", "active", "queued");
        else if (s.state === "in_progress")
          progress.set("build", "active", "building");
      }
    });
  } catch (err) {
    if (signal.aborted) return {state: "aborted"};
    progress.set(
      "build",
      "fail",
      err.message || "could not read deploy status"
    );
    return {state: "unknown"};
  }
  const actions = `https://github.com/${gh.fullName}/actions`;
  if (status.timedOut) {
    progress.set("build", "active", "still building");
    return {state: "slow", url: status.url || actions};
  }
  switch (status.state) {
    case "success":
      progress.set("build", "done", "built");
      progress.set("live", "done", "deployed");
      return {state: "success", url: status.url};
    case "failure":
      progress.set("build", "fail", "the build failed");
      return {state: "failure", url: status.url || actions};
    case "cancelled":
      progress.set("build", "done", "replaced by a newer deploy");
      return {state: "cancelled", url: status.url || actions};
    default:
      progress.set(
        "build",
        "fail",
        status.reason === "no-permission"
          ? "this token cannot read deploy status"
          : "no deploy run found"
      );
      return {state: "unknown", url: actions};
  }
}

function resultNotice(outcome, {liveUrl, verb, successText}) {
  switch (outcome.state) {
    case "success":
      return h(
        "p",
        {class: "notice"},
        successText ||
          `${verb} and live. Browsers cache the site for up to 10 minutes; this link skips that.`
      );
    case "failure":
      return h(
        "p",
        {class: "notice is-warn"},
        "Your change is saved on GitHub but the site build failed, so the live site is unchanged. ",
        h(
          "a",
          {href: outcome.url, target: "_blank", rel: "noopener noreferrer"},
          "Open the build log ↗"
        )
      );
    case "cancelled":
      return h(
        "p",
        {class: "notice"},
        "A newer publish replaced this deploy; your change is included in it."
      );
    case "slow":
      return h(
        "p",
        {class: "notice"},
        "Saved to GitHub. The build is taking longer than usual, so I stopped watching. Check ",
        h(
          "a",
          {href: outcome.url, target: "_blank", rel: "noopener noreferrer"},
          "the Actions tab ↗"
        ),
        "."
      );
    case "unknown":
      return h(
        "p",
        {class: "notice"},
        "Saved to GitHub. I could not confirm the deploy, check ",
        h(
          "a",
          {href: outcome.url, target: "_blank", rel: "noopener noreferrer"},
          "the Actions tab ↗"
        ),
        "."
      );
    default:
      return null;
  }
}

// ---- publish ------------------------------------------------------------------------

/** @param {() => boolean} isCurrent  false once another tab changed the story
 *  @returns {Promise<{published: boolean}>} resolves when the dialog closes */
export function openPublish(
  ctx,
  draft,
  {onCommitted, returnFocus, isCurrent = () => true}
) {
  return new Promise(resolve => {
    const gh = ctx.gh;
    const isEdit = draft.kind === "edit";
    const verb = isEdit ? "Updated" : "Published";
    const ac = new AbortController();
    let running = false;
    let published = false;
    let chosenSlug = draft.slug || suggestSlug(draft.title, draft.date);

    const dlg = createDialog({
      title: isEdit ? "Update story" : "Publish story",
      returnFocus,
      canClose: () => !running,
      onClose: () => {
        ac.abort();
        resolve({published});
      }
    });

    function closeButton(label = "Close") {
      return h(
        "button",
        {class: "btn", type: "button", onclick: dlg.close},
        label
      );
    }

    // ---- 1. review ----------------------------------------------------------------
    async function showReview() {
      running = false;
      clear(dlg.body);
      clear(dlg.actions);
      dlg.setTitle(isEdit ? "Update story" : "Publish story");

      const {problems, warnings, linesNote} = reviewOf(draft);
      const slugInput = h("input", {
        class: "input",
        id: "slug",
        value: chosenSlug,
        spellcheck: false,
        autocapitalize: "off",
        autocomplete: "off"
      });
      const slugMsg = h("p", {class: "mono muted"});
      const renameNote = h("p", {class: "notice hidden"});
      const useTitle = isEdit
        ? h(
            "button",
            {
              class: "btn btn-quiet",
              type: "button",
              onclick: () => {
                slugInput.value = suggestSlug(draft.title, draft.date);
                refresh();
                slugInput.focus();
              }
            },
            "Use the title for the link"
          )
        : null;
      const filesHost = h("ul", {class: "files"});
      const go = h(
        "button",
        {class: "btn btn-primary", type: "button"},
        isEdit ? "Update" : "Publish"
      );

      const names = draftImageNames(draft);
      function refresh() {
        const slug = slugInput.value.trim();
        chosenSlug = slug;
        const ok = isValidSlug(slug);
        slugMsg.textContent = ok
          ? `${SITE_URL.replace("https://", "")}/blog/${slug}`
          : "Use lowercase letters, numbers and single hyphens (a-z, 0-9, -).";
        slugMsg.style.color = ok ? "" : "var(--danger)";
        const renamed = isEdit && ok && slug !== draft.slug;
        renameNote.classList.toggle("hidden", !renamed);
        renameNote.textContent = renamed
          ? `The link changes from /blog/${draft.slug} to /blog/${slug}. The post and its pictures move to the new name, and the old link keeps working: visitors who open it are sent to the new one.`
          : "";
        clear(filesHost);
        const path = renamed
          ? `${POSTS_DIR}/${slug}${draft.ext}`
          : draft.path || `${POSTS_DIR}/${slug || "…"}${draft.ext}`;
        filesHost.append(
          h("li", null, renamed ? `${draft.path} → ${path}` : path)
        );
        if (renamed)
          filesHost.append(
            h(
              "li",
              null,
              `${IMAGES_DIR}/${draft.slug}/ → ${IMAGES_DIR}/${slug}/ (its pictures)`
            )
          );
        for (const n of names)
          filesHost.append(h("li", null, `${IMAGES_DIR}/${slug || "…"}/${n}`));
        go.disabled = !ok || problems.length > 0;
      }
      slugInput.addEventListener("input", refresh);
      refresh();

      append(dlg.body, [
        h(
          "p",
          {class: "muted"},
          `One commit to ${gh.branch} on ${gh.fullName}. The site rebuilds automatically, about a minute.`
        ),
        isHidden(draft)
          ? h(
              "p",
              {class: "notice"},
              "This story is set to stay hidden: it is saved to GitHub but not listed or reachable on the site until you switch it on again."
            )
          : null,
        problems.length
          ? h(
              "ul",
              {class: "error"},
              problems.map(p => h("li", null, p))
            )
          : null,
        warnings.length
          ? h(
              "ul",
              {class: "notice is-warn review-warnings"},
              warnings.map(w => h("li", null, w))
            )
          : null,
        linesNote ? h("p", {class: "muted small"}, linesNote) : null,
        h(
          "label",
          {class: "field", for: "slug"},
          h("span", null, isEdit ? "Link (slug)" : "Slug (URL)"),
          slugInput
        ),
        slugMsg,
        useTitle,
        renameNote,
        filesHost
      ]);
      dlg.actions.append(closeButton("Cancel"), go);
      go.addEventListener("click", () => run(slugInput.value.trim()));
      slugInput.addEventListener("keydown", e => {
        if (
          e.key === "Enter" &&
          !go.disabled &&
          !(e.isComposing || e.keyCode === 229)
        ) {
          e.preventDefault();
          go.click();
        }
      });
      if (!isEdit) slugInput.focus();
    }

    // ---- 2. run ---------------------------------------------------------------------
    async function run(slug) {
      running = true;
      clear(dlg.body);
      clear(dlg.actions);
      dlg.setTitle(isEdit ? "Updating…" : "Publishing…");
      const progress = progressList([
        ["commit", "Saving to GitHub"],
        ["build", "Building the site"],
        ["live", "Live"]
      ]);
      dlg.body.append(progress.el);
      progress.set("commit", "active");

      let commitSha = null;
      let movedFrom = ""; // the old slug when this publish changed the post's link
      try {
        const {path, writes, deletes, renamed} = await buildFiles(
          draft,
          slug,
          gh
        );

        // Compare with what is on GitHub right now (one cheap directory read).
        const entries = await gh.listDir(POSTS_DIR, {missingOk: true});
        if (!isEdit || renamed) {
          if (
            entries.some(
              e => e.name === `${slug}.md` || e.name === `${slug}.mdx`
            )
          )
            throw new UserError(
              `A post called “${slug}” already exists. Choose a different slug.`
            );
        }
        if (renamed) {
          const known = await ctx.getPublished().catch(() => []);
          if (
            known.some(
              p => p.slug !== draft.slug && p.redirectFrom?.includes(slug)
            )
          )
            throw new UserError(
              `“${slug}” is an earlier link of another post, which would stop working. Choose a different slug.`
            );
        }
        // what is on GitHub now, and what the owner knows to be there
        let remote = entries.find(e => e.path === draft.path)?.sha ?? null;
        let known = isEdit ? draft.baseSha : null;
        const askIfChanged = () => {
          if (remote === known) return;
          const go = confirm(
            remote
              ? "This post was changed on GitHub after you opened it here.\n\nOverwrite those changes with your version?"
              : "This post was deleted or renamed on GitHub after you opened it here.\n\nPublish it again?"
          );
          if (!go) throw new UserError("Cancelled: nothing was changed.");
          known = remote;
        };
        if (isEdit) askIfChanged();

        await assertPicturesExist(draft, gh);

        const message = `${isEdit ? "Update" : "Publish"}: ${oneLine(
          draft.title
        )}${renamed ? ` (link: ${draft.slug} → ${slug})` : ""}`;
        let res;
        while (!res) {
          assertCurrent(isCurrent);
          // a renamed post must not land on a post that appeared meanwhile
          const expected = renamed ? {[path]: null} : {};
          expected[isEdit ? draft.path : path] = known;
          try {
            res = await gh.commitFiles({
              message,
              writes,
              deletes,
              expected
            });
          } catch (err) {
            if (err.code !== "CHANGED") throw err;
            if (err.path !== draft.path)
              throw new UserError(
                `A post called “${slug}” already exists. Choose a different slug.`
              );
            remote = err.actual; // changed since we looked: ask (again)
            askIfChanged();
          }
        }
        movedFrom = renamed ? draft.slug : "";
        published = true;
        const finished = isCurrent();
        onCommitted?.();
        if (finished) {
          await deleteDraft(draft.id);
          removeSyncedCopy(ctx, draft.id);
        } else dlg.body.append(h("p", {class: "notice"}, KEPT_NOTE));

        if (res.noChanges) {
          progress.set("commit", "done", "already up to date");
          progress.set("build", "done", "nothing to build");
          progress.set("live", "done");
          running = false;
          dlg.actions.append(closeButton("Done"));
          return;
        }
        commitSha = res.commitSha;
        progress.set("commit", "done", commitSha.slice(0, 7));
      } catch (err) {
        running = false;
        progress.set("commit", "fail");
        dlg.body.append(h("p", {class: "error"}, err.message || String(err)));
        dlg.actions.append(
          closeButton(),
          h(
            "button",
            {class: "btn", type: "button", onclick: showReview},
            "Back"
          )
        );
        return;
      }

      // The change is on GitHub: nothing left to protect, so the dialog may be
      // closed while the site builds (closing just stops watching).
      running = false;
      dlg.setTitle("Saved, building…");
      dlg.actions.append(closeButton("Close (keep building)"));
      const outcome = await trackDeploy(gh, commitSha, progress, ac.signal);
      if (outcome.state === "aborted") return;
      clear(dlg.actions);
      const liveUrl = `${SITE_URL}/blog/${slug}?v=${commitSha.slice(0, 7)}`;
      dlg.setTitle(
        outcome.state === "failure" ? "Saved, build failed" : `${verb}`
      );
      const hidden = isHidden(draft);
      const notice = resultNotice(outcome, {
        liveUrl,
        verb,
        successText: hidden
          ? `${verb}. The story is hidden, so it is not shown on the site.`
          : undefined
      });
      if (notice) dlg.body.append(notice);
      if (movedFrom && !hidden && outcome.state === "success")
        dlg.body.append(
          h(
            "p",
            {class: "muted"},
            `The old link /blog/${movedFrom} now forwards to /blog/${slug}.`
          )
        );
      dlg.actions.append(closeButton("Done"));
      if (
        !hidden &&
        (outcome.state === "success" || outcome.state === "cancelled")
      ) {
        dlg.actions.append(
          h(
            "a",
            {
              class: "btn btn-primary",
              href: liveUrl,
              target: "_blank",
              rel: "noopener noreferrer"
            },
            "View post ↗"
          )
        );
      }
    }

    showReview();
  });
}

// ---- delete --------------------------------------------------------------------------

/** @param {() => boolean} isCurrent  false once another tab changed the story
 *  @returns {Promise<{deleted: boolean}>} */
export function openDelete(
  ctx,
  draft,
  {onCommitted, returnFocus, isCurrent = () => true}
) {
  return new Promise(resolve => {
    const gh = ctx.gh;
    const ac = new AbortController();
    let running = false;
    let deleted = false;

    const dlg = createDialog({
      title: "Delete post from the site",
      returnFocus,
      canClose: () => !running,
      onClose: () => {
        ac.abort();
        resolve({deleted});
      }
    });

    const cancel = h(
      "button",
      {class: "btn", type: "button", onclick: dlg.close},
      "Cancel"
    );
    const go = h(
      "button",
      {class: "btn btn-danger", type: "button"},
      "Delete post"
    );
    dlg.body.append(
      h(
        "p",
        null,
        "This removes ",
        h("strong", null, draft.title || draft.slug),
        ` (${draft.path}) and the images under ${IMAGES_DIR}/${draft.slug}/ from the site. The commit stays in GitHub's history, so it can be restored.`
      )
    );
    if (draft.localEdits) {
      dlg.body.append(
        h(
          "p",
          {class: "muted"},
          "Your unpublished edits to this post in this browser are discarded too."
        )
      );
    }
    dlg.actions.append(cancel, go);

    go.addEventListener("click", async () => {
      running = true;
      clear(dlg.body);
      clear(dlg.actions);
      dlg.setTitle("Deleting…");
      const progress = progressList([
        ["commit", "Saving to GitHub"],
        ["build", "Rebuilding the site"],
        ["live", "Live"]
      ]);
      dlg.body.append(progress.el);
      progress.set("commit", "active");
      let commitSha;
      try {
        const images = await gh.listTree(`${IMAGES_DIR}/${draft.slug}`);
        let res;
        let known = draft.baseSha;
        while (!res) {
          assertCurrent(isCurrent);
          try {
            res = await gh.commitFiles({
              message: `Delete: ${oneLine(draft.title || draft.slug)}`,
              deletes: [draft.path, ...images.map(i => i.path)],
              expected: known ? {[draft.path]: known} : {}
            });
          } catch (err) {
            if (err.code !== "CHANGED") throw err;
            if (!err.actual)
              throw new UserError(
                "This post is no longer on GitHub: it was already deleted or renamed. Nothing was changed."
              );
            if (
              !confirm(
                "This post was changed on GitHub after you opened it here.\n\nDelete it anyway?"
              )
            )
              throw new UserError("Cancelled: nothing was changed.");
            known = err.actual;
          }
        }
        deleted = true;
        const finished = isCurrent();
        onCommitted?.();
        if (!finished) dlg.body.append(h("p", {class: "notice"}, KEPT_NOTE));
        // a post deleted straight from the list may have no draft in this browser
        if (draft.id && finished) {
          await deleteDraft(draft.id);
          removeSyncedCopy(ctx, draft.id);
        }
        commitSha = res.commitSha;
        progress.set("commit", "done", commitSha.slice(0, 7));
      } catch (err) {
        running = false;
        progress.set("commit", "fail");
        dlg.body.append(h("p", {class: "error"}, err.message || String(err)));
        dlg.actions.append(
          h(
            "button",
            {class: "btn", type: "button", onclick: dlg.close},
            "Close"
          )
        );
        return;
      }
      running = false;
      dlg.setTitle("Deleted, rebuilding…");
      dlg.actions.append(
        h(
          "button",
          {class: "btn", type: "button", onclick: dlg.close},
          "Close (keep building)"
        )
      );
      const outcome = await trackDeploy(gh, commitSha, progress, ac.signal);
      if (outcome.state === "aborted") return;
      clear(dlg.actions);
      dlg.setTitle("Deleted");
      const notice = resultNotice(outcome, {verb: "Deleted"});
      if (notice) dlg.body.append(notice);
      dlg.actions.append(
        h(
          "button",
          {class: "btn btn-primary", type: "button", onclick: dlg.close},
          "Done"
        )
      );
    });
  });
}

// ---- hide / show --------------------------------------------------------------------------

/** Hide a published post from the site (`draft: true`) or show it again, by
 *  changing one front matter line and committing just that file.
 *  @returns {Promise<{changed: boolean}>} */
export function openVisibility(ctx, post, hidden, {onCommitted, returnFocus}) {
  return new Promise(resolve => {
    const gh = ctx.gh;
    const ac = new AbortController();
    let running = false;
    let changed = false;
    const verb = hidden ? "Hide" : "Show";

    const dlg = createDialog({
      title: hidden ? "Hide post from the site" : "Show post on the site",
      returnFocus,
      canClose: () => !running,
      onClose: () => {
        ac.abort();
        resolve({changed});
      }
    });

    const cancel = h(
      "button",
      {class: "btn", type: "button", onclick: dlg.close},
      "Cancel"
    );
    const go = h(
      "button",
      {class: "btn btn-primary", type: "button"},
      hidden ? "Hide post" : "Show post"
    );
    dlg.body.append(
      h(
        "p",
        null,
        hidden
          ? [
              h("strong", null, post.title || post.slug),
              " will disappear from the Writing list, its page stops working, and it leaves the feed, the sitemap and search. "
            ]
          : [
              h("strong", null, post.title || post.slug),
              " will be listed on the site again, with its page, feed entry and search. "
            ],
        hidden
          ? "This is not a privacy setting: the text stays in the public GitHub repository. You can show it again at any time."
          : ""
      )
    );
    dlg.actions.append(cancel, go);

    go.addEventListener("click", async () => {
      running = true;
      clear(dlg.body);
      clear(dlg.actions);
      dlg.setTitle(hidden ? "Hiding…" : "Showing…");
      const progress = progressList([
        ["commit", "Saving to GitHub"],
        ["build", "Rebuilding the site"],
        ["live", "Live"]
      ]);
      dlg.body.append(progress.el);
      progress.set("commit", "active");
      let commitSha;
      try {
        const {text, sha} = await gh.readText(post.path);
        const next = setDraftFlag(text, hidden);
        if (next === null) {
          throw new UserError(
            "The front matter of this post cannot be edited automatically. Open the post and use its switch instead."
          );
        }
        if (next === text) {
          progress.set(
            "commit",
            "done",
            "already " + (hidden ? "hidden" : "shown")
          );
          progress.set("build", "done", "nothing to build");
          progress.set("live", "done");
          running = false;
          dlg.actions.append(
            h(
              "button",
              {class: "btn", type: "button", onclick: dlg.close},
              "Done"
            )
          );
          return;
        }
        const res = await gh.commitFiles({
          message: `${verb}: ${oneLine(post.title || post.slug)}`,
          writes: [{path: post.path, text: next}],
          expected: {[post.path]: sha}
        });
        changed = true;
        onCommitted?.();
        commitSha = res.commitSha;
        progress.set("commit", "done", commitSha.slice(0, 7));
      } catch (err) {
        running = false;
        progress.set("commit", "fail");
        dlg.body.append(h("p", {class: "error"}, err.message || String(err)));
        dlg.actions.append(
          h(
            "button",
            {class: "btn", type: "button", onclick: dlg.close},
            "Close"
          )
        );
        return;
      }
      running = false;
      dlg.setTitle(hidden ? "Hidden, rebuilding…" : "Shown, rebuilding…");
      dlg.actions.append(
        h(
          "button",
          {class: "btn", type: "button", onclick: dlg.close},
          "Close (keep building)"
        )
      );
      const outcome = await trackDeploy(gh, commitSha, progress, ac.signal);
      if (outcome.state === "aborted") return;
      clear(dlg.actions);
      dlg.setTitle(hidden ? "Hidden" : "Shown");
      const notice = resultNotice(outcome, {
        verb: hidden ? "Hidden" : "Shown",
        successText: hidden
          ? "Hidden: the post is no longer on the live site. Browsers cache the site for up to 10 minutes."
          : "Shown: the post is live again. Browsers cache the site for up to 10 minutes."
      });
      if (notice) dlg.body.append(notice);
      dlg.actions.append(
        h(
          "button",
          {class: "btn btn-primary", type: "button", onclick: dlg.close},
          "Done"
        )
      );
    });
  });
}
