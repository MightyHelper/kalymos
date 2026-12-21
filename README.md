# kalymos
Experimental WebXR sight-reading system for piano, beginning with direct Bluetooth MIDI on Meta Quest.

## MIDI tester

A dependency-free Web MIDI diagnostic page in `site/`, deployed to https://mightyhelper.github.io/kalymos/ on every push to `main`.
It requests MIDI access, lists inputs (highlighting a Casio WU-BT10 / PX-S), logs note-on/note-off, and walks a pass/fail checklist that names the next fix.

- Run locally: `npm run serve`, then open http://localhost:8000 (localhost counts as a secure context).
- Test: `npm test` (Node 22, no dependencies).
- The page header shows the deployed build id; tap "reload fresh" to bypass the cache after a deploy.

### Headset test (Meta Quest Browser)

1. Turn on the PX-S1100 with the WU-BT10 plugged in; disconnect it from any phone or tablet.
2. Open https://mightyhelper.github.io/kalymos/ and check the build id matches the latest deploy.
3. Tap "Request MIDI access" and allow the prompt.
4. Check the WU-BT10 appears under MIDI inputs (gold); if not, pair it in the headset's Bluetooth settings and tap "Rescan".
5. Press and release a key: the badge turns PASS. If it shows FAIL, follow the "Next:" line.
