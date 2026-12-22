import React from "react";
import ReloadMessage from "./ReloadMessage";

/* An error while drawing a page would otherwise leave the whole site blank:
   React removes everything it cannot draw. This shows a short message instead.
   `resetKey`: when it changes (the visitor went to another page), try again. */
export default class ErrorBoundary extends React.Component {
  state = {failed: false};

  static getDerivedStateFromError() {
    return {failed: true};
  }

  componentDidUpdate(before) {
    if (this.state.failed && before.resetKey !== this.props.resetKey)
      this.setState({failed: false});
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="mt mt-blog">
        <section className="mt-section">
          <h1 className="mt-h2">Something went wrong</h1>
          <ReloadMessage>This page could not be shown.</ReloadMessage>
          <p className="mt-muted">
            {/* a full page load on purpose: it starts the app afresh */}
            <a href="/">Go to the home page</a>
          </p>
        </section>
      </main>
    );
  }
}
