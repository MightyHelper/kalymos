# kalymos
Experimental WebXR sight-reading system for piano, beginning with direct Bluetooth MIDI on Meta Quest.

## XR sight-reading

Open [Kalymos](https://mightyhelper.github.io/kalymos/) in Quest Browser with the MIDI relay running. Choose a piece or generate a new exercise at your difficulty, select Standard, Synthesia, or Both, and choose Wait for notes or Rhythm flow. Use **Enter AR** after setup. The desktop preview also works with typing keys or the **Enable Web MIDI** button.

In AR, aim your hand ray at the panel above the keys and pinch **Align / Pin**, then **Calibrate (Play)**. With your MIDI piano connected, press any white or black keys with any fingertip. There’s no need to aim for the center along the length of a key. Lift your finger between presses and keep the tip visible to the headset. The matching virtual key lights up even before the rail is aligned.

Play notes spread across the keyboard so the rail can fit its position and angle. Keep playing to refine the preview: the panel shows the sample count and fit error in millimeters, and earlier measurements remain available to the fit throughout the session. If you see **Check depth**, the rail could still be too close or too far even with a low fit error. Try varying where you press along the keys, including both white and black keys, or use Trace to mark both edges directly. Select **Reset samples** to start the fit over or **Lock & pin** when the placement looks right. Calibration never pins automatically.

Alternatively, choose **Calibrate (Trace)** and move one visible fingertip around the whole outline of the keys at playing-surface height. Follow both the front and back edges and trace all the way to both ends. No MIDI notes are needed. A line shows where you’ve traced; choose **Reset trace** if you drift off the outline, or **Lock & pin** when the rail looks right.

To place the rail manually, lift your hand clear of the keys, aim the reticle at the center of the real keys, and pinch. Use **Step: Coarse** for 5 cm / 5° moves or **Step: Fine** for 5 mm / 0.5° adjustments. Reopen **Align / Pin** to fine-tune a locked placement, then select **Lock & pin** again.

The panel also lets you play, pause, restart, adjust tempo, change piece, notation or practice mode, and exit AR. Pinches near the keyboard are ignored, and once locked, pinches outside the panel are ignored. Rhythm Flow pauses if the AR view is obscured; select **Resume** to continue. If spatial anchors are unavailable, Kalymos fixes the rail in the current XR reference space instead. Alignment offsets are saved, but pin again after entering a new XR session.

## MIDI tester

The dependency-free Web MIDI diagnostic page (`tester.html`, `app.js`, `midi.js` at the repo root) remains available at [MIDI tester](https://mightyhelper.github.io/kalymos/tester.html). GitHub Pages serves both pages from the `main` branch root.
It requests MIDI access, lists inputs (highlighting a Casio WU-BT10 / PX-S), logs note-on/note-off, and walks a pass/fail checklist that names the next fix.

- Run locally: `npm run serve`, then open http://localhost:8000/ for practice or http://localhost:8000/tester.html for diagnostics (localhost counts as a secure context).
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

### Quest relay app (Bluetooth to WebSocket)

Quest Browser has no Web Bluetooth, and Horizon OS rejects Android's `MidiManager.openBluetoothDevice`, so `android/` holds "Kalymos MIDI relay", a small Android app (SDK 34, no dependencies). It scans for the WU-BT10 (or any device advertising the BLE MIDI service), subscribes to its MIDI characteristic through `BluetoothGatt`, and streams each MIDI message as JSON to `ws://localhost:8765` (`{"type":"midi","data":[144,60,100],"time":...}` plus `{"type":"status","state":"scanning|connecting|connected|streaming|not-found|disconnected|...",...}`). The tester page reads it in its "Quest relay app" section (`relay.js`, `relay-app.js`).

1. Build: `cd android && ./gradlew assembleDebug` (JDK 17, Android SDK 34), or download the `kalymos-midi-relay-apk` artifact from the Test workflow. Unit tests: `./gradlew testDebugUnitTest`.
2. Sideload: `adb install -r app-debug.apk` (Quest developer mode), or via SideQuest/Meta Quest Developer Hub. Close Casio Music Space and disconnect the WU-BT10 from other devices.
3. Open "Kalymos MIDI relay" from Library > Unknown sources and allow "Nearby devices". It starts relaying on launch and keeps running in the background (foreground service); the status line goes scanning → connecting → streaming.
4. Tap "Open monitor" (http://localhost:8765/, served by the app) and press keys to check the relay alone, or "Send test note" to check the browser link without the piano.
5. Open the tester, tap "Connect relay" in the "Quest relay app" section, then press and release a key: the section turns PASS.

#### Test over Wi-Fi using Local Hands

Run these commands **on Federico's PC via Local Hands**, not on the cloud runner. Put the APK on the PC, install Android SDK Platform Tools (`adb` on PATH), and connect the PC and Quest to the same trusted network. Enable Quest developer mode and approve the debugging prompt in the headset.

- If the headset offers **Wireless debugging**, use `adb pair QUEST_IP:PAIRING_PORT` with its pairing code, then use the debugging address and port shown on the main Wireless debugging screen for the commands below (not the pairing port).
- Otherwise connect USB once, authorize the PC and run `adb tcpip 5555` (if more than one device is attached, use `adb -s USB_SERIAL tcpip 5555`). Unplug USB and use the Quest's Wi-Fi IP with port `5555`. Repeat USB setup if the headset stops listening after a reboot.

On the PC, run (`192.168.1.50:5555` is an example; replace it with the Quest endpoint):

```text
adb connect 192.168.1.50:5555
adb -s 192.168.1.50:5555 install -r app-debug.apk
adb -s 192.168.1.50:5555 logcat -b main -b crash -s KalymosRelay:V AndroidRuntime:E
```

Open the relay on the Quest while logcat runs; stop capture with Ctrl+C. In a Bash shell with access to the PC's `adb`, the equivalent shortcuts are `bash scripts/quest-adb.sh 192.168.1.50:5555 install app-debug.apk` and `bash scripts/quest-adb.sh 192.168.1.50:5555 logcat`. Disable Wireless debugging or switch back to USB (`adb -s 192.168.1.50:5555 usb` for the USB-bootstrap method) when finished.

#### Read or retrieve device logs

The APK records relay status, pairing/BLE diagnostics, first MIDI receipt and uncaught Java exceptions by default. The relay screen shows up to 150 recent entries, newest first, including entries from previous launches. Logs are app-private and survive restarts and `adb install -r`, but not clearing app data or uninstalling. The files roll at 256 KiB each and retain only the current and previous file. Logs can include Bluetooth device names or addresses; review them before sharing.

From the connected PC, export the files from the debug APK with `run-as` (the rotated file exists only after the first rollover):

```text
adb -s 192.168.1.50:5555 exec-out run-as io.github.mightyhelper.kalymos.relay cat files/relay.log > relay.log
adb -s 192.168.1.50:5555 exec-out run-as io.github.mightyhelper.kalymos.relay cat files/relay.log.1 > relay.log.1
```

In Bash, use `bash scripts/quest-adb.sh 192.168.1.50:5555 dump > relay.log` (or `dump previous` for the rotated file). `run-as` requires a debuggable APK; the in-app log and live logcat work without it.
