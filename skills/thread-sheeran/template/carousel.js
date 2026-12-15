// From Post Preview for 𝕏 (taylor.fyi/post-preview-for-x, MIT): X's own sizing for a row of 2 to 20 media.
// How x.com sizes a post's row of 2 to 20 photos, ported line for line from X's web client
// (module 323041 in chunk 70794.f946df681fd6c2f6a.js, read 2026-11-30). Pure: aspect ratios in, layout out.
// Heights are a share of the media column's width; each photo keeps its shape up to 0.8 of that width.
(function (root) {
  const CAP = { ratio: 1.24446, offset: 0 }; // the tallest a row gets
  const CAP_COMPACT = { ratio: 0.66, offset: 0 };
  const BASE = 0.68; // the shortest
  const ITEM = 0.8; // the widest one photo gets
  const GAP = 4; // px between photos
  const SHOWN = 0.6699999999999999; // X's literals: 1 - 0.33 of the second photo, 1 - 0.8, 1 - 0.8 * 0.67
  const REST = 0.19999999999999996;
  const BESIDE = 0.4640000000000001;

  const lower = (a, b) => (a.ratio <= b.ratio ? a : b);
  const sum = (xs) => xs.reduce((a, b) => a + b, 0);
  const share = (h, a) => (a == null ? h : Math.min(h * a, ITEM)); // a photo's width at row height h
  const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

  // The height at which every photo fits the width exactly, photos wider than 0.8 held at 0.8.
  function fitAll(as) {
    const ok = as.filter((a) => a != null);
    if (ok.length < 2 || ok.length !== as.length || ok.some((a) => a <= 0)) return null;
    const gaps = GAP * (ok.length - 1);
    let left = ok;
    let held = 0;
    for (let k = 0; k < ok.length; k++) {
      const s = sum(left);
      if (s <= 0) break;
      const h = (1 - ITEM * held) / s;
      if (h <= 0) break;
      const keep = left.filter((a) => h * a <= ITEM);
      if (keep.length === left.length) return { ratio: h, offset: -gaps / s };
      held += left.length - keep.length;
      left = keep;
    }
    return null;
  }

  // How much of the second photo shows beside the first at row height h.
  function secondShows(h, as) {
    const a = share(h, as[0]);
    const b = share(h, as[1]);
    return b <= 0 ? 0 : Math.min(Math.max(1 - a, 0), b) / b;
  }

  // Heights at which the first photo and two thirds of the second fill the width: the row peeks.
  function peek(as) {
    const a0 = as[0] ?? 1;
    const a1 = as[1] ?? 1;
    if (a0 <= 0 || a1 <= 0) return null;
    const has0 = as[0] != null;
    const has1 = as[1] != null;
    const out = [];
    const add = (num, den) => {
      if (den <= 0) return;
      const r = num / den;
      if (r > 0) out.push({ ratio: r, offset: -GAP / den });
    };
    const both = a0 + SHOWN * a1;
    const l = both > 0 ? 1 / both : 0;
    if (l > 0 && (!has0 || l * a0 <= ITEM) && (!has1 || l * a1 <= ITEM)) add(1, both);
    if (has0) {
      const e = SHOWN * a1;
      const i = e > 0 ? REST / e : 0;
      if (i > 0 && i * a0 >= ITEM && (!has1 || i * a1 <= ITEM)) add(REST, e);
    }
    if (has1) {
      const e = a0 > 0 ? BESIDE / a0 : 0;
      if (e > 0 && e * a1 >= ITEM && (!has0 || e * a0 <= ITEM)) add(BESIDE, a0);
    }
    return out.reduce((c, e) => (c == null ? e : lower(c, e)), null);
  }

  function three(e, as, cap) {
    if (1 - secondShows(e.ratio, as) >= 0.33) return e;
    const o = peek(as);
    if (o == null) return e;
    let s = lower(o, cap);
    const firstTwo = as.slice(0, 2).filter((a) => a != null && a > 0);
    if (firstTwo.length) {
      const i = { ratio: Math.min(...firstTwo.map((a) => ITEM / a)), offset: 0 };
      s = lower(s, i.ratio >= e.ratio ? i : e);
    }
    return s.ratio > e.ratio ? s : e;
  }

  // aspects: width / height of each photo, in order (a video uses its poster). Unknown: null.
  function layout(aspects, { compact = false } = {}) {
    const as = aspects.map((a) => (a != null && Number.isFinite(a) && a > 0 ? a : null));
    const cap = compact ? CAP_COMPACT : CAP;
    const base = lower({ ratio: BASE * (compact ? 0.85 : 1), offset: 0 }, cap);
    const f = fitAll(as);
    let h = f == null || f.ratio < base.ratio ? base : lower(f, cap);
    if (as.length === 2) {
      const r = fitAll(as);
      if (!(r == null || r.ratio >= h.ratio || secondShows(h.ratio, as) < 0.33)) h = r;
    } else if (as.length > 2) {
      h = three(h, as, cap);
    }
    const items = as.map((a) => share(h.ratio, a) / h.ratio);
    const pct = round(100 * h.ratio, 4);
    const off = round(h.offset, 3);
    return {
      heightRatio: h.ratio,
      heightOffset: h.offset,
      items, // each photo's box shape (width / height), border included
      overflows: h.ratio * sum(items) > 1 + 1e-6,
      paddingBottom: off === 0 ? `${pct}%` : `calc(${pct}% ${off < 0 ? '-' : '+'} ${Math.abs(off)}px)`,
    };
  }

  // In pixels for a media column `width` px wide.
  function sized(aspects, width, opts) {
    const l = layout(aspects, opts);
    const height = width * l.heightRatio + l.heightOffset;
    return Object.assign(l, { height, widths: l.items.map((a) => height * a), gap: GAP });
  }

  root.X_CAROUSEL = { layout, sized };
})(typeof globalThis !== 'undefined' ? globalThis : self);
