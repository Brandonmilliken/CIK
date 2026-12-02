/* dispo.test.mjs — cik-v14: the Transactions room is the Dispo tab of CIK
 * Ultimate Drive, read by CIK Office's Google robot, shown as one big table
 * to everyone who signs in. The sheet is never written to. */
import fs from "node:fs";
import { generateKeyPairSync } from "node:crypto";
process.env.DATABASE_URL ||= "postgresql://test:test@localhost.invalid/test";
let p = 0, f = 0;
const ok = (c, m) => { if (c) p++; else { f++; console.log("  FAIL:", m); } };
const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
const read = path => strip(fs.readFileSync(path, "utf8"));

const D = await import("./lib/dispo.js");
const S = await import("./lib/dispo-sort.js");
const G = await import("./lib/google-sheets.js");

/* A made-up tab shaped like the Dispo tab (cik-v14), without its title row:
   the header row (with two "Closing date" columns), loose buyer notes with no
   seller, unticked boxes, then deals. No section titles, so no Section column. */
const HEADER = ["Seller", "Address", "Status", "Important Notes", "Purchase Price", "Dispo Price ", "Rehab", "Possible Assignment ",
  "Estimated ARV", "Disposition Date", "Actively Dispo'd", "Walk through date", "Closing Date", "WS EM", "WS Em Deposited?", "Closing date", "Assigned Date"];
const TAB = [
  HEADER,
  ["", "", "FALSE", "FALSE", "", "", "FALSE", "FALSE", "", "", "FALSE", "", "", "", "FALSE"],
  ["", "Interested Buyers: ", "FALSE", "FALSE", "Follow Up:", "Follow Up:", "FALSE"],
  ["", "Pat Buyer", "FALSE", "FALSE", "Called and texted", "Called and texted", "FALSE"],
  ["Ann Example", "1 Test St, Salem, OR 97301", "Assigned", "Waiting on closing ", "$250,000", "$270,000", "", "$20,000", "", "7/6/2026",
   "TRUE", "7/8/2026 at 11 AM", "7/27/2026", "$10,000", "TRUE", "7/27/2026", "7/8/26"],
  ["Bob Sample", "2 Demo Rd, Vancouver, WA 98685", "Sent", "need walk\ntime", "95K", "$99,900", "NONE", "10K", "?", "8/17", "TRUE", "", "8/17/2026", "", "FALSE"],
  ["", "", "", "", "", "", "", "$0"],
  ["  Cy Novation", "3 Fake Ln, Bend, OR 97701", "Prepped", "Novation", "Sub 2"],
];

/* ---- reading the tab ---- */
const parsed = D.parseDispo(TAB);
ok(parsed && parsed.columns.length === 17 && parsed.columns[0] === "Seller" && parsed.columns[5] === "Dispo Price",
   "the header row is found, every column kept, labels tidied, no Section column without sections");
ok(parsed.columns[12] === "Closing Date" && parsed.columns[15] === "Closing date (2)", "two columns with the same name stay apart");
ok(parsed.rows.length === 3 && parsed.rows.map(r => r.c[0]).join("|") === "Ann Example|Bob Sample|Cy Novation",
   "only deals: buyer notes, blank boxes and empty rows are left out");
ok(parsed.rows[0].r === 5 && parsed.rows[2].r === 8, "each deal keeps its row number in the sheet");
const ann = parsed.rows[0].c, bob = parsed.rows[1].c, cy = parsed.rows[2].c;
ok(ann[10] === "Yes" && ann[14] === "Yes" && bob[14] === "" && ann[11] === "7/8/2026 at 11 AM" && ann[4] === "$250,000",
   "ticked boxes read Yes, unticked are blank, text and money exactly as the sheet shows them");
ok(bob[3] === "need walk time" && cy.length === 17 && cy[16] === "", "notes are one line; short rows are filled out to every column");
ok(D.parseDispo([["Name", "Phone"], ["x", "y"]]) === null && D.parseDispo(null) === null && D.parseDispo([]) === null,
   "no Seller/Address header: nothing (never a page of the wrong thing)");
ok(D.parseDispo([["Seller", "", "Address"], ["s", "mid", "a"]]).columns[1] === "Column B", "an unnamed column is named by its letter");
ok(D.cellText("x".repeat(1000)).length === 400 && D.cellText(true) === "Yes" && D.cellText(null) === "" && D.cellText("a\u0000\u2028b") === "a b",
   "long cells are cut, control characters dropped");
ok(D.colLetter(0) === "A" && D.colLetter(25) === "Z" && D.colLetter(26) === "AA" && D.colLetter(39) === "AN", "column letters");
{
  const many = [HEADER, ...Array.from({ length: 2000 }, (_, i) => ["s" + i, "a"])];
  ok(D.parseDispo(many).rows.length === D.MAX_ROWS, "at most 1,500 deals");
}

/* ---- cik-v15: the 2026 Files tab, in sections ---- */
{
  const H = ["Seller", "Address", "ISA", "OSA", "Dispo'd", "Assigned", "Phone Number", "Email", "Closing Date", "Assignment Fee", "Closing date"];
  const H2 = ["Seller", "Address", "ISA", "OSA", "Actively Dispo'd", "Assigned", "Phone Number", "Email", "Closing Date", "", ""];
  const FILES = [
    ["Transactions Pending to Close"],
    H,
    ["", "", "", "", "FALSE", "FALSE", "", "", "FALSE"],
    ["", "Interested Buyers: "],
    ["", "Pat Buyer", "", "", "FALSE", "FALSE", "(503) 555-0100", "pat@example.com", "Called and texted"],
    ["Ann Example", "1 Test St, Salem, OR 97301", "Mike", "Jacob", "TRUE", "TRUE", "(503) 555-0101", "ann@example.com", "12/4/2026", "$10,000", "12/4/26"],
    ["Assignments Dispo"],
    H2,
    ["Bob Sample", "2 Demo Rd, Vancouver, WA 98685", "Carrie", "", "TRUE", "FALSE", "", "", "12/16/2026"],
    ["Wholetails/Flips in Progress", "", "FALSE", "FALSE"],
    H2,
    ["", "460 Flip Rd, Estacada OR 97023", "", "Jordan", "Flip", "Flip"],
    ["EXIT STRATAGIES"],
    ["Closed Assignments"],
    H2,
    ["Cy Closed", "3 Fake Ln, Bend, OR 97701", "Tony", "", "TRUE", "TRUE", "", "", "1/12/2026"],
    ["Terminated - on the line"],
    H2,
    ["Dee Gone", "4 Gone Way, Salem, OR 97302", "Edgar", "", "TRUE", "FALSE"],
  ];
  const f = D.parseDispo(FILES);
  ok(f.columns.length === 12 && f.columns.slice(0, 3).join("|") === "Seller|Section|Address" && f.columns[4] === "OSA"
     && f.columns[11] === "Closing date (2)", "the first header's columns, with Section right after Seller");
  ok(f.rows.map(r => r.c[0] + "@" + r.c[1]).join("|") ===
     "Ann Example@Transactions Pending to Close|Bob Sample@Assignments Dispo|@Wholetails/Flips in Progress|Cy Closed@Closed Assignments|Dee Gone@Terminated - on the line",
     "each deal gets the section it sits under; repeated headers, buyer notes and empty titles are left out");
  ok(f.rows[2].c[2] === "460 Flip Rd, Estacada OR 97023" && f.rows[2].c[0] === "", "a flip with no seller still counts (it has an address)");
  ok(f.rows[0].c[7] === "(503) 555-0101" && f.rows[0].c[8] === "ann@example.com" && f.rows[0].c[5] === "Yes",
     "contact columns come through (Brandon: everyone sees them)");
  ok(f.rows[0].r === 6 && f.rows[4].r === 19, "row numbers are the sheet's");
  ok(!S.isClosedSection("Transactions Pending to Close") && !S.isClosedSection("On Hold") && !S.isClosedSection("Dead but Hopefully Not Forever")
     && !S.isClosedSection("Active Demands") && S.isClosedSection("Closed Assignments") && S.isClosedSection("Closed Seller Demands")
     && S.isClosedSection("Terminated - on the line") && S.isClosedSection("Terminated by Seller Recision") && !S.isClosedSection(""),
     "Open deals = every section but the Closed and Terminated ones");
}

/* ---- where the sheet is ---- */
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const KEY = JSON.stringify({ client_email: "cik-robot@cik.iam.gserviceaccount.com", private_key: privateKey.export({ type: "pkcs8", format: "pem" }) });
{
  const c0 = D.dispoConfig({});
  ok(!c0.ok && c0.sheetId === "1f7BbyRsGlbPn_x5g8aPezannGb_TTk5fISM241MZMvs" && c0.tab === "2026 Files"
     && c0.url === "https://docs.google.com/spreadsheets/d/1f7BbyRsGlbPn_x5g8aPezannGb_TTk5fISM241MZMvs/edit#gid=497610739",
     "cik-v15: CIK Ultimate Drive's 2026 Files tab, and not ready without the robot's key");
  const c1 = D.dispoConfig({ GOOGLE_SERVICE_ACCOUNT_JSON: KEY });
  ok(c1.ok && c1.robot === "cik-robot@cik.iam.gserviceaccount.com", "ready with the key; the robot's email for the share hint");
  ok(!D.dispoConfig({ GOOGLE_SERVICE_ACCOUNT_JSON: "{oops" }).ok && !D.dispoConfig({ GOOGLE_SERVICE_ACCOUNT_JSON: '{"client_email":"x"}' }).ok,
     "a broken key is not ready (and is never printed)");
  const c2 = D.dispoConfig({ DISPO_SHEET_ID: "abc/../x", DISPO_TAB: "  ", DISPO_GID: "12a" });
  ok(c2.sheetId === D.DISPO_SHEET_ID && c2.tab === "2026 Files" && c2.url.endsWith("#gid=497610739"), "odd overrides are ignored");
  const c3 = D.dispoConfig({ DISPO_SHEET_ID: "A".repeat(44), DISPO_TAB: "Dispo 2027", DISPO_GID: "55" });
  ok(c3.sheetId === "A".repeat(44) && c3.tab === "Dispo 2027" && c3.url.endsWith("#gid=55"), "and good ones are used");
}

/* ---- the read itself: Google's two addresses, read-only, as the sheet shows it ---- */
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = KEY;      // the robot signs in with the key in Vercel's settings
{
  let store = null;
  const calls = [];
  const fakeSql = (strings, ...vals) => {
    const q = strings.join("?");
    calls.push(q);
    if (/^\s*(create|alter) table/i.test(q)) return Promise.resolve([]);
    if (/insert into dispo_sheet/i.test(q)) { store = { sheet_id: vals[0], tab: vals[1], columns: vals[2], rows: vals[3], read_at: new Date("2026-12-02T18:00:00Z") }; return Promise.resolve([]); }
    if (/select sheet_id/i.test(q)) return Promise.resolve(store ? [store] : []);
    throw new Error("unexpected query " + q);
  };
  D.__setSqlForTests(fakeSql);
  G.__resetTokenForTests();
  const urls = [];
  let tab = TAB;
  const fetchImpl = async (url, o) => {
    urls.push({ url: String(url), o });
    if (String(url).startsWith("https://oauth2.googleapis.com/token")) return { ok: true, status: 200, json: async () => ({ access_token: "tok", expires_in: 3600 }) };
    return { ok: true, status: 200, json: async () => ({ valueRanges: [{ values: tab }] }) };
  };
  ok(await D.getDispo() === null, "nothing before the first read");
  const r = await D.syncDispo({ fetchImpl, env: { GOOGLE_SERVICE_ACCOUNT_JSON: KEY } });
  ok(r.rows === 3 && r.columns === 17, "one read keeps 3 deals and 17 columns");
  const u = new URL(urls[1].url);
  ok(urls.length === 2 && urls[0].url === "https://oauth2.googleapis.com/token" && u.host === "sheets.googleapis.com"
     && u.pathname === "/v4/spreadsheets/1f7BbyRsGlbPn_x5g8aPezannGb_TTk5fISM241MZMvs/values:batchGet"
     && u.searchParams.get("ranges") === "'2026 Files'!A1:AN1500" && u.searchParams.get("valueRenderOption") === "FORMATTED_VALUE"
     && urls[1].o.headers.Authorization === "Bearer tok" && !urls[1].o.method,
     "it signs in, then reads A1:AN1500 of the 2026 Files tab as shown, with a plain GET");
  ok(JSON.parse(Buffer.from(urls[0].o.body.match(/assertion=([^&]+)/)[1].split(".")[1], "base64url")).scope === "https://www.googleapis.com/auth/spreadsheets.readonly",
     "the robot only ever asks to read");
  const snap = await D.getDispo();
  ok(snap.columns.length === 17 && snap.rows[1].c[0] === "Bob Sample" && snap.readAt === "2026-12-02T18:00:00.000Z" && snap.sheetId === D.DISPO_SHEET_ID && snap.tab === "2026 Files",
     "the copy comes back as it was kept");
  tab = [["Totally different"], ["a", "b"]];
  let threw = null;
  try { await D.syncDispo({ fetchImpl, env: { GOOGLE_SERVICE_ACCOUNT_JSON: KEY } }); } catch (e) { threw = e.message; }
  ok(threw && /header row/.test(threw) && (await D.getDispo()).rows.length === 3, "a tab without its header is an error, and the last good copy stays");
  threw = null;
  try { await D.syncDispo({ fetchImpl, env: {} }); } catch (e) { threw = e.message; }
  ok(threw && /GOOGLE_SERVICE_ACCOUNT_JSON/.test(threw), "no key: it says what's missing");
  /* Not shared with the robot: Google answers 403, and the error names the robot's email. */
  G.__resetTokenForTests();
  const prev = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = KEY;
  threw = null;
  try {
    await D.syncDispo({ env: { GOOGLE_SERVICE_ACCOUNT_JSON: KEY }, fetchImpl: async url => String(url).includes("oauth2")
      ? { ok: true, status: 200, json: async () => ({ access_token: "t2", expires_in: 3600 }) } : { ok: false, status: 403, json: async () => ({}) } });
  } catch (e) { threw = e.message; }
  if (prev === undefined) delete process.env.GOOGLE_SERVICE_ACCOUNT_JSON; else process.env.GOOGLE_SERVICE_ACCOUNT_JSON = prev;
  ok(threw && threw.includes("Share the sheet with cik-robot@cik.iam.gserviceaccount.com as a Viewer"), "not shared yet: the error says who to share it with");
  ok(calls.every(q => !/delete|drop|truncate/i.test(q)), "nothing is ever deleted");
}

/* ---- sorting ---- */
{
  const y = 2026;
  ok(S.dateOf("7/27/2026", y) === Date.UTC(2026, 6, 27) && S.dateOf("7/8/26", y) === Date.UTC(2026, 6, 8)
     && S.dateOf("8/17", y) === Date.UTC(2026, 7, 17) && S.dateOf("7/8/2026 at 11 AM", y) === Date.UTC(2026, 6, 8, 11)
     && S.dateOf("12/3/2026 at 3:30 PM", y) === Date.UTC(2026, 11, 3, 15, 30) && S.dateOf("7/8/2026 at 12 PM", y) === Date.UTC(2026, 6, 8, 12),
     "dates the way the sheet writes them, times included");
  ok(S.dateOf("Novation", y) === null && S.dateOf("2/30/2026", y) === null && S.dateOf("TBD", y) === null, "words and impossible dates aren't dates");
  ok(S.moneyOf("$20,000") === 20000 && S.moneyOf("95K") === 95000 && S.moneyOf("10K") === 10000 && S.moneyOf("$5,900") === 5900
     && S.moneyOf("-$1,000") === -1000 && S.moneyOf("Sub 2") === null && S.moneyOf("-") === null && S.moneyOf("$10,000 - $20,000") === null,
     "money, with K for thousands");
  const vals = ["$20,000", "", "95K", "Sub 2", "$5,000", "-"];
  const order = vals.map((v, n) => ({ v, n, k: S.sortKey(v, y) })).sort((a, b) => a.k[0] - b.k[0] || (a.k[1] < b.k[1] ? -1 : a.k[1] > b.k[1] ? 1 : 0)).map(x => x.v);
  ok(order.join("|") === "$5,000|$20,000|95K|-|Sub 2|", "money in order, then words, blanks last");
}

/* ---- the room ---- */
const R = await import("./lib/office-rooms.js");
const room = R.roomBySlug("transactions");
ok(room && room.view === "dispo" && !room.list && !room.minRole && R.canSeeRoom(room, "agent") && !R.canEditRoom(room, "leadership"),
   "Transactions is the Dispo view: everyone who signs in sees it, nobody edits it here");
ok(/2026 Files tab of CIK Ultimate Drive/.test(room.blurb) && !/48/.test(room.blurb), "no more first-48-hours checklist (cik-v15: 2026 Files)");
const { MENU } = await import("./lib/office-menu.js");
ok(MENU.flatMap(g => g.rooms).find(r => r.slug === "transactions").blurb === room.blurb, "the menu says the same");
const page = read("app/office/[room]/page.jsx");
ok(/room\.view === "dispo"[\s\S]*?await dispoBody\(user\)/.test(page) && /if \(!cfg\.ok\)/.test(page)
   && /admin\s*\?\s*<p><strong>Transactions needs/.test(page) && /isn&rsquo;t set up yet/.test(page),
   "no key yet: admins see what to set up, everyone else \"isn't set up yet\"");
ok(/const mine = s => s && s\.sheetId === cfg\.sheetId && s\.tab === cfg\.tab \? s : null;/.test(page)
   && /if \(!snap && other\) await runJobNow\("dispo"\);/.test(page) && /tab=\{cfg\.tab\}/.test(page),
   "cik-v15: a copy of the old tab is never shown; the new tab is read at once");
ok(/after\(\(\) => refresh\)/.test(page) && /Promise\.race\(\[refresh, new Promise\(r => setTimeout\(r, 4000\)\)\]\)/.test(page),
   "a stale copy is read again (up to 4 seconds while the page waits, then in the background)");
ok(/if \(admin\) \{\s*const st = await jobSyncStatus\("dispo"\)/.test(page), "only admins see why a read failed");
const refresh = read("lib/refresh.js");
ok(/dispo: \{ leaseSeconds: 60, run: async \(\) => \(await import\("\.\/dispo\.js"\)\)\.syncDispo\(\) \}/.test(refresh)
   && /DISPO_STALE_MS \|\| 5 \* 60 \* 1000/.test(refresh), "job \"dispo\": leased, recorded, runnable from /api/admin/run?job=dispo; five minutes between reads");
const table = read("app/dispo-table.jsx");
ok(!/dangerouslySetInnerHTML/.test(table) && /rel="noopener noreferrer"/.test(table), "cells are shown as text; the sheet link opens safely");
ok(/<input className="jx-search" type="search"/.test(table) && /aria-sort=/.test(table) && /Every status/.test(table),
   "search, a status filter, and sortable headings");
ok(/useState\(sectionAt >= 0 \? OPEN : ""\)/.test(table) && /Open deals \(\{openCount\}\)/.test(table) && /Everything \(\{rows\.length\}\)/.test(table),
   "cik-v15: a Section menu that opens on Open deals, with Everything and each section");
ok(!/sheets\.googleapis\.com\/v4\/spreadsheets\/[^"`]*:(batchUpdate|append|clear)|values\/[^"`]*\?.*valueInputOption/.test(read("lib/google-sheets.js")),
   "the robot's code has no way to write to a sheet");

console.log(`\ndispo: ${p} passed, ${f} failed`);
if (f) process.exit(1);
