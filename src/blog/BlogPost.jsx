import React, {useEffect, useState} from "react";
import {Link, useParams} from "react-router";
import "./Blog.scss";
import "./Extras.scss";
import {site} from "../data/site";
import ReloadMessage from "../ReloadMessage";
import SkipLink from "../SkipLink";
import Comments from "./Comments";
import NotFound from "./NotFound";
import Picture, {ARTICLE_SIZES} from "./Picture";
import {getPost} from "./postRegistry";
import {pageTitle} from "./postTitle";
import {bodyLoaded, reloadOnce} from "./reloadOnce";

function formatDate(iso) {
  if (!iso) return null;
  // "2026-09-21" alone is parsed as UTC midnight, which is the previous evening
  // in US time zones: read a date-only string as a local date instead.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso + "T00:00:00" : iso);
  return d.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
}

// The body is fetched on demand (see postRegistry.js); the placeholder keeps the
// footer from jumping up meanwhile. Not React.lazy + <Suspense>: React 19 keeps
// a fallback on screen for at least 300 ms, even when the body arrives sooner.
// A failed download reloads the page once (reloadOnce.js), then says so.
function PostBody({post}) {
  const [Body, setBody] = useState(() => post.body);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (Body) return undefined;
    let cancelled = false;
    post.loadBody().then(
      body => {
        bodyLoaded(post.slug);
        if (!cancelled) setBody(() => body);
      },
      () => {
        if (!cancelled && !reloadOnce(post.slug)) setFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [post, Body]);
  if (Body) return <Body />;
  return (
    <div className="mt-article-loading">
      {failed && (
        <ReloadMessage>
          The text of this post could not be loaded.
        </ReloadMessage>
      )}
    </div>
  );
}

export default function BlogPost() {
  const {slug} = useParams();
  const post = getPost(slug);

  // tab title / history entry: the same title as this URL's static page
  // (tools/site-feeds.js)
  useEffect(() => {
    if (!post) return undefined;
    const before = document.title;
    document.title = pageTitle(post, site.name);
    return () => {
      document.title = before;
    };
  }, [post]);

  if (!post) {
    return (
      <NotFound
        title="Post not found"
        linkTo="/#writing"
        linkLabel="Back to Writing"
      />
    );
  }

  return (
    <div className="mt mt-blog">
      <SkipLink />
      <nav className="mt-nav" aria-label="Main">
        <Link className="mt-wordmark" to="/">
          {site.name}
        </Link>
        <Link className="mt-nav-back" to="/#writing">
          ← Back
        </Link>
      </nav>

      <main id="main" tabIndex={-1}>
        <article className="mt-article">
          <header className="mt-article-head">
            {post.date && (
              <span className="mt-badge mt-badge--neutral">
                {formatDate(post.date)}
              </span>
            )}
            <h1>{post.title}</h1>
            {post.tags.length > 0 && (
              <div className="mt-post-tags">
                {post.tags.map(t => (
                  <span key={t} className="mt-badge mt-badge--neutral">
                    {t}
                  </span>
                ))}
              </div>
            )}
          </header>

          {post.cover && (
            <figure className="mt-article-cover">
              {/* usually the largest thing on screen: fetch it first */}
              <Picture
                src={post.cover}
                image={post.coverImage}
                sizes={ARTICLE_SIZES}
                alt=""
                fetchPriority="high"
              />
            </figure>
          )}

          <div className="mt-article-body">
            <PostBody key={post.slug} post={post} />
          </div>
        </article>

        <Comments slug={post.slug} />
      </main>

      <footer className="mt-footer">
        <small>© {site.name} · NextG Wireless Lab, NC State University</small>
      </footer>
    </div>
  );
}
