# Photo Facts

Snap a photo of anything around you and get 3 fun scientific facts about it!

> Also in this repo: **`playlist.html`** — a self-contained 92 BPM playlist app
> that plays twelve same-tempo tracks back to back via the YouTube player
> (auto-advance, loop, and click-to-jump). Just open it in a browser; no API key needed.

## How to Use

1. Open `index.html` in your browser (or serve it locally)
2. Enter your Anthropic API key when prompted
3. Allow camera access
4. Point at something interesting and tap "Take Photo"
5. Tap "Get Facts!" to discover amazing scientific facts

## Running Locally

Simply open `index.html` in a modern browser, or use a local server:

```bash
# Using Python
python -m http.server 8000

# Using Node.js
npx serve
```

Then visit `http://localhost:8000`

## Requirements

- Modern browser with camera support
- Anthropic API key (get one at https://console.anthropic.com)

## Features

- Front/back camera switching on mobile
- Works offline after initial load (except for AI analysis)
- Dark mode support
- Responsive design for all screen sizes
