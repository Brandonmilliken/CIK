/* cik-v14: read a Google Sheet as CIK Office's own Google "robot" (a service
 * account). Copied from Jarvis v186 (lib/google-sheets.js), plus a choice of
 * values as the sheet shows them ("$20,000", "7/27/2026") for pages that show
 * a sheet exactly as it looks.
 *
 * GOOGLE_SERVICE_ACCOUNT_JSON in Vercel holds the robot's key file (the JSON
 * Google Cloud gives you). The sheet's owner shares the sheet with the
 * robot's email as a Viewer; nothing else is needed, and the sheet stays
 * private. The robot asks only for read access (spreadsheets.readonly), so
 * even a sheet shared with it as an editor can't be changed from here.
 *
 * No library: the sign-in is a JWT signed with the key (RS256, Node's own
 * crypto), traded at Google's token address for an hour-long access token.
 * Only Google's two addresses are ever called.
 */
import { createSign } from "node:crypto";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://sheets.googleapis.com/v4/spreadsheets/";
const SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";
const TIMEOUT_MS = 20000;

/** The robot's key from Vercel, checked. Throws without ever printing it. */
export function robotKey(raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
  if (!raw) throw new Error("no Google robot key is set (GOOGLE_SERVICE_ACCOUNT_JSON)");
  let k;
  try { k = JSON.parse(raw); } catch { throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON isn't the key file's JSON (paste the whole file)"); }
  if (!k || typeof k.client_email !== "string" || typeof k.private_key !== "string" || !/BEGIN PRIVATE KEY/.test(k.private_key)) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email or private_key (paste the whole key file)");
  }
  return { email: k.client_email, key: k.private_key };
}

/** The robot's email, or null. Never throws (for "share the sheet with …" hints). */
export function robotEmail(raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
  try { return robotKey(raw).email; } catch { return null; }
}

const b64url = v => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

/** The signed sign-in request. Pure (given the time). */
export function signedAssertion({ email, key }, nowSec = Math.floor(Date.now() / 1000)) {
  const head = b64url({ alg: "RS256", typ: "JWT" });
  const body = b64url({ iss: email, scope: SCOPE, aud: TOKEN_URL, iat: nowSec, exp: nowSec + 3600 });
  const signer = createSign("RSA-SHA256");
  signer.update(`${head}.${body}`);
  return `${head}.${body}.${signer.sign(key).toString("base64url")}`;
}

async function timed(fetchImpl, url, opts) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try { return await fetchImpl(url, { ...opts, signal: ctl.signal, cache: "no-store" }); }
  finally { clearTimeout(t); }
}

let cached = null;   // { token, until }
export function __resetTokenForTests() { cached = null; }

async function accessToken({ fetchImpl = fetch, now = Date.now() } = {}) {
  if (cached && cached.until > now + 60000) return cached.token;
  const assertion = signedAssertion(robotKey(), Math.floor(now / 1000));
  const res = await timed(fetchImpl, TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }).toString(),
  });
  const d = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) {
    /* Google's own short reason ("invalid_grant"), never the key. */
    throw new Error(`Google refused the robot's sign-in (HTTP ${res.status}${d.error ? ", " + String(d.error).slice(0, 60) : ""})`);
  }
  cached = { token: d.access_token, until: now + (Number(d.expires_in) || 3600) * 1000 };
  return cached.token;
}

async function api(path, params, { fetchImpl = fetch } = {}) {
  const token = await accessToken({ fetchImpl });
  const url = API + path + (params ? "?" + params.toString() : "");
  const res = await timed(fetchImpl, url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 403 || res.status === 404) {
    throw new Error(`Google says the robot can't open that sheet (HTTP ${res.status}). Share the sheet with ${robotKey().email} as a Viewer.`);
  }
  if (!res.ok) throw new Error(`Google Sheets answered HTTP ${res.status}`);
  return res.json();
}

/** The sheet's tab names, in order (hidden tabs included). */
export async function tabNames(sheetId, opts) {
  const d = await api(encodeURIComponent(sheetId), new URLSearchParams({ fields: "sheets.properties.title" }), opts);
  return (d.sheets || []).map(s => s && s.properties && s.properties.title).filter(t => typeof t === "string");
}

/** A1 address of a range on a tab, whatever its name ("Chris S", "Jordan's"). Pure. */
export const rangeOn = (tab, cells) => `'${String(tab).replace(/'/g, "''")}'!${cells}`;

/**
 * Many ranges at once. Returns one 2-D array per range, in order.
 *
 * By default values are unformatted, dates as serial numbers (days since
 * 1899-12-30), so a date shown as "10/1" still has its year. With
 * { formatted: true } every cell comes back as the text the sheet shows.
 */
export async function readRanges(sheetId, ranges, opts = {}) {
  const out = [];
  for (let i = 0; i < ranges.length; i += 60) {          // keep each address a sane length
    const params = opts.formatted
      ? new URLSearchParams({ valueRenderOption: "FORMATTED_VALUE", majorDimension: "ROWS" })
      : new URLSearchParams({ valueRenderOption: "UNFORMATTED_VALUE", dateTimeRenderOption: "SERIAL_NUMBER", majorDimension: "ROWS" });
    for (const r of ranges.slice(i, i + 60)) params.append("ranges", r);
    const d = await api(encodeURIComponent(sheetId) + "/values:batchGet", params, opts);
    for (const v of d.valueRanges || []) out.push(Array.isArray(v.values) ? v.values : []);
  }
  return out;
}
