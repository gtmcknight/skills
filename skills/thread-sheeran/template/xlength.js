// X's weighted length: links count 23, Latin and common punctuation 1, everything else (CJK, emoji) 2.
// Shared by the preview page (classic script) and scripts/lib.mjs (side-effect import).
globalThis.xLength = function xLength(text) {
  const url = /\bhttps?:\/\/\S+|\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|fun|fyi|io|xyz|ai|dev|app|org|net|co|so|gg|me|sh|tv|to)(?:\/\S*)?/gi;
  const one = [[0x0000, 0x10ff], [0x2000, 0x200d], [0x2010, 0x201f], [0x2032, 0x2037]];
  let n = 0;
  const rest = text.normalize('NFC').replace(url, () => { n += 23; return ''; });
  for (const ch of rest) {
    const c = ch.codePointAt(0);
    n += one.some(([a, b]) => c >= a && c <= b) ? 1 : 2;
  }
  return n;
};
