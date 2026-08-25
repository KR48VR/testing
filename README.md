# testing

Two small, self-contained browser apps.

- [`footprint-survey.html`](footprint-survey.html) — Digital & Physical Footprint survey (no sign-in)
- [`survey-server.js`](survey-server.js) — run that survey live for a room, on one laptop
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
person tracking themselves — and it is why no login is needed. For a room all
answering at once, see **Live aggregation for a room** below.

To combine data collected on different devices, use **Download CSV** on each and
**Import Data** on one. Import accepts the app's own CSV or a JSON export,
detects the format from the content rather than the file name, and de-duplicates
by response ID, so importing the same file twice is safe.

### Live aggregation for a room

To pool everyone's answers into one dataset that updates on screen as people
submit, run the survey from a laptop on the same Wi-Fi:

```bash
node survey-server.js
```

It prints the address to put on the projector:

```
  Put this on the projector — everyone opens it:

      http://192.168.1.24:8000
```

Everyone opens that address on their phone or laptop, fills the form, and every
open page — including the one on the projector — updates the moment anyone
submits. Responses arrive over Server-Sent Events, so it is a push, not a
refresh; typical propagation is well under a second.

[`survey-server.js`](survey-server.js) needs Node and nothing else — no
`npm install`, no account, no internet connection, no sign-in for participants.
Responses are appended to `survey-responses.json` beside it, so a restart or a
closed laptop lid does not lose the room's data.

```bash
node survey-server.js --port 3000        # if 8000 is taken
node survey-server.js --fresh            # start a new session, ignoring saved data
node survey-server.js --password hex     # only you can see the aggregate
```

Everyone must be on the same network, and some corporate or guest Wi-Fi blocks
device-to-device traffic — worth a 30-second test with one phone before the
session starts.

### Keeping the results to yourself

By default everyone who opens the survey can see the combined results — that is
how the original worked too. To make the aggregate yours alone, set a password
on whichever backend is serving the data:

```bash
node survey-server.js --password hex          # the laptop server
wrangler secret put VIEW_PASSWORD             # the Cloudflare Worker
```

Then:

- **Anyone can still submit.** Nothing changes for participants — no password to
  type, no account.
- **The Results and Energy Impact tabs show a lock.** After submitting,
  participants get a "thank you, your response is recorded" confirmation instead
  of the totals, and the tab shows a padlock instead of a running count.
- **You enter the password once** on the Results tab and see everything, live.
  The page remembers it on that device, so a projector can be reloaded without
  re-entering it.

The lock is enforced by the server, not by the page: without the password the
endpoint returns `401` and never sends the responses. Reading the page source
or opening devtools reveals nothing, because the data was never delivered.

Two limits worth knowing. The password is a shared secret typed into a box —
good for keeping a room's results off the projector until you are ready, not a
substitute for real accounts if the answers are sensitive. And anyone who has
the survey link can still add responses; the lock governs reading, not writing.

### Optional: a shared dataset over the internet

For participants who are not in the same room, deploy
[`survey-api-worker.js`](survey-api-worker.js) and open the page with an `api`
parameter:

```
footprint-survey.html?api=https://your-endpoint.example.com
```

The page shows a banner naming the endpoint, refreshes every few seconds, and
degrades to a visible error (never a silent data loss) if the endpoint is
unreachable. Only `https` endpoints are accepted, apart from `localhost` and the
host that served the page — so a link someone forwards you cannot quietly
redirect your submissions somewhere else.

The endpoint contract is two calls, plus one optional third:

| Call | Returns |
| --- | --- |
| `GET  <endpoint>` | `{ "responses": [ ... ] }` (a bare array also works) |
| `POST <endpoint>` | `{ "response": { ... } }`, body = one response |
| `GET  <endpoint>/stream` | Server-Sent Events, only if `GET` returned `"stream": true` |

A password-protected endpoint answers `GET` with `401 { "locked": true }` until
the page sends `Authorization: Bearer <password>` (or `?key=<password>` on the
stream, since `EventSource` cannot set headers). Any endpoint accepting the
`Authorization` header must also list it in `Access-Control-Allow-Headers`, or
browsers block the request at the CORS preflight.

A page subscribes to `/stream` only when the endpoint advertises it, so
endpoints without one are never asked. `survey-server.js` advertises it;
`survey-api-worker.js` does not, because KV has no change feed to push from.

`survey-api-worker.js` is a ~130-line Cloudflare Worker on top of a KV
namespace: it validates and clamps every field, replaces hostile IDs, is
idempotent on retried submits, and has an `ALLOWED_ORIGINS` list if you want to
lock it to your own page. Deployment steps are in the file header.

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
