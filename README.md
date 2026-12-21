# kalymos
Experimental WebXR sight-reading system for piano, beginning with direct Bluetooth MIDI on Meta Quest.

## MIDI tester

A dependency-free Web MIDI diagnostic page (`index.html`, `app.js`, `midi.js` at the repo root), served by GitHub Pages from the `main` branch root at https://mightyhelper.github.io/kalymos/.
It requests MIDI access, lists inputs (highlighting a Casio WU-BT10 / PX-S), logs note-on/note-off, and walks a pass/fail checklist that names the next fix.

- Run locally: `npm run serve`, then open http://localhost:8000 (localhost counts as a secure context).
- Test: `npm test` (Node 22, no dependencies).
- The header shows the latest commit on `main`; Pages publishes it about a minute after the push. Tap "reload fresh" to bypass the page cache (scripts always load fresh).

### Headset test (Meta Quest Browser)

1. Turn on the PX-S1100 with the WU-BT10 plugged in; disconnect it from any other phone, tablet or app. In Quest Settings > Bluetooth, scan and pair "WU-BT10 MIDI" (ignore "WU-BT10 AUDIO"). If MIDI is absent, power-cycle the adapter and piano, then rescan. Web MIDI cannot pair Bluetooth itself.
2. Open https://mightyhelper.github.io/kalymos/ (tap "reload fresh" after a new push).
3. Tap "Request MIDI access" and allow the prompt.
4. Check "WU-BT10 MIDI" appears under MIDI inputs (gold); if not, confirm it is paired in Quest Bluetooth (step 1) and tap "Rescan".
5. Press and release a key: the badge turns PASS. If it shows FAIL, follow the "Next:" line.

### Experimental direct Bluetooth test (Web Bluetooth)

Quest has no system pairing screen for BLE MIDI, so the page also offers a bypass that connects to the WU-BT10 directly over Web Bluetooth and reads the standard BLE MIDI service (`ble.js`, `ble-app.js`).

1. Close Casio Music Space and disconnect the WU-BT10 from other devices (it takes one MIDI connection at a time).
2. In the "Experimental: direct Bluetooth" section, check that "Browser exposes Web Bluetooth" passes. If it fails, Quest Browser has no Web Bluetooth and the bypass can't run.
3. Tap "Connect WU-BT10" and pick "WU-BT10 MIDI" in the chooser. If it isn't listed, try "Show all devices".
4. Press and release a key: the section turns PASS. If it shows FAIL, follow its "Next:" line.
