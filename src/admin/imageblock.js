// The picture block with its alt text.
//
// Crepe's own block has no place for the alt text: it writes the picture's height
// ratio where Markdown keeps the alt (`![1.00](src "caption")`), so opening a
// story and saving it lost every description. Here the alt text is an attribute of
// its own, next to the caption, and it is what the Markdown gets. The ratio
// only lives in the editor (the site sizes pictures by width, see imageopts.js).
import {imageBlockSchema} from "@milkdown/kit/component/image-block";

const isImageBlock = node => node.type.name === "image-block";

export const imageBlockWithAlt = imageBlockSchema.extendSchema(
  original => ctx => {
    const base = original(ctx);
    return {
      ...base,
      attrs: {...base.attrs, alt: {default: "", validate: "string"}},
      // copy and paste inside the editor (toDOM writes every attribute)
      parseDOM: base.parseDOM.map(rule => ({
        ...rule,
        getAttrs: dom => ({
          ...rule.getAttrs(dom),
          alt: dom.getAttribute("alt") || ""
        })
      })),
      parseMarkdown: {
        match: base.parseMarkdown.match,
        runner: (state, node, type) => {
          state.addNode(type, {
            src: node.url,
            caption: node.title ?? "",
            alt: node.alt ?? ""
          });
        }
      },
      toMarkdown: {
        match: isImageBlock,
        runner: (state, node) => {
          const {src, alt, caption} = node.attrs;
          state.openNode("paragraph");
          state.addNode("image", undefined, undefined, {
            title: caption,
            url: src,
            alt
          });
          state.closeNode();
        }
      }
    };
  }
);
