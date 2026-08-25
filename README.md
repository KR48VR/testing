# testing

Two small, self-contained browser apps.

- [`footprint-survey.html`](footprint-survey.html) — Digital & Physical Footprint survey (no sign-in)
- [`index.html`](index.html) / [`photo-facts.html`](photo-facts.html) — Photo Facts

---

## Digital & Physical Footprint Survey

An anonymous monthly consumption survey: streaming hours, flight hours and AI
prompts in, community averages, distribution charts and energy-impact estimates
out.

**No account, no sign-in, no API key.** The earlier version ran on Firebase Auth
and Firestore inside the Google AI Studio / Gemini canvas, so it only worked for
someone signed into a Google account. That dependency is gone: this version has
no authentication step at all and makes no third-party network requests.

### Running it

Open `footprint-survey.html` in any browser — double-click it, or serve the
folder:

```bash
python -m http.server 8000   # then visit http://localhost:8000/footprint-survey.html
```

It is a single file with no build step and no dependencies, so it also works
from a USB stick, an email attachment or GitHub Pages.

### Where responses go

By default every response is stored in the visitor's own browser
(`localStorage`). That is the right fit for a kiosk, a classroom tablet or one
person tracking themselves — and it is why no login is needed.

To combine data collected on different devices, use **Download CSV** on each and
**Import Data** on one. Import accepts the app's own CSV or a JSON export,
detects the format from the content rather than the file name, and de-duplicates
by response ID, so importing the same file twice is safe.

### Optional: one shared dataset

If you want everyone's answers pooled live — the closest equivalent to the old
Firestore collection, still with no login for participants — deploy
[`survey-api-worker.js`](survey-api-worker.js) and open the page with an `api`
parameter:

```
footprint-survey.html?api=https://your-endpoint.example.com
```

The page then shows a "Shared with everyone using this link" banner naming the
endpoint, polls for new responses every 15 seconds, and degrades to a visible
error (never a silent data loss) if the endpoint is unreachable. Only `https`
endpoints are accepted, apart from `localhost` for development.

The endpoint contract is two calls:

| Call | Returns |
| --- | --- |
| `GET  <endpoint>` | `{ "responses": [ ... ] }` (a bare array also works) |
| `POST <endpoint>` | `{ "response": { ... } }`, body = one response |

`survey-api-worker.js` is a ~130-line Cloudflare Worker implementing exactly
that on top of a KV namespace: it validates and clamps every field, replaces
hostile IDs, is idempotent on retried submits, and has an `ALLOWED_ORIGINS` list
if you want to lock it to your own page. Deployment steps are in the file header.

### Energy formulas

Unchanged from the original survey, and shown on each card in the app:

| Metric | Formula |
| --- | --- |
| Streaming energy | `(Total streaming hours × 3600 ÷ 10) × 0.0003 kWh` |
| AI prompt energy | `Total prompts × 0.0003 kWh` |
| Flight hours | `Sum of all flight hours` |
| GPT-4 equivalents | `Total flight hours ÷ 18` |

They are the original author's rough teaching estimates, not measured figures.

### React version

[`survey-app.tsx`](survey-app.tsx) is the same app as a drop-in React component
for the original project — same props-free `export default function App()`, same
Tailwind classes, same lucide-react icons, with the Firebase imports and the
`__firebase_config` / `__initial_auth_token` / `__app_id` globals removed. It
needs `react`, `react-dom` and `lucide-react`, and nothing else.

---

## Photo Facts

Snap a photo of anything around you and get 3 fun scientific facts about it.

1. Open `index.html` in your browser (or serve it locally)
2. Enter your Anthropic API key when prompted
3. Allow camera access
4. Point at something interesting and tap "Take Photo"
5. Tap "Get Facts!" to discover amazing scientific facts

`photo-facts.html` is the same app bundled into one file.

**Requirements:** a modern browser with camera support and an Anthropic API key
(from https://console.anthropic.com). The key is stored locally and sent only to
Anthropic's API.

**Features:** front/back camera switching on mobile, dark mode, responsive
layout, and offline operation after the initial load (except for AI analysis).
