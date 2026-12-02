/* cik-v14: how the Transactions table sorts and spots dates (pure; used by
 * app/dispo-table.jsx in the browser and by dispo.test.mjs). */
/** A cell as a date (ms), or null. "8/17" takes the year the sheet was read. */
export function dateOf(s, year) {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?(?:\s+at\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?)?$/i.exec(String(s || "").trim());
  if (!m) return null;
  const y = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : year;
  let hr = m[4] ? +m[4] % 12 : 0;
  if (m[6] && m[6].toLowerCase() === "p") hr += 12;
  const t = Date.UTC(y, +m[1] - 1, +m[2], hr, m[5] ? +m[5] : 0);
  const d = new Date(t);
  return d.getUTCMonth() === +m[1] - 1 && d.getUTCDate() === +m[2] ? t : null;
}

/** A cell as money or a number, or null. "95K" is 95,000. */
export function moneyOf(s) {
  const m = /^(-)?\$?\s*(\d[\d,]*(?:\.\d+)?)\s*(k)?$/i.exec(String(s || "").trim());
  if (!m) return null;
  const n = Number(m[2].replace(/,/g, "")) * (m[3] ? 1000 : 1);
  return Number.isFinite(n) ? (m[1] ? -n : n) : null;
}

/* Sort key: [0, number] for dates and money, [1, text] for words, [2] for blank. */
export function sortKey(s, year) {
  if (!s) return [2, 0];
  const d = dateOf(s, year);
  if (d !== null) return [0, d];
  const n = moneyOf(s);
  if (n !== null) return [0, n];
  return [1, s.toLowerCase()];
}

/* cik-v15: a finished section ("Closed Assignments", "Terminated - on the
   line") is left out of "Open deals", the table's first view. */
export const isClosedSection = name => /^\s*(closed|terminated)\b/i.test(String(name || ""));
