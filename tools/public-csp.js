// Content-Security-Policy of the public pages (home, posts, 404). They share
// their origin with the /admin/ editor, which holds a publish-capable GitHub
// token, so no script may run here except the site's own files. The editor page
// has its own policy (tools/admin-csp.js).
//
// GitHub Pages cannot send headers, so this is a <meta> tag. 'unsafe-inline' is
// for STYLES only (KaTeX and React set style attributes). A post that loads
// pictures, frames or scripts from another site needs that site listed here.

const GISCUS = "https://giscus.app";

/** @param {{giscus?: boolean}} o  giscus: comments are on (src/data/site.js) */
export function publicPolicy({giscus = false} = {}) {
  const extra = giscus ? " " + GISCUS : "";
  return [
    "default-src 'self'",
    `script-src 'self'${extra}`,
    `style-src 'self' 'unsafe-inline'${extra}`,
    "img-src 'self' data:",
    "font-src 'self' data:",
    ...(giscus ? [`frame-src ${GISCUS}`] : []),
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'"
  ];
}

/** Vite plugin: the policy as the first tag in <head> of the public HTML (build
 *  only: the dev server needs inline scripts for hot reload). The post pages
 *  and 404.html are copies of the built index.html, so they carry it too. */
export function publicCspMeta(policy) {
  return {
    name: "public-csp-meta",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (ctx.path !== "/index.html") return html;
        return {
          html,
          tags: [
            {
              tag: "meta",
              attrs: {
                "http-equiv": "Content-Security-Policy",
                content: policy.join("; ")
              },
              injectTo: "head-prepend"
            }
          ]
        };
      }
    }
  };
}
