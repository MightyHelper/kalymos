# kalymos
Experimental WebXR sight-reading system for piano, beginning with direct Bluetooth MIDI on Meta Quest.

## MIDI tester

A dependency-free Web MIDI diagnostic page (`index.html`, `app.js`, `midi.js` at the repo root), served by GitHub Pages from the `main` branch root at https://mightyhelper.github.io/kalymos/.
It requests MIDI access, lists inputs (highlighting a Casio WU-BT10 / PX-S), logs note-on/note-off, and walks a pass/fail checklist that names the next fix.

- Run locally: `npm run serve`, then open http://localhost:8000 (localhost counts as a secure context).
- Test: `npm test` (Node 22, no dependencies).
- The header shows the latest commit on `main`; Pages publishes it about a minute after the push. Tap "reload fresh" to bypass the page cache (scripts always load fresh).

### Headset test (Meta Quest Browser)

1. Turn on the PX-S1100 with the WU-BT10 plugged in; disconnect it from any phone or tablet.
2. Open https://mightyhelper.github.io/kalymos/ (tap "reload fresh" after a new push).
3. Tap "Request MIDI access" and allow the prompt.
4. Check the WU-BT10 appears under MIDI inputs (gold); if not, pair it in the headset's Bluetooth settings and tap "Rescan".
5. Press and release a key: the badge turns PASS. If it shows FAIL, follow the "Next:" line.
