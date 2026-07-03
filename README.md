# Mini Apps

Small, self-contained web apps. Each runs entirely in the browser — open the HTML file directly or serve the folder locally:

```bash
# Using Python
python -m http.server 8000

# Using Node.js
npx serve
```

---

## 💰 PayCheck SG (`paycheck-sg.html`)

Know your worth. A Singapore salary checker and offer-comparison tool, inspired by
[Lowball](https://sglowball.vercel.app/) (featured in The Straits Times) — and built to go further.

**Check my offer** — type a job title (85+ roles with fuzzy alias matching) *or paste the
job description* and let it match the role, pick your experience level, enter the monthly
offer, and get:

- A verdict — lowballed / below market / fair / above market — with your exact market percentile
- A P10–P90 market range chart with an estimated salary distribution curve and your offer plotted on it
- Similar-role chips to benchmark against adjacent titles in one click
- Estimated take-home pay after CPF (2026 rates) and resident income tax
- A negotiation playbook with concrete, data-backed counter-offer numbers
- A **live market check** — one click makes *your browser* pull current MyCareersFuture
  postings for the role and benchmark your offer against today's market (with a graceful
  fallback link if the API refuses cross-site requests)
- A shareable link to the result, and a deep link to live MyCareersFuture listings

**Compare offers** — up to 4 offers side by side on what they're *really* worth:
base + bonus + employer CPF (total compensation), estimated take-home, and an
**effective hourly rate** that accounts for annual leave, WFH days, and commute time.

**Browse benchmarks** — the full salary dataset (monthly gross percentiles for ~85
Singapore roles), filterable, with the methodology spelled out.

Extras: dark mode, mobile responsive, 100% client-side — no account, no tracking,
nothing leaves your browser. Benchmarks ship as estimates compiled from public data
(MOM Occupational Wage tables, Graduate Employment Surveys, job-portal ranges), mid-2025.

### Refreshing the benchmarks with real MyCareersFuture data

`scripts/scrape-mcf.js` (Node 18+, zero dependencies) rebuilds the embedded dataset
from live postings on MyCareersFuture's public search API. Run it from your own
machine — not a CI box — and keep the default rate limit:

```bash
node scripts/scrape-mcf.js                  # scrape all roles, write scripts/mcf-dataset.json
node scripts/scrape-mcf.js --apply          # ...and write the numbers into paycheck-sg.html
node scripts/scrape-mcf.js --roles "software engineer,data analyst" --apply   # subset
node scripts/scrape-mcf.js --pages 5 --delay 600 --min 30                     # tuning
```

For each role it fetches up to `--pages`×100 postings, keeps the ones whose titles
actually match the role (aliases included), converts posted ranges to monthly
midpoints (annual/daily/hourly handled), drops junk values, and computes
P10/P25/P50/P75/P90. Roles with fewer than `--min` usable postings keep their
curated numbers. With `--apply`, the app's "Browse benchmarks" tab and footer
automatically switch to showing the real posting counts and scrape date.

---

## 📸 Photo Facts (`index.html`, `photo-facts.html`)

Snap a photo of anything around you and get 3 fun scientific facts about it!

1. Open `index.html` in your browser (or serve it locally)
2. Enter your Anthropic API key when prompted (get one at https://console.anthropic.com)
3. Allow camera access
4. Point at something interesting and tap "Take Photo"
5. Tap "Get Facts!" to discover amazing scientific facts

Features: front/back camera switching on mobile, works offline after initial load
(except for AI analysis), dark mode, responsive design. `photo-facts.html` is the
single-file version.
