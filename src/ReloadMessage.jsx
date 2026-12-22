import React from "react";

function reload(event) {
  event.preventDefault(); // the href alone only scrolls when it has a #hash
  window.location.reload();
}

/** "<children> Reload the page" as an alert. */
export default function ReloadMessage({children}) {
  return (
    <p role="alert">
      {children}{" "}
      <a href={window.location.pathname} onClick={reload}>
        Reload the page
      </a>
    </p>
  );
}
