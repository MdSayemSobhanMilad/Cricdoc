// The real UI is the original single-page app in public/index.html,
// served at '/' by the rewrite in next.config.mjs. This page exists
// only so the App Router has a root route; it is never rendered
// because the beforeFiles rewrite wins.
export default function Page() {
  return null;
}
