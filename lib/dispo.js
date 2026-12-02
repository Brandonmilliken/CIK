/* cik-v14: the Transactions room is read from CIK Ultimate Drive.
 * cik-v15: from its "2026 Files" tab (was the Dispo tab).
 *
 * Brandon (2026-12-02): instead of a first-48-hours checklist, Transactions
 * shows a tab of the "CIK Ultimate Drive" Google Sheet as one big table, to
 * everyone who signs in. Later that day: "instead of dispo use 2026 files".
 * The sheet stays the place deals are changed; CIK Office only reads it.
 *
 * How it gets here: CIK Office's Google robot (lib/google-sheets.js, a
 * read-only service account the sheet is shared with as a Viewer) reads the
 * tab as the sheet shows it ("$20,000", "7/27/2026 at 11 AM"), every few
 * minutes while someone is looking (job "dispo" in lib/refresh.js). The
 * latest copy is kept in one database row, so the page opens at once and
 * still shows the last good copy if Google is slow or the read fails.
 *
 * What is kept:
 *   - the columns of the first header row (found by its "Seller" and
 *     "Address" cells); the sections below repeat it, by position
 *   - the sections: a row with only its first cell filled in is a section
 *     title ("Transactions Pending to Close", "Closed Assignments"), and
 *     every deal under it gets that name in a "Section" column, placed right
 *     after Seller
 *   - every deal row: a seller, or an address with a number in it (a flip can
 *     have no seller). The loose "Interested Buyers" notes and the repeated
 *     header rows are left out. Checkboxes read Yes or blank.
 */
import { sql as neonSql } from "./db.js";
import { readRanges, rangeOn, robotEmail } from "./google-sheets.js";

let sql = neonSql;
export function __setSqlForTests(f) { sql = f; ready = null; }

/* CIK Ultimate Drive (Brandon's link, 2026-12-02). DISPO_SHEET_ID, DISPO_TAB
   and DISPO_GID in Vercel can point it somewhere else. */
export const DISPO_SHEET_ID = "1f7BbyRsGlbPn_x5g8aPezannGb_TTk5fISM241MZMvs";
export const DISPO_TAB = "2026 Files";          // cik-v15 (was "Dispo", gid 274994799)
export const DISPO_GID = "497610739";
export const MAX_ROWS = 1500;
export const MAX_COLS = 40;
const CELLS = "A1:AN1500";              // 40 columns, 1,500 rows
const MAX_CELL = 400;

/** Where the sheet is, and whether the robot's key is set. Pure (given env). */
export function dispoConfig(env = process.env) {
  const id = /^[A-Za-z0-9_-]{20,100}$/.test(String(env.DISPO_SHEET_ID || "")) ? env.DISPO_SHEET_ID : DISPO_SHEET_ID;
  const tab = String(env.DISPO_TAB || "").trim().slice(0, 100) || DISPO_TAB;
  const gid = /^\d{1,12}$/.test(String(env.DISPO_GID || "")) ? env.DISPO_GID : DISPO_GID;
  const robot = robotEmail(env.GOOGLE_SERVICE_ACCOUNT_JSON || "");   // "", not undefined: undefined would fall back to process.env
  return { ok: Boolean(robot), sheetId: id, tab, robot, url: `https://docs.google.com/spreadsheets/d/${id}/edit#gid=${gid}` };
}

/** One cell as text to show: one line, no control characters, Yes for a ticked box, blank for an empty one. Pure. */
export function cellText(v) {
  if (v === true) return "Yes";
  if (v === false || v === null || v === undefined) return "";
  let s = String(v).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^true$/i.test(s)) return "Yes";
  if (/^false$/i.test(s)) return "";
  if (s.length > MAX_CELL) s = s.slice(0, MAX_CELL - 1) + "…";
  return s;
}

/** A1 column letters for a 0-based index (0 → A, 26 → AA). Pure. */
export function colLetter(i) {
  let s = "", n = i + 1;
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

export const SECTION = "Section";

/**
 * The tab's values (rows of cells) → { columns, rows } or null when there is
 * no header row. columns: the header labels, each unique ("Closing date (2)"
 * for the second of two), with "Section" after Seller when the tab has
 * section titles. rows: { r: the sheet's row number, c: cells }. Pure.
 */
export function parseDispo(values) {
  if (!Array.isArray(values)) return null;
  const low = v => cellText(v).toLowerCase();
  let h = -1;
  for (let i = 0; i < Math.min(values.length, 20); i++) {
    const row = Array.isArray(values[i]) ? values[i] : [];
    if (row.some(v => low(v) === "seller") && row.some(v => low(v).includes("address"))) { h = i; break; }
  }
  if (h < 0) return null;
  const head = values[h].slice(0, MAX_COLS).map(cellText);
  let width = head.length;
  while (width > 0 && !head[width - 1]) width--;
  const seen = new Map();
  const cols = head.slice(0, width).map((label, i) => {
    const base = label || `Column ${colLetter(i)}`;
    const k = base.toLowerCase();
    const n = (seen.get(k) || 0) + 1;
    seen.set(k, n);
    return n === 1 ? base : `${base} (${n})`;
  });
  const sellerAt = head.findIndex(v => v.toLowerCase() === "seller");
  const addressAt = head.findIndex(v => v.toLowerCase().includes("address"));

  /* A title: only the first cell filled in (an unticked box counts as empty). */
  const cellsOf = i => (Array.isArray(values[i]) ? values[i] : []).map(cellText);
  const titleOf = c => (c[0] && low(c[0]) !== "seller" && c.slice(1).every(v => !v) ? c[0] : null);
  let section = "";
  for (let i = h - 1; i >= 0; i--) { const t = titleOf(cellsOf(i)); if (t) { section = t; break; } }

  let anyTitle = Boolean(section);
  const found = [];
  for (let i = h + 1; i < values.length && found.length < MAX_ROWS; i++) {
    const c = cellsOf(i);
    const t = titleOf(c);
    if (t) { section = t; anyTitle = true; continue; }
    if (sellerAt >= 0 && low(c[sellerAt]) === "seller") continue;                   // a section's own header row
    const cells = cols.map((_, j) => c[j] || "");
    if (!cells[sellerAt] && !(addressAt >= 0 && /\d/.test(cells[addressAt]))) continue;
    found.push({ r: i + 1, section, c: cells });
  }
  if (!anyTitle) return { columns: cols, rows: found.map(({ r, c }) => ({ r, c })) };
  const at = sellerAt + 1;
  const columns = [...cols.slice(0, at), SECTION, ...cols.slice(at)];
  const rows = found.map(({ r, section: s, c }) => ({ r, c: [...c.slice(0, at), s, ...c.slice(at)] }));
  return { columns, rows };
}

let ready = null;
function ensureTable() {
  if (!ready) {
    ready = sql`create table if not exists dispo_sheet (
      id       smallint primary key default 1 check (id = 1),
      sheet_id text not null,
      columns  jsonb not null,
      rows     jsonb not null,
      read_at  timestamptz not null default now()
    )`
      /* cik-v15: which tab the copy came from, so a copy of another tab is never shown. */
      .then(() => sql`alter table dispo_sheet add column if not exists tab text`)
      .catch(e => { ready = null; throw e; });
  }
  return ready;
}

/** The latest copy: { columns, rows, readAt, sheetId, tab }, or null before the first read. */
export async function getDispo() {
  await ensureTable();
  const r = await sql`select sheet_id, tab, columns, rows, read_at from dispo_sheet where id = 1`;
  if (!r[0]) return null;
  const toJson = v => (typeof v === "string" ? JSON.parse(v) : v);
  return {
    sheetId: r[0].sheet_id,
    tab: r[0].tab || null,
    columns: toJson(r[0].columns) || [],
    rows: toJson(r[0].rows) || [],
    readAt: new Date(r[0].read_at).toISOString(),
  };
}

/**
 * Read the tab and keep it (job "dispo"). A tab without its header row is an
 * error, and the last good copy stays: a renamed column or a cleared tab
 * never blanks the page.
 */
export async function syncDispo({ fetchImpl, env = process.env } = {}) {
  const cfg = dispoConfig(env);
  if (!cfg.ok) throw new Error("no Google robot key is set (GOOGLE_SERVICE_ACCOUNT_JSON)");
  const [values] = await readRanges(cfg.sheetId, [rangeOn(cfg.tab, CELLS)], { formatted: true, ...(fetchImpl ? { fetchImpl } : {}) });
  const parsed = parseDispo(values);
  if (!parsed) throw new Error(`couldn't find the header row (Seller, Address) on the "${cfg.tab}" tab`);
  await ensureTable();
  await sql`insert into dispo_sheet (id, sheet_id, tab, columns, rows, read_at)
            values (1, ${cfg.sheetId}, ${cfg.tab}, ${JSON.stringify(parsed.columns)}::jsonb, ${JSON.stringify(parsed.rows)}::jsonb, now())
            on conflict (id) do update set sheet_id = excluded.sheet_id, tab = excluded.tab, columns = excluded.columns,
              rows = excluded.rows, read_at = excluded.read_at`;
  return { rows: parsed.rows.length, columns: parsed.columns.length };
}
