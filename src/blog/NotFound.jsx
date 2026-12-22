import React, {useEffect} from "react";
import {Link} from "react-router-dom";
import "./Blog.scss";
import {site} from "../data/site";

/* Shown for an address the site does not have: any unknown path (GitHub Pages
   answers it with 404.html, the app shell) and an unknown /blog/<slug>. */
export default function NotFound({
  title = "Page not found",
  linkTo = "/",
  linkLabel = "Go to the home page"
}) {
  useEffect(() => {
    const before = document.title;
    document.title = `${title} | ${site.name}`;
    return () => {
      document.title = before;
    };
  }, [title]);

  return (
    <main className="mt mt-blog">
      <nav className="mt-nav">
        <Link className="mt-wordmark" to="/">
          {site.name}
        </Link>
        <Link className="mt-nav-back" to={linkTo}>
          ← Back
        </Link>
      </nav>
      <section className="mt-section">
        <h1 className="mt-h2">{title}</h1>
        <p className="mt-sub">
          <Link to={linkTo}>{linkLabel}</Link>
        </p>
      </section>
    </main>
  );
}
