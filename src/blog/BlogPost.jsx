import React, {useEffect, useState} from "react";
import {Link, useParams} from "react-router";
import "./Blog.scss";
import "./Extras.scss";
import {site} from "../data/site";
import Comments from "./Comments";
import NotFound from "./NotFound";
import Picture, {ARTICLE_SIZES} from "./Picture";
import {getPost} from "./postRegistry";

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
function PostBody({post}) {
  const [Body, setBody] = useState(() => post.body);
  useEffect(() => {
    if (Body) return undefined;
    let cancelled = false;
    post.loadBody().then(
      body => !cancelled && setBody(() => body),
      error =>
        !cancelled &&
        setBody(() => {
          throw error; // surfaces while rendering, as React.lazy's does
        })
    );
    return () => {
      cancelled = true;
    };
  }, [post, Body]);
  return Body ? <Body /> : <div className="mt-article-loading" />;
}

export default function BlogPost() {
  const {slug} = useParams();
  const post = getPost(slug);

  // tab title / history entry: the story's own title (the static page for this
  // URL already carries it for crawlers, see tools/site-feeds.js)
  useEffect(() => {
    if (!post) return undefined;
    const before = document.title;
    document.title = `${post.title} | ${site.name}`;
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
    <main className="mt mt-blog">
      <nav className="mt-nav">
        <Link className="mt-wordmark" to="/">
          {site.name}
        </Link>
        <Link className="mt-nav-back" to="/#writing">
          ← Back
        </Link>
      </nav>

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

      <footer className="mt-footer">
        <small>© {site.name} · NextG Wireless Lab, NC State University</small>
      </footer>
    </main>
  );
}
