import * as THREE from 'https://unpkg.com/three@0.179.1/build/three.module.js';
import { fallingBars, fallingCueNotes, STRIKE_HEIGHT } from './falling-notes.js';
import { BLACK_KEY_Z, PIANO_KEYS, PIANO_WIDTH, pianoKey, pianoKeyColor } from './piano-layout.js';
import {
  createStaffCanvas, positionStaffPlayhead, STAFF_BACKGROUND, STAFF_FEEDBACK_HEIGHT, STAFF_HEIGHT, STAFF_WIDTH,
} from './staff-renderer.js';
import {
  alignmentTarget, fingertipStrike, isHandInPlayZone, movingFingertip, PANEL_POSITION, panelRows,
  selectIntent, xrSessionOptions,
} from './xr-interaction.js';
import { observeXRSession } from './xr-session.js';

const BG = '#0e0f12';
const GOLD = '#e6be72';
const TEAL = '#53d8c4';
const BAR_DEPTH = 0.018;
const MAX_FINGERTIP_AGE_MS = 100;
const STRIKE_WINDOW_MS = 180;

function controlPanel() {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 430;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.287), new THREE.MeshBasicMaterial({ map: texture }));
  function place(immersive) {
    if (immersive) {
      mesh.position.copy(PANEL_POSITION);
      mesh.rotation.set(0.38, -0.2, 0);
      mesh.scale.setScalar(1.48);
    } else {
      mesh.position.set(0.82, 0.43, -0.17);
      mesh.rotation.set(-0.09, -0.3, 0);
      mesh.scale.setScalar(1);
    }
  }
  place(false);
  let boxes = [];
  let last;
  function draw({
    playLabel, bpm, notation, mode, title, aligning, immersive, placementStatus, calibrationMode, calibrationPrompt, stepLabel,
  }, hover) {
    const header = aligning && immersive ? calibrationPrompt || 'CALIBRATE OR AIM + PINCH' :
      (placementStatus || (immersive ? 'XR CONTROLS' : 'PRACTICE')) + '  ·  ' + bpm + ' BPM';
    const labels = {
      play: playLabel, slower: '− Tempo', faster: '+ Tempo',
      notation: immersive ? notation : 'Notation: ' + notation,
      mode: mode === 'wait' ? 'Wait mode' : 'Rhythm flow', piece: 'Piece: ' + title,
      align: immersive ? 'Align / Pin' : 'Align in AR', lock: 'Lock & pin', restart: 'Restart', exit: 'Exit AR',
      calibrate: calibrationMode === 'play' ? 'Stop calibration' : 'Calibrate (Play)', 'reset-calibration': 'Reset samples',
      'trace-calibration': calibrationMode === 'trace' ? 'Stop trace' : 'Calibrate (Trace)',
      'reset-trace': 'Reset trace', step: stepLabel,
      left: '← Left', right: 'Right →', up: '↑ Up', down: 'Down ↓', away: 'Away', closer: 'Closer',
      'turn-left': '↶ Turn', 'turn-right': 'Turn ↷',
    };
    const signature = JSON.stringify([header, labels, hover]);
    if (signature === last) return;
    last = signature;
    const rows = panelRows(immersive, aligning, calibrationMode);
    const rowHeight = 350 / rows.length;
    boxes = rows.flatMap((row, i) => row.map((action, j) => ({
      action, x: 20 + j * 226, y: 62 + i * rowHeight, w: row.length === 1 ? 440 : 214, h: rowHeight - 12,
    })));
    ctx.fillStyle = '#17191e';
    ctx.fillRect(0, 0, 480, 430);
    ctx.fillStyle = GOLD;
    ctx.font = '600 24px system-ui';
    ctx.textAlign = 'left';
    if (calibrationPrompt) {
      ctx.fillText(calibrationMode === 'trace' ? 'TRACE KEY EDGES · ONE FINGERTIP' : 'PLAY ANY KEYS · ANY FINGERTIP', 23, 27, 434);
      ctx.font = '600 20px system-ui';
      ctx.fillText(header, 23, 52, 434);
    } else {
      ctx.fillText(header, 23, 39, 434);
    }
    ctx.textAlign = 'center';
    for (const { action, x, y, w, h } of boxes) {
      ctx.fillStyle = hover === action ? '#584628' : '#282b34';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = action === 'align' && !immersive ? '#a2a2a5' : '#f5efe4';
      ctx.font = '600 30px system-ui';
      ctx.fillText(labels[action], x + w / 2, y + h / 2 + 10, w - 14);
    }
    texture.needsUpdate = true;
  }
  function hit(ray) {
    if (!mesh.visible) return null;
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit?.uv) return null;
    const x = hit.uv.x * 480;
    const y = (1 - hit.uv.y) * 430;
    const action = boxes.find((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h)?.action;
    return { point: hit.point, action };
  }
  return { mesh, place, draw, hit };
}

export function createScene(container, hud, anchor, callbacks) {
  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local');
  renderer.setClearColor(BG);
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(41, 1, 0.02, 30);
  const root = new THREE.Group();
  scene.add(root);
  const resize = () => {
    if (renderer.xr.isPresenting) return;
    const { clientWidth: w, clientHeight: h } = container;
    if (w && h) camera.aspect = w / h;
    camera.fov = 41;
    const distance = Math.max(1.38, 1.52 / camera.aspect);
    camera.position.set(0.17, distance * 0.53 + 0.24, distance);
    camera.lookAt(0.16, 0.33, -0.08);
    camera.updateProjectionMatrix();
    if (w && h) renderer.setSize(w, h);
  };
  new ResizeObserver(resize).observe(container);
  resize();

  const rail = new THREE.Mesh(new THREE.BoxGeometry(PIANO_WIDTH + 0.016, 0.025, 0.15),
    new THREE.MeshBasicMaterial({ color: '#49414a' }));
  rail.position.set(0, -0.02, -0.012);
  root.add(rail);
  const keys = PIANO_KEYS.map((key) => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(key.width * 0.95, key.black ? 0.025 : 0.013, key.black ? 0.078 : 0.13),
      new THREE.MeshBasicMaterial(),
    );
    mesh.position.set(key.x, key.black ? 0.01 : 0, key.black ? BLACK_KEY_Z : 0);
    root.add(mesh);
    return { key, mesh };
  });
  const staff = createStaffCanvas();
  const staffTexture = new THREE.CanvasTexture(staff.canvas);
  staffTexture.colorSpace = THREE.SRGBColorSpace;
  staffTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const musicStand = new THREE.Group();
  const scoreGeometry = new THREE.PlaneGeometry(STAFF_WIDTH, STAFF_HEIGHT);
  const score = new THREE.Mesh(scoreGeometry, new THREE.MeshBasicMaterial({ map: staffTexture, transparent: true }));
  const feedbackTexture = new THREE.CanvasTexture(staff.feedbackLayer.canvas);
  feedbackTexture.colorSpace = THREE.SRGBColorSpace;
  const scoreFeedback = new THREE.Mesh(new THREE.PlaneGeometry(STAFF_WIDTH, STAFF_FEEDBACK_HEIGHT),
    new THREE.MeshBasicMaterial({ map: feedbackTexture, transparent: true }));
  scoreFeedback.position.set(0, (STAFF_FEEDBACK_HEIGHT - STAFF_HEIGHT) / 2, 0.001);
  let feedbackVersion = 0;
  const staffBackground = new THREE.Mesh(scoreGeometry, new THREE.MeshBasicMaterial({ color: STAFF_BACKGROUND }));
  staffBackground.position.z = -0.002;
  const cursorGeometry = new THREE.PlaneGeometry();
  const highlight = new THREE.Mesh(cursorGeometry, new THREE.MeshBasicMaterial());
  highlight.position.z = -0.001;
  const cursorLine = new THREE.Mesh(cursorGeometry, new THREE.MeshBasicMaterial({ color: '#b4893f' }));
  cursorLine.position.z = -0.0005;
  musicStand.add(staffBackground, highlight, cursorLine, score, scoreFeedback);
  musicStand.rotation.x = -0.23;
  root.add(musicStand);
  const panel = controlPanel();
  root.add(panel.mesh);

  const falling = new THREE.Group();
  root.add(falling);
  const strikeThickness = 0.005;
  const strike = new THREE.Mesh(new THREE.BoxGeometry(PIANO_WIDTH, strikeThickness, 0.005),
    new THREE.MeshBasicMaterial({ color: '#a7b8d2' }));
  strike.position.set(0, STRIKE_HEIGHT - strikeThickness / 2, 0.034);
  falling.add(strike);
  const barGeometry = new THREE.BoxGeometry(1, 1, 1);
  const materials = [GOLD, TEAL].map((color) => new THREE.MeshBasicMaterial({ color }));
  const bars = [];
  const ray = new THREE.Raycaster(undefined, undefined, 0, 6);
  const viewerDirection = new THREE.Vector3();
  const viewerPosition = new THREE.Vector3();
  const pointer = new THREE.Vector2();
  const rotation = new THREE.Quaternion();
  const jointPosition = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const aimDirection = new THREE.Vector3();
  const aimEnd = new THREE.Vector3();
  const aimBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.0016, 0.0016, 1, 8),
    new THREE.MeshBasicMaterial({ color: TEAL, depthWrite: false }));
  const reticle = new THREE.Mesh(new THREE.RingGeometry(0.009, 0.013, 32),
    new THREE.MeshBasicMaterial({ color: TEAL, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
  reticle.renderOrder = 10;
  aimBeam.visible = reticle.visible = false;
  scene.add(aimBeam, reticle);
  const handDepth = [];
  const trace = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: TEAL, depthTest: false }));
  trace.frustumCulled = false;
  trace.renderOrder = 10;
  trace.visible = false;
  scene.add(trace);
  let renderedTrace;
  let renderedTraceLength = 0;
  const jointGeometry = new THREE.SphereGeometry(1, 10, 6);
  const jointMaterial = new THREE.MeshBasicMaterial({ colorWrite: false });
  let session;
  let requestedPin = false;
  let hover;
  let fingertipSample;
  let trackedMode;
  const fingertipHistory = new Map();

  const observeSession = observeXRSession(renderer.xr, {
    restorePreview: () => {
      panel.place(false);
      aimBeam.visible = reticle.visible = false;
      for (const mesh of handDepth) mesh.visible = false;
      root.position.set(0, 0, 0);
      root.rotation.y = 0;
      root.visible = true;
      renderer.setClearAlpha(1);
      resize();
    },
    onVisibility: (interrupted) => {
      if (interrupted) {
        fingertipSample = undefined;
        fingertipHistory.clear();
      }
      callbacks.engine().setXRState(true, interrupted, performance.now());
    },
    onEnd: () => {
      session?.removeEventListener('select', select);
      session = null;
      hover = undefined;
      requestedPin = false;
      fingertipSample = undefined;
      fingertipHistory.clear();
      anchor.reset();
      callbacks.onEnd();
      callbacks.engine().setXRState(false);
    },
  });

  function drawBars(engine) {
    let count = 0;
    for (const { note, bottom, top } of fallingBars(engine)) {
      const key = pianoKey(note.midi);
      if (!key) continue;
      let bar = bars[count++];
      if (!bar) {
        bar = new THREE.Mesh(barGeometry);
        bars.push(bar);
        falling.add(bar);
      }
      const height = top - bottom;
      const depth = engine.mode === 'flow' && bottom === STRIKE_HEIGHT ? Math.min(BAR_DEPTH, height) : BAR_DEPTH;
      const z = (key.black ? -0.016 : 0.021) + (BAR_DEPTH - depth) / 2;
      bar.material = materials[note.hand === 'left' ? 1 : 0];
      bar.scale.set(key.width * 0.71, height, depth);
      bar.position.set(key.x, (top + bottom) / 2, z);
      bar.visible = true;
    }
    for (let i = count; i < bars.length; i++) bars[i].visible = false;
  }

  function inputRay(frame, source, space) {
    const pose = frame.getPose(source.targetRaySpace, space);
    if (!pose) return false;
    ray.ray.origin.copy(pose.transform.position);
    rotation.copy(pose.transform.orientation);
    ray.ray.direction.set(0, 0, -1).applyQuaternion(rotation);
    return true;
  }

  function blockedHand(frame, source, space) {
    const hand = source.hand ?? (source.targetRayMode === 'transient-pointer' && source.handedness !== 'none' ?
      Array.from(frame.session.inputSources).find((input) => input.handedness === source.handedness && input.hand)?.hand : null);
    if (!hand) return source.targetRayMode !== 'tracked-pointer' || isHandInPlayZone(root.worldToLocal(jointPosition.copy(ray.ray.origin)));
    const wrist = hand.get('wrist');
    const wristPose = wrist && frame.getJointPose?.(wrist, space);
    if (!wristPose) return true;
    for (const pose of [wristPose, ...['index-finger-tip', 'thumb-tip'].map((joint) => {
      const jointSpace = hand.get(joint);
      return jointSpace && frame.getJointPose?.(jointSpace, space);
    })]) {
      if (pose && isHandInPlayZone(root.worldToLocal(jointPosition.copy(pose.transform.position)))) return true;
    }
    return false;
  }

  function currentAlignmentTarget() {
    return anchor.aligning && !requestedPin && !callbacks.calibrationMode() ?
      alignmentTarget(ray.ray.origin, ray.ray.direction, anchor.placement.y, viewerPosition) : null;
  }

  function drawHandDepth(frame, space, viewer) {
    let count = 0;
    const mode = session.visibilityState === 'visible' ? callbacks.calibrationMode() : undefined;
    if (trackedMode !== mode) {
      fingertipHistory.clear();
      trackedMode = mode;
    }
    const fingertips = mode ? [] : null;
    const seen = fingertips ? new Set() : null;
    const at = fingertips ? performance.now() : 0;
    if (space) {
      for (const source of frame.session.inputSources) {
        if (!source.hand) continue;
        for (const [name, joint] of source.hand) {
          const pose = frame.getJointPose?.(joint, space);
          if (fingertips && pose && name.endsWith('-tip')) {
            const id = source.handedness + ':' + name;
            const { x, y, z } = pose.transform.position;
            seen.add(id);
            const history = fingertipHistory.get(id) ?? [];
            while (history.length && at - history[0].at > STRIKE_WINDOW_MS) history.shift();
            const point = { x, y, z, at };
            history.push(point);
            if (mode === 'play') fingertips.push(fingertipStrike(history));
            else {
              const earlier = history.find((p) => at - p.at <= 90) ?? point;
              fingertips.push({ ...point, index: name === 'index-finger-tip',
                motion: Math.hypot(x - earlier.x, y - earlier.y, z - earlier.z) });
            }
            fingertipHistory.set(id, history);
          }
          if (!pose || !(pose.radius > 0)) continue;
          let mesh = handDepth[count++];
          if (!mesh) {
            mesh = new THREE.Mesh(jointGeometry, jointMaterial);
            mesh.renderOrder = -10;
            handDepth.push(mesh);
            scene.add(mesh);
          }
          mesh.position.copy(pose.transform.position);
          mesh.scale.setScalar(pose.radius * 1.2);
          mesh.visible = true;
        }
      }
    }
    for (const id of fingertipHistory.keys()) {
      if (!seen?.has(id)) fingertipHistory.delete(id);
    }
    fingertipSample = mode === 'play' && fingertips.length ? { fingertips, at } : undefined;
    if (mode === 'trace' && viewer && !requestedPin && !hover) callbacks.tracePoint(movingFingertip(fingertips), viewerPosition);
    for (let i = count; i < handDepth.length; i++) handDepth[i].visible = false;
  }

  function drawAim(frame, space) {
    aimBeam.visible = reticle.visible = false;
    if (!space || !root.visible || session.visibilityState !== 'visible') return;
    let aim;
    for (const source of frame.session.inputSources) {
      if (!inputRay(frame, source, space) || blockedHand(frame, source, space)) continue;
      const hit = panel.hit(ray);
      const point = hit?.point ?? currentAlignmentTarget();
      const priority = hit?.action ? 2 : point ? 1 : 0;
      if (!aim || priority > aim.priority) {
        aim = { origin: ray.ray.origin.clone(), direction: ray.ray.direction.clone(), point, hit, priority };
      }
      if (priority === 2) break;
    }
    if (!aim) return;
    hover = aim.hit?.action;
    if (aim.point) aimEnd.copy(aim.point);
    else aimEnd.copy(aim.origin).addScaledVector(aim.direction, 1.2);
    aimDirection.subVectors(aimEnd, aim.origin);
    aimBeam.scale.y = aimDirection.length();
    aimBeam.quaternion.setFromUnitVectors(up, aimDirection.normalize());
    aimBeam.position.copy(aim.origin).lerp(aimEnd, 0.5);
    aimBeam.visible = true;
    if (!aim.point) return;
    reticle.position.copy(aimEnd).addScaledVector(aim.direction, -0.003);
    if (aim.hit) panel.mesh.getWorldQuaternion(reticle.quaternion);
    else reticle.rotation.set(-Math.PI / 2, 0, 0);
    reticle.material.color.set(hover ? GOLD : TEAL);
    reticle.visible = true;
  }

  function select(event) {
    const space = renderer.xr.getReferenceSpace();
    if (!space || session.visibilityState !== 'visible' || !anchor.base || !inputRay(event.frame, event.inputSource, space)) return;
    const blocked = blockedHand(event.frame, event.inputSource, space);
    if (blocked) return;
    const intent = selectIntent({ panel: panel.hit(ray), target: currentAlignmentTarget() });
    if (intent?.action) callbacks.action(intent.action);
    else if (intent?.target) anchor.previewPlacement(intent.target);
  }

  function mouseAction(event) {
    if (session) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    ray.setFromCamera(pointer, camera);
    hover = panel.hit(ray)?.action;
    renderer.domElement.style.cursor = hover ? 'pointer' : '';
    if (hover && event.type === 'click') callbacks.action(hover);
  }
  renderer.domElement.addEventListener('click', mouseAction);
  renderer.domElement.addEventListener('pointermove', mouseAction);
  renderer.domElement.addEventListener('pointerleave', () => { hover = undefined; });
  hud.addEventListener('beforexrselect', (event) => event.preventDefault());

  renderer.setAnimationLoop((now, frame) => {
    const engine = callbacks.engine();
    if (frame) {
      const space = renderer.xr.getReferenceSpace();
      const viewer = space && frame.getViewerPose(space);
      if (viewer) viewerPosition.copy(viewer.transform.position);
      if (viewer && !anchor.base) {
        const { position, orientation } = viewer.transform;
        rotation.copy(orientation);
        viewerDirection.set(0, 0, -1).applyQuaternion(rotation);
        viewerDirection.y = 0;
        if (viewerDirection.lengthSq() < 0.001) viewerDirection.set(0, 0, -1);
        viewerDirection.normalize();
        anchor.base = {
          x: position.x + viewerDirection.x * 0.67, y: position.y - 0.52,
          z: position.z + viewerDirection.z * 0.67, yaw: Math.atan2(-viewerDirection.x, -viewerDirection.z),
        };
      }
      if (space && anchor.base) {
        if (requestedPin) {
          anchor.pin(frame, space);
          requestedPin = false;
        }
        const pose = anchor.update(frame, space);
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
        root.updateMatrixWorld(true);
      }
      root.visible = Boolean(anchor.base);
      hover = undefined;
      drawAim(frame, space);
      drawHandDepth(frame, space, viewer);
    }

    engine.update(now);
    callbacks.tick();
    const { notation, ...controls } = callbacks.state();
    const points = controls.tracePoints;
    if (renderedTrace !== points || renderedTraceLength !== (points?.length ?? 0)) {
      renderedTrace = points;
      renderedTraceLength = points?.length ?? 0;
      trace.geometry.dispose();
      trace.geometry = new THREE.BufferGeometry().setFromPoints(points ?? []);
    }
    trace.visible = session?.visibilityState === 'visible' && renderedTraceLength > 1;
    const showStandard = notation !== 'Synthesia';
    const showFalling = notation !== 'Standard';
    const desktopScore = !session && !showFalling;
    const scoreScale = desktopScore ? Math.max(1, Math.min(1.9, camera.aspect * 1.1)) : 1;
    musicStand.visible = showStandard;
    musicStand.scale.setScalar(scoreScale);
    musicStand.rotation.x = desktopScore ? -0.52 : -0.23;
    musicStand.position.set(desktopScore ? 0.16 : 0,
      showFalling ? 0.64 : 0.31 + (scoreScale - 1) * 0.15, session && showFalling ? -0.42 : -0.17);
    if (showStandard) {
      if (staff.draw(engine, now)) staffTexture.needsUpdate = true;
      positionStaffPlayhead(staff.playhead, highlight, cursorLine);
      scoreFeedback.visible = staff.feedbackLayer.visible;
      if (staff.feedbackLayer.version !== feedbackVersion) {
        feedbackVersion = staff.feedbackLayer.version;
        feedbackTexture.needsUpdate = true;
      }
    }
    falling.visible = showFalling;
    if (showFalling) drawBars(engine);
    const calibrating = Boolean(controls.calibrationPrompt);
    const cues = showFalling && !calibrating ? fallingCueNotes(engine) : null;
    for (const { key, mesh } of keys) {
      const pressed = (calibrating ? controls.calibrationKeys : engine.pressed).has(key.midi);
      const sustained = !calibrating && controls.sustainedKeys.has(key.midi);
      const target = cues?.get(key.midi);
      const cueColor = target && (target.hand === 'left' ? TEAL : GOLD);
      mesh.material.color.set(pianoKeyColor(key, pressed, cueColor, sustained));
    }
    panel.mesh.visible = !desktopScore;
    if (panel.mesh.visible) panel.draw({ ...controls, notation }, hover);
    renderer.render(scene, camera);
  });

  return {
    async enter(aligning) {
      session = await navigator.xr.requestSession('immersive-ar', xrSessionOptions(hud));
      const activeSession = session;
      session.addEventListener('select', select);
      const unobserve = observeSession(session);
      anchor.setAligning(aligning);
      try {
        await renderer.xr.setSession(session);
        panel.place(true);
        renderer.setClearAlpha(0);
      } catch (error) {
        try { await session?.end(); } finally {
          unobserve();
          activeSession.removeEventListener('select', select);
          session = null;
          callbacks.engine().setXRState(false);
        }
        throw error;
      }
    },
    exit: () => session?.end(),
    pin: () => { if (anchor.aligning && anchor.base) requestedPin = true; },
    calibrationFingertips: (now) => session?.visibilityState === 'visible' &&
      fingertipSample && now - fingertipSample.at <= MAX_FINGERTIP_AGE_MS ? fingertipSample.fingertips : [],
  };
}
