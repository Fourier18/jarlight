/* Jarlight share: Tonight's Sky result card text + share sheet / copy fallback. Agent D. */
(function (JL) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const JAR = '\u{1FAD9}';      // 🫙
  const EMPTY = '\u25AB\uFE0F'; // ▫️
  const DOT = ' \u00B7 ';       // ' · '
  const FINAL_LINE = 'Tonight\u2019s Sky: one calm puzzle a night';

  // 'YYYY-MM-DD' -> '26 Dec' (no leading zero). Falls back to the raw key if it doesn't parse.
  function dateLabel(dateKey) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (!m) return String(dateKey || '');
    const mon = parseInt(m[2], 10), day = parseInt(m[3], 10);
    if (mon < 1 || mon > 12 || day < 1 || day > 31) return String(dateKey);
    return day + ' ' + MONTHS[mon - 1];
  }

  function phaseEmoji(phase, dateKey) {
    if (typeof phase === 'string') return phase;
    if (phase && typeof phase.emoji === 'string') return phase.emoji;
    // No phase given: work it out for the evening of that date if the moon module is loaded.
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateKey || ''));
    if (m && JL.moon && typeof JL.moon.phase === 'function') {
      try {
        const p = JL.moon.phase(new Date(+m[1], +m[2] - 1, +m[3], 21, 0, 0));
        if (p && p.emoji) return p.emoji;
      } catch (e) { /* ignore */ }
    }
    return '';
  }

  function jars(rating) {
    let r = Math.round(Number(rating) || 0);
    r = r < 0 ? 0 : r > 3 ? 3 : r;
    return JAR.repeat(r) + EMPTY.repeat(3 - r);
  }

  // First line only: 'Jarlight · 26 Dec 🌖 · 🫙🫙🫙 · 18 moves (par 15)'
  function dailyLine(o) {
    o = o || {};
    const emoji = phaseEmoji(o.phase, o.dateKey);
    const date = dateLabel(o.dateKey) + (emoji ? ' ' + emoji : '');
    const n = Math.max(0, Math.round(Number(o.moves) || 0));
    let movesTxt = n + (n === 1 ? ' move' : ' moves');
    if (o.par != null && isFinite(o.par)) movesTxt += ' (par ' + Math.round(o.par) + ')';
    return 'Jarlight' + DOT + date + DOT + jars(o.rating) + DOT + movesTxt;
  }

  // Card text: the result line plus a final line with no URL (the URL is added later).
  function dailyText(o) {
    return dailyLine(o) + '\n' + FINAL_LINE;
  }

  function copyFallback(text) {
    const doc = globalThis.document;
    if (!doc || !doc.body || typeof doc.execCommand !== 'function') return false;
    const prevFocus = doc.activeElement;
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.setAttribute('aria-hidden', 'true');
    ta.style.cssText = 'position:fixed;top:0;left:-9999px;width:1px;height:1px;opacity:0;font-size:16px;';
    doc.body.appendChild(ta);
    let ok = false;
    try {
      ta.focus();
      ta.select();
      try { ta.setSelectionRange(0, text.length); } catch (e) { /* iOS needs this; others may not */ }
      ok = !!doc.execCommand('copy');
    } catch (e) { ok = false; }
    doc.body.removeChild(ta);
    try { if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus(); } catch (e) { /* ignore */ }
    return ok;
  }

  // Share sheet first; then the async clipboard; then a hidden textarea + execCommand('copy').
  async function share(text) {
    text = String(text == null ? '' : text);
    const nav = globalThis.navigator;
    if (nav && typeof nav.share === 'function') {
      const data = { text };
      let allowed = true;
      try { if (typeof nav.canShare === 'function') allowed = nav.canShare(data); } catch (e) { allowed = true; }
      if (allowed) {
        try { await nav.share(data); return 'shared'; }
        catch (e) {
          if (e && e.name === 'AbortError') return 'failed'; // the player closed the share sheet
          // any other error (no user gesture, not allowed): fall through to copying
        }
      }
    }
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === 'function') {
      try { await nav.clipboard.writeText(text); return 'copied'; } catch (e) { /* fall through */ }
    }
    try { return copyFallback(text) ? 'copied' : 'failed'; } catch (e) { return 'failed'; }
  }

  JL.share = { dailyText, dailyLine, dateLabel, share, copy: copyFallback };
})(globalThis.JL = globalThis.JL || {});
