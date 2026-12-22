import React from "react";
import {Routes, Route, Navigate} from "react-router";
import Home from "./home/Home";
import BlogPost from "./blog/BlogPost";
import NotFound from "./blog/NotFound";
import ScrollManager from "./ScrollManager";

function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<Home />} />
        {/* No standalone /blog index — the Writing section on the portfolio
          (see home/Writing.jsx, #writing) is the index, so /blog goes there;
          individual posts still get their own permalink here. */}
        <Route path="/blog" element={<Navigate to="/#writing" replace />} />
        <Route path="/blog/:slug" element={<BlogPost />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <ScrollManager />
    </>
  );
}

export default App;
