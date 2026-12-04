# Parody lyrics practice

A personal web app for practising parody lyrics with the exact flow of an original song.
Everything runs in the browser. There is no server, no account, and no paid API. Songs, audio and recordings are stored in your browser (IndexedDB) on the device you use.

## How to use it

1. **Setup**: add the original song and the instrumental, plus the acapella if you have one (it gives much more accurate sync). Paste your new lyrics, one bar per line. Optionally paste the original lyrics. The number next to each line is its syllable count, shown in amber where it differs from the original. To force a syllable split, type `|` inside a word (`fi|re`). The `|` isn't shown anywhere.
2. **Sync**: press **Auto-sync**. The first run downloads a speech model (~80 MB) once; after that it's cached. If it fails or is slow, use **Sync manually** (tap-to-sync).
3. **Sync & edit**: tap along (hold through long notes), or drag syllable blocks on the waveform. Drag the edges to resize. Use split (S), merge (M), arrow keys to nudge, and Ctrl/Cmd+Z to undo.
4. **Practice**: karaoke highlighting, 50–100% speed without pitch change, count-in, loop a line or section, an original vocal guide, learning mode, and recording yourself over the instrumental (use headphones).

## Develop

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # unit tests
npm run build    # production build into dist/
```

## Deploy to Netlify

**Option A: from GitHub (auto-deploys on every push)**

1. Push this folder to a GitHub repository.
2. In Netlify: **Add new site → Import an existing project → GitHub**, then pick the repo.
3. Netlify reads `netlify.toml` (build command `npm run build`, publish directory `dist`). Click **Deploy**.

**Option B: drag and drop (no Git)**

1. Run `npm install && npm run build`.
2. Open https://app.netlify.com/drop and drag the `dist` folder onto the page.

**Option C: Netlify CLI**

```bash
npm install -g netlify-cli
netlify login
npm run build
netlify deploy --prod --dir=dist
```

The security headers in `public/_headers` enable multi-threaded WebAssembly, which makes auto-sync faster. They're applied with every option above.

## Notes

- Data lives in this browser only. Clearing site data deletes your songs, and a different browser or device starts empty.
- Auto-sync uses Whisper (`onnx-community/whisper-base_timestamped`) through Transformers.js in a Web Worker. With an acapella, phrase starts and ends are also snapped to the real vocal onsets.
- Lines flagged amber have a different syllable count from the original line they were mapped to. Lines flagged red have uncertain timing. Your words are never changed.
