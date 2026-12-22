// Names for the parts of the visual editor that come from Crepe as bare icons or
// fields, for people who hear the page instead of seeing it. (Crepe takes a label
// for its floating toolbar only.)
import {editorViewOptionsCtx} from "@milkdown/kit/core";
import {tableBlockConfig} from "@milkdown/kit/component/table-block";

const TABLE = {
  add_row: "Add a row here",
  add_col: "Add a column here",
  delete_row: "Delete the row",
  delete_col: "Delete the column",
  align_col_left: "Align the column left",
  align_col_center: "Align the column center",
  align_col_right: "Align the column right",
  col_drag_handle: "Column: click for options, drag to move",
  row_drag_handle: "Row: click for options, drag to move"
};

/** Editor config: the text itself, and the buttons around a table (a <title>
 *  inside the icon names the button and is its tooltip as well). */
export function nameParts(ctx) {
  ctx.update(editorViewOptionsCtx, prev => ({
    ...prev,
    attributes: {"aria-label": "Story text"}
  }));
  ctx.update(tableBlockConfig.key, prev => ({
    ...prev,
    renderButton: type =>
      prev
        .renderButton(type)
        .replace(/<svg\b[^>]*>/, svg => `${svg}<title>${TABLE[type]}</title>`)
  }));
}

const FIELDS = [
  [".cm-content", "Code or formula"],
  [".caption-input", "Caption of the picture"],
  [".link-edit .input-area", "Link address"],
  [".language-picker .search-input", "Search language"],
  [".milkdown-latex-inline-edit button", "Apply the formula"]
];

/** The other fields are drawn when they are needed: name each as it appears.
 *  @returns {() => void} stop */
export function nameFields(root) {
  let frame = 0;
  const run = () => {
    frame = 0;
    for (const [selector, name] of FIELDS)
      for (const el of root.querySelectorAll(`${selector}:not([aria-label])`))
        el.setAttribute("aria-label", name);
  };
  const observer = new MutationObserver(() => {
    if (!frame) frame = requestAnimationFrame(run);
  });
  observer.observe(root, {childList: true, subtree: true});
  run();
  return () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
