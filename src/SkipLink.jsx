import React from "react";

/* First stop of the Tab key: past the navigation, to <main id="main">. Hidden
   until it has the focus (Home.scss). */
export default function SkipLink() {
  return (
    <a className="mt-skip" href="#main">
      Skip to content
    </a>
  );
}
