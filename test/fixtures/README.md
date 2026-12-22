`posts/` holds copies of six published posts (December 2026).
The tests read these and never `src/blog/posts`: `npm test` runs before every
deploy, so its outcome must not depend on how a new post is written. Whether the
live posts are sound is checked by the build (`tools/check-posts.js`), which
names the file and the line. No need to update the copies when a post changes.
