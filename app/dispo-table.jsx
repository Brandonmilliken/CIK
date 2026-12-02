"use client";
/* cik-v14: the Transactions room's table: the Dispo tab of CIK Ultimate
 * Drive, every column, in the sheet's order (lib/dispo.js reads it).
 *
 * Brandon (2026-12-02): "one big table". Search finds any word in any
 * column; Status narrows to one status; a column heading sorts by it
 * (click again for the other way, a third time for the sheet's order).
 * Money ("$20,000", "95K") and dates ("7/27/2026", "8/17", "7/8/2026 at
 * 11 AM") sort as money and dates; blanks always go last. A closing date in
 * the next 14 days is marked.
 *
 * Read-only: every cell is plain text from the sheet, shown as text.
 */
import { useMemo, useState } from "react";

import { dateOf, sortKey } from "../lib/dispo-sort.js";

const DAY = 86400000;

/* Long text columns wrap; the rest stay on one line. */
const WRAP = /seller|address|note/i;

export default function DispoTable({ columns, rows, readAt, readAtText, today, sheetUrl, problem }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState(null);          // { i, dir: 1 | -1 }

  const year = useMemo(() => new Date(readAt || Date.now()).getUTCFullYear(), [readAt]);
  const statusAt = columns.findIndex(c => c.toLowerCase() === "status");
  const closingCols = useMemo(() => new Set(columns.map((c, i) => (/closing date/i.test(c) ? i : -1)).filter(i => i >= 0)), [columns]);

  const statuses = useMemo(() => {
    if (statusAt < 0) return [];
    const counts = new Map();
    for (const r of rows) { const s = r.c[statusAt] || "(none)"; counts.set(s, (counts.get(s) || 0) + 1); }
    return [...counts].sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows, statusAt]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    let out = rows.filter(r =>
      (!status || (r.c[statusAt] || "(none)") === status) &&
      words.every(w => r.c.some(v => v.toLowerCase().includes(w))));
    if (sort) {
      out = out.map((r, n) => ({ r, n, k: sortKey(r.c[sort.i], year) }));
      out.sort((a, b) => {
        if (a.k[0] !== b.k[0]) return a.k[0] - b.k[0];          // blanks last, either way
        if (a.k[0] === 2) return a.n - b.n;
        const c = a.k[1] < b.k[1] ? -1 : a.k[1] > b.k[1] ? 1 : 0;
        return c * sort.dir || a.n - b.n;
      });
      out = out.map(x => x.r);
    }
    return out;
  }, [rows, q, status, statusAt, sort, year]);

  const sortBy = i => setSort(s => (!s || s.i !== i ? { i, dir: 1 } : s.dir === 1 ? { i, dir: -1 } : null));
  const soon = (i, v) => {
    if (!closingCols.has(i)) return false;
    const d = dateOf(v, year);
    return d !== null && d >= today && d < today + 15 * DAY;
  };

  return (
    <div className="jx-dispo">
      {problem && (
        <div className="jx-card jx-dispo-problem" role="alert">
          <p><strong>The last read of the sheet didn&rsquo;t work:</strong> {problem}</p>
          <p className="jx-dim">This page shows the last good copy. Only admins see this note.</p>
        </div>
      )}
      <div className="jx-filters">
        <input className="jx-search" type="search" value={q} onChange={e => setQ(e.target.value)}
               placeholder="Search seller, address, notes…" aria-label="Search the deals" />
        {statusAt >= 0 && (
          <select className="jx-dispo-status" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status">
            <option value="">Every status ({rows.length})</option>
            {statuses.map(([s, n]) => <option key={s} value={s}>{s} ({n})</option>)}
          </select>
        )}
        <span className="jx-count" aria-live="polite">
          {shown.length === rows.length ? `${rows.length} deal${rows.length === 1 ? "" : "s"}` : `${shown.length} of ${rows.length} deals`}
        </span>
      </div>
      <p className="jx-dispo-meta">
        {readAtText ? <>From the Dispo tab, read {readAtText} PT. </> : null}
        {sheetUrl && <a href={sheetUrl} target="_blank" rel="noopener noreferrer">Open the sheet</a>}
      </p>
      {rows.length === 0 ? (
        <div className="jx-card"><p>The Dispo tab has no deals right now.</p></div>
      ) : (
        <div className="jx-dispo-wrap" tabIndex={0} role="region" aria-label="Deals in disposition">
          <table className="jx-dispo-table">
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={i} scope="col" className={WRAP.test(c) ? "wrap" : undefined}
                      aria-sort={sort && sort.i === i ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
                    <button type="button" onClick={() => sortBy(i)}>
                      {c}<span aria-hidden="true" className="jx-dispo-arrow">{sort && sort.i === i ? (sort.dir === 1 ? " ▲" : " ▼") : ""}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.r}>
                  {r.c.map((v, i) => (
                    <td key={i} className={[WRAP.test(columns[i]) ? "wrap" : "", soon(i, v) ? "soon" : ""].filter(Boolean).join(" ") || undefined}>
                      {v}{soon(i, v) && <span className="jx-dispo-soon"> soon</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length === 0 && <p className="jx-dispo-none">No deals match. Try fewer words, or every status.</p>}
        </div>
      )}
    </div>
  );
}
