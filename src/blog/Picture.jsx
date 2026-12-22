import React from "react";

// the article column (same value as plugins/rehype-picture.js uses for body
// pictures): 42rem (672px), 24px padding on each side below that
export const ARTICLE_SIZES = "(max-width: 720px) calc(100vw - 48px), 672px";

/* A blog picture with the WebP copies made at build time (see
   tools/blog-images.js): <picture> with a WebP <source> and the original as
   the <img>, which also carries the size so the page does not jump while it
   loads. `image` is {width, height, srcSet} (srcSet "" when there is no
   WebP) or null for a picture the build knows nothing about: then it is a
   plain <img>. `className` goes on the outer element. */
export default function Picture({src, image, sizes, className, ...imgProps}) {
  const sized = image ? {width: image.width, height: image.height} : {};
  if (!image || !image.srcSet) {
    return <img className={className} src={src} {...sized} {...imgProps} />;
  }
  return (
    <picture className={className}>
      <source type="image/webp" srcSet={image.srcSet} sizes={sizes} />
      <img src={src} {...sized} {...imgProps} />
    </picture>
  );
}
