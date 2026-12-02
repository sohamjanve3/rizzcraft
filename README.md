# RizzCraft

A mobile-first Hinge profile and chat copilot built as a fully static React app. There is no backend and no account: your key and history are stored in this browser, and screenshot/text data goes directly to Google's Gemini API when you generate.

## Stack

- React 18 + Vite
- Tailwind CSS
- `lucide-react` icons
- Google Gemini REST API (`v1beta`)
- PWA manifest + home-screen icons
- GitHub Pages via GitHub Actions

## How it works

1. Add a Google AI Studio API key in **Settings**.
2. Upload or paste up to 6 profile and chat screenshots, then add optional prompt/bio/chat context.
3. Choose **We matched** or **Not matched yet**, pick one or more vibe pills, and tap generate.
4. Four structured options come back with a technique, the micro-detail spotted, and the exact message.
   - **Matched:** next messages that move the existing chat forward.
   - **Not matched yet:** profile-based comments/openers built to earn the match.
5. Use **Copy** for one-tap copying, or **Spicier / Retry** to refine a single option with a follow-up request.

Each screenshot is read as a data URL, converted to base64, and sent as its own Gemini `inlineData` part. The app requests JSON mode with `responseMimeType: "application/json"` and validates/normalizes the response before rendering. The last 15 successful batches are saved locally under `rizzcraft_history`.

## Settings

Open the gear icon in the header to save:

- `gemini_api_key` — your Google AI Studio key (stored in `localStorage`)
- `gemini_model` — `gemini-3.5-flash-lite` (default) or `gemini-3.5-flash`

If you tap generate without a key, the Settings modal opens automatically.

Get a key from [Google AI Studio](https://aistudio.google.com/apikey).

### A note on client-side keys

This is a static app, so the API key must be used from the browser. It is only saved in `localStorage`, but it is visible to the browser and appears in the request URL. Do not use a shared production key, and consider restricting the key in Google Cloud. Anyone with access to your browser profile can read it.

## Local development

```bash
npm install
npm run dev
```

Build and preview the production bundle:

```bash
npm run build
npm run preview
```

## Deploy to GitHub Pages

1. Create a GitHub repository and push this project with `main` as the default branch.
2. Open **Settings → Pages → Build and deployment** and set **Source** to **GitHub Actions**.
3. Push to `main`, or run the **Deploy to GitHub Pages** workflow manually from the **Actions** tab.
4. The workflow runs `npm ci`, builds `dist/`, and deploys it with the official Pages actions.
5. Your app will be live at `https://<your-user>.github.io/<repo>/`.

`vite.config.js` uses `base: './'`, so assets, the manifest, and icons resolve from a project path such as `https://yourname.github.io/rizzcraft/`.

## File structure

```
.
├── .github/workflows/deploy.yml
├── index.html
├── public/
│   ├── favicon.svg
│   ├── icons/
│   ├── manifest.json
│   └── robots.txt
├── src/
│   ├── App.jsx
│   ├── SettingsModal.jsx
│   ├── gemini.js
│   ├── index.css
│   └── main.jsx
├── tailwind.config.js
└── vite.config.js
```

## Add to Home Screen

- **iPhone (Safari):** Share → Add to Home Screen
- **Android (Chrome):** Menu → Add to Home screen / Install app

## Privacy

RizzCraft stores settings, model choice, and the last 15 generated batches in `localStorage`. Uploaded screenshots are only sent to Gemini when you tap a generate or refine button. **Clear History** removes saved batches from this browser. Nothing is uploaded to a RizzCraft server.
