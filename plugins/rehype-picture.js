// Rehype plugin (build time): blog pictures get their size and a WebP copy.
//
//   <img src="/img/blog/<slug>/fig.png" alt="" loading="lazy">
//     -> <picture>
//          <source type="image/webp" srcset="/img/blog/<slug>/fig.png.720w.webp 720w, ..." sizes="...">
//          <img src="/img/blog/<slug>/fig.png" alt="" loading="lazy" width="1528" height="1006">
//        </picture>
//
// The WebP files and the sizes come from tools/blog-images.js (`images`).
// The original stays the <img> src, so browsers without WebP, feed readers
// and the Publish plugin's paths are unaffected. Pictures that are not under
// /img/blog/ (or not found) are left alone. Runs after rehype-figure, which
// strips the editor's #w=..,align=.. fragment from src.
import {srcSet} from "../tools/blog-images.js";

// the article column: 42rem (672px) with 24px padding on each side below that
export const ARTICLE_SIZES = "(max-width: 720px) calc(100vw - 48px), 672px";

const isImg = node => node.type === "element" && node.tagName === "img";

/** <picture> (or the bare <img> when there is no WebP) for `img` given its
 *  info from blogImages.get(); mutates the img's properties. */
export function pictureFor(img, info, sizes = ARTICLE_SIZES) {
  const props = (img.properties = img.properties || {});
  if (props.width == null && props.height == null) {
    props.width = info.width;
    props.height = info.height;
  }
  if (!info.variants.length) return img;
  return {
    type: "element",
    tagName: "picture",
    properties: {},
    children: [
      {
        type: "element",
        tagName: "source",
        properties: {type: "image/webp", srcSet: srcSet(info.variants), sizes},
        children: []
      },
      img
    ]
  };
}

export default function rehypePicture({images, sizes = ARTICLE_SIZES} = {}) {
  return async tree => {
    if (!images) return;
    const found = []; // [parent, index, img]
    (function walk(node) {
      if (!node.children) return;
      if (node.type === "element" && node.tagName === "picture") return;
      node.children.forEach((child, i) => {
        if (isImg(child)) found.push([node, i, child]);
        else walk(child);
      });
    })(tree);
    await Promise.all(
      found.map(async ([parent, i, img]) => {
        const info = await images.get(img.properties && img.properties.src);
        if (info) parent.children[i] = pictureFor(img, info, sizes);
      })
    );
  };
}
