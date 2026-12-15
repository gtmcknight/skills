// Run in a logged-in Chrome tab on https://x.com/<handle> (Claude in Chrome javascript_tool, or the devtools console).
// Scrolls the profile and returns that handle's status IDs, one per line. Save the output as ids.txt.
(async () => {
  const handle = location.pathname.split('/')[1].toLowerCase();
  const ids = new Set();
  for (let i = 0, still = 0; i < 80 && still < 6; i++) {
    const before = ids.size;
    for (const a of document.querySelectorAll('article a[href*="/status/"]')) {
      const m = a.getAttribute('href').match(/^\/([^/]+)\/status\/(\d+)/);
      if (m && m[1].toLowerCase() === handle) ids.add(m[2]);
    }
    still = ids.size === before ? still + 1 : 0;
    window.scrollBy(0, window.innerHeight * 2);
    await new Promise((ok) => setTimeout(ok, 1500));
  }
  return [...ids].join('\n');
})();
