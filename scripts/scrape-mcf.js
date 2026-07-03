#!/usr/bin/env node
/**
 * scrape-mcf.js — regenerate PayCheck SG's salary benchmarks from live
 * MyCareersFuture postings.
 *
 * Run on your own machine (Node 18+, zero dependencies):
 *
 *   node scripts/scrape-mcf.js                    scrape, write scripts/mcf-dataset.json
 *   node scripts/scrape-mcf.js --apply            ...and update paycheck-sg.html in place
 *   node scripts/scrape-mcf.js --roles "software engineer,data analyst"
 *   node scripts/scrape-mcf.js --pages 5 --delay 600 --min 30
 *   node scripts/scrape-mcf.js --file path/to/paycheck-sg.html --apply
 *
 * How it works: the role list (titles, categories, aliases, current numbers)
 * is read from paycheck-sg.html's DATA block. For each role, the script
 * queries MCF's public search API, keeps postings whose titles actually match
 * the role, converts posted ranges to a monthly midpoint, and computes
 * P10/P25/P50/P75/P90. With --apply, roles that gathered at least --min
 * usable postings get their percentiles (and posting count) written back into
 * the HTML; thinner roles keep their curated numbers. DATA_META is stamped
 * with the scrape date and total posting count, which the app displays.
 *
 * Please be polite to the API: the default 400ms delay is ~2.5 requests/s.
 * The endpoint is public but undocumented — if MCF changes it, the script
 * prints the raw response so you can adjust ENDPOINT / buildBody below.
 */

const fs = require("fs");
const path = require("path");

const ENDPOINT = "https://api.mycareersfuture.gov.sg/v2/search";
const PAGE_SIZE = 100;

function buildBody(search) {
  return { sessionId: "", search };
}

/* ---------------- args ---------------- */
const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf("--" + name);
  return i === -1 ? dflt : args[i + 1];
};
const APPLY = args.includes("--apply");
const PAGES = parseInt(flag("pages", "3"), 10);
const DELAY = parseInt(flag("delay", "400"), 10);
const MIN_N = parseInt(flag("min", "30"), 10);
const HTML_FILE = flag("file", path.join(__dirname, "..", "paycheck-sg.html"));
const ONLY = flag("roles", "").split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
const OUT_JSON = flag("out", path.join(__dirname, "mcf-dataset.json"));

/* ---------------- read the role list out of the app ---------------- */
function loadDataBlock(html) {
  const m = html.match(/\/\* DATA:BEGIN \*\/([\s\S]*?)\/\* DATA:END \*\//);
  if (!m) throw new Error("DATA:BEGIN/DATA:END markers not found in " + HTML_FILE);
  const rolesSrc = m[1].match(/const ROLES = (\[[\s\S]*?\]);/);
  if (!rolesSrc) throw new Error("Could not locate the ROLES array in the DATA block");
  const roles = new Function("return " + rolesSrc[1])();
  return { block: m[0], roles };
}

/* ---------------- fetching ---------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchPage(search, page) {
  // Fixture mode for offline testing: MCF_FIXTURE=path/to/fixture.json
  if (process.env.MCF_FIXTURE) {
    const fix = JSON.parse(fs.readFileSync(process.env.MCF_FIXTURE, "utf8"));
    const all = fix[search] || [];
    return { results: all.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), total: all.length };
  }
  const url = `${ENDPOINT}?limit=${PAGE_SIZE}&page=${page}`;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Accept": "application/json",
          "Origin": "https://www.mycareersfuture.gov.sg",
          "Referer": "https://www.mycareersfuture.gov.sg/",
          "User-Agent": "paycheck-sg-benchmark-refresh (personal, low-volume)",
        },
        body: JSON.stringify(buildBody(search)),
        signal: AbortSignal.timeout(20000),
      });
      if (res.status === 429) { await sleep(5000 * (attempt + 1)); continue; }
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`HTTP ${res.status} for "${search}" p${page}: ${body.slice(0, 300)}`);
      }
      return await res.json();
    } catch (e) {
      if (attempt === 3) throw e;
      await sleep(1000 * 2 ** attempt);
    }
  }
}

/* ---------------- extraction ---------------- */
function monthlyFrom(posting) {
  const sal = posting && posting.salary;
  if (!sal) return null;
  const vals = [sal.minimum, sal.maximum].map(Number).filter(v => v > 0);
  if (!vals.length) return null;
  let mid = vals.reduce((a, b) => a + b, 0) / vals.length;
  const type = ((sal.type && (sal.type.salaryType || sal.type)) || "Monthly").toString().toLowerCase();
  if (type.startsWith("annual") || type.startsWith("year")) mid /= 12;
  if (type.startsWith("hour")) mid *= 44 * 4.33; // hourly postings -> full-time-equivalent month
  if (type.startsWith("day")) mid *= 21.7;
  return mid >= 800 && mid <= 80000 ? mid : null; // sanity clamp
}

function isRelevant(postingTitle, role) {
  const t = " " + String(postingTitle || "").toLowerCase() + " ";
  const names = [role[0].toLowerCase(), ...role[3]];
  if (names.some(n => t.includes(n))) return true;
  const tokens = role[0].toLowerCase().split(" ").filter(w => w.length > 3);
  return tokens.length > 0 && tokens.every(w => t.includes(w));
}

function percentile(sorted, q) {
  const idx = (sorted.length - 1) * q;
  const lo = Math.floor(idx), hi = Math.ceil(idx);
  const v = sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
  return Math.round(v / 50) * 50;
}

async function collectRole(role) {
  const search = role[0].toLowerCase();
  const values = [];
  let seen = 0, dropped = 0;
  for (let page = 0; page < PAGES; page++) {
    const data = await fetchPage(search, page);
    const results = (data && data.results) || [];
    for (const r of results) {
      seen++;
      if (!isRelevant(r.title, role)) { dropped++; continue; }
      const v = monthlyFrom(r);
      if (v === null) { dropped++; continue; }
      values.push(v);
    }
    if (results.length < PAGE_SIZE) break; // last page
    await sleep(DELAY);
  }
  values.sort((a, b) => a - b);
  return {
    title: role[0],
    n: values.length,
    seen,
    dropped,
    p: values.length >= MIN_N
      ? [0.10, 0.25, 0.50, 0.75, 0.90].map(q => percentile(values, q))
      : null,
  };
}

/* ---------------- apply back into the HTML ---------------- */
function rebuildDataBlock(roles, results) {
  const byTitle = Object.fromEntries(results.map(r => [r.title, r]));
  const today = new Date().toISOString().slice(0, 10);
  const scraped = results.filter(r => r.p);
  let totalPostings = 0;
  const lines = roles.map(role => {
    const res = byTitle[role[0]];
    const p = res && res.p ? res.p : role[2];
    const n = res && res.p ? res.n : (role[4] || null);
    if (n) totalPostings += n;
    return "  [" + JSON.stringify(role[0]) + "," + JSON.stringify(role[1]) + ",[" + p.join(",") + "]," +
      JSON.stringify(role[3]) + (n ? "," + n : "") + "],";
  });
  const meta = scraped.length
    ? `const DATA_META = { source: "MyCareersFuture postings (scripts/scrape-mcf.js)", updated: ${JSON.stringify(today)}, postings: ${totalPostings} };`
    : `const DATA_META = { source: "curated estimates from public data (MOM wage tables, GES, portal ranges)", updated: ${JSON.stringify(today)}, postings: null };`;
  return "/* DATA:BEGIN */\n" + meta + "\nconst ROLES = [\n" + lines.join("\n") + "\n];\n/* DATA:END */";
}

/* ---------------- main ---------------- */
(async () => {
  const html = fs.readFileSync(HTML_FILE, "utf8");
  const { block, roles } = loadDataBlock(html);
  const targets = ONLY.length
    ? roles.filter(r => ONLY.includes(r[0].toLowerCase()) || r[3].some(a => ONLY.includes(a)))
    : roles;
  if (!targets.length) { console.error("No roles matched --roles filter."); process.exit(1); }

  console.log(`Scraping ${targets.length} role(s), up to ${PAGES} page(s) x ${PAGE_SIZE} postings each…\n`);
  const results = [];
  for (const [i, role] of targets.entries()) {
    process.stdout.write(`[${String(i + 1).padStart(3)}/${targets.length}] ${role[0].padEnd(32)}`);
    try {
      const res = await collectRole(role);
      results.push(res);
      console.log(res.p
        ? `n=${String(res.n).padStart(4)}  median S$${res.p[2].toLocaleString()}  (P10 ${res.p[0].toLocaleString()} – P90 ${res.p[4].toLocaleString()})`
        : `n=${String(res.n).padStart(4)}  < ${MIN_N} usable postings — keeping curated numbers`);
    } catch (e) {
      results.push({ title: role[0], n: 0, seen: 0, dropped: 0, p: null, error: String(e.message || e) });
      console.log(`ERROR — ${e.message}`);
    }
    await sleep(DELAY);
  }

  fs.writeFileSync(OUT_JSON, JSON.stringify({ scrapedAt: new Date().toISOString(), pages: PAGES, minN: MIN_N, results }, null, 2));
  const ok = results.filter(r => r.p);
  const failed = results.filter(r => r.error);
  console.log(`\nDone. ${ok.length}/${results.length} roles reached n >= ${MIN_N} ` +
    `(${ok.reduce((a, r) => a + r.n, 0).toLocaleString()} usable postings). Report: ${OUT_JSON}`);
  if (failed.length) console.log(`${failed.length} role(s) errored — re-run with --roles to retry just those.`);

  if (APPLY) {
    if (ONLY.length) {
      // partial run: merge new numbers over the existing block, keep everything else
      console.log("(--roles given: applying only the scraped subset, other roles untouched)");
    }
    const updated = html.replace(block, rebuildDataBlock(roles, results));
    fs.writeFileSync(HTML_FILE, updated);
    console.log(`Applied to ${HTML_FILE} — open it and check the "Browse benchmarks" tab.`);
  } else if (ok.length) {
    console.log("Run again with --apply to write these numbers into paycheck-sg.html.");
  }
})().catch(e => { console.error("Fatal:", e.message || e); process.exit(1); });
