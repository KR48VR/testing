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
- A shareable link to the result, and a deep link to live MyCareersFuture listings

**Compare offers** — up to 4 offers side by side on what they're *really* worth:
base + bonus + employer CPF (total compensation), estimated take-home, and an
**effective hourly rate** that accounts for annual leave, WFH days, and commute time.

**Browse benchmarks** — the full salary dataset (monthly gross percentiles for ~85
Singapore roles), filterable, with the methodology spelled out.

Extras: dark mode, mobile responsive, 100% client-side — no account, no tracking,
nothing leaves your browser. Benchmarks are estimates compiled from public data
(MOM Occupational Wage tables, Graduate Employment Surveys, job-portal ranges), mid-2025.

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
