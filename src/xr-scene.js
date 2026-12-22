import * as THREE from 'https://unpkg.com/three@0.170.0/build/three.module.js';
import { PIANO_KEYS, PIANO_WIDTH, pianoKey } from './piano-layout.js';
import { createStaffCanvas, positionStaffPlayhead, STAFF_BACKGROUND, STAFF_HEIGHT, STAFF_WIDTH } from './staff-renderer.js';
import { observeXRSession } from './xr-session.js';

const BG = '#0e0f12';
const GOLD = '#e6be72';
const TEAL = '#53d8c4';
const LOOKAHEAD = 5;
const METERS_PER_BEAT = 0.083;
const PANEL_ROWS = [
  ['play'], ['slower', 'faster'], ['notation'], ['align'],
];
const ALIGN_ROWS = [
  ['left', 'right'], ['up', 'down'], ['away', 'closer'], ['turn-left', 'turn-right'], ['align', 'pin'],
];

function controlPanel() {
  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 430;
  const ctx = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.287), new THREE.MeshBasicMaterial({ map: texture }));
  mesh.position.set(0.82, 0.43, -0.17);
  mesh.rotation.set(-0.09, -0.3, 0);
  let boxes = [];
  let last;
  function draw({ playing, done, bpm, notation, aligning, immersive, placementStatus }, hover) {
    const header = aligning && immersive ? 'AIM AT KEY CENTER + PINCH' :
      (placementStatus || (immersive ? 'XR CONTROLS' : 'PRACTICE')) + '  ·  ' + bpm + ' BPM';
    const labels = {
      play: done ? 'Restart' : playing ? 'Pause' : 'Play', slower: '− Tempo', faster: '+ Tempo',
      notation: 'Notation: ' + notation, align: immersive ? (aligning ? 'Lock' : 'Align / Pin') : 'Align in AR',
      left: '← Left', right: 'Right →', up: '↑ Up', down: 'Down ↓', away: 'Away', closer: 'Closer',
      'turn-left': '↶ Turn', 'turn-right': 'Turn ↷', pin: 'Pin here',
    };
    const signature = JSON.stringify([header, labels, hover]);
    if (signature === last) return;
    last = signature;
    const rows = aligning && immersive ? ALIGN_ROWS : PANEL_ROWS;
    const rowHeight = 350 / rows.length;
    boxes = rows.flatMap((row, i) => row.map((action, j) => ({
      action, x: 20 + j * 226, y: 62 + i * rowHeight, w: row.length === 1 ? 440 : 214, h: rowHeight - 12,
    })));
    ctx.fillStyle = '#17191e';
    ctx.fillRect(0, 0, 480, 430);
    ctx.fillStyle = GOLD;
    ctx.font = '600 24px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(header, 23, 39);
    ctx.textAlign = 'center';
    for (const { action, x, y, w, h } of boxes) {
      ctx.fillStyle = hover === action ? '#584628' : '#282b34';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = action === 'align' && !immersive ? '#a2a2a5' : '#f5efe4';
      ctx.font = '600 30px system-ui';
      ctx.fillText(labels[action], x + w / 2, y + h / 2 + 10);
    }
    texture.needsUpdate = true;
  }
  function hit(ray) {
    const uv = ray.intersectObject(mesh, false)[0]?.uv;
    const x = uv?.x * 480;
    const y = (1 - uv?.y) * 430;
    return boxes.find((box) => x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h)?.action;
  }
  return { mesh, draw, hit };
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
    mesh.position.set(key.x, key.black ? 0.01 : 0, key.black ? -0.027 : 0);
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
  const staffBackground = new THREE.Mesh(scoreGeometry, new THREE.MeshBasicMaterial({ color: STAFF_BACKGROUND }));
  staffBackground.position.z = -0.002;
  const cursorGeometry = new THREE.PlaneGeometry();
  const highlight = new THREE.Mesh(cursorGeometry, new THREE.MeshBasicMaterial());
  highlight.position.z = -0.001;
  const cursorLine = new THREE.Mesh(cursorGeometry, new THREE.MeshBasicMaterial({ color: '#b4893f' }));
  cursorLine.position.z = -0.0005;
  musicStand.add(staffBackground, highlight, cursorLine, score);
  musicStand.rotation.x = -0.23;
  root.add(musicStand);
  const panel = controlPanel();
  root.add(panel.mesh);

  const falling = new THREE.Group();
  root.add(falling);
  const barGeometry = new THREE.BoxGeometry(1, 1, 1);
  const materials = [GOLD, TEAL].map((color) => new THREE.MeshBasicMaterial({ color }));
  const bars = [];
  const ray = new THREE.Raycaster(undefined, undefined, 0, 6);
  const viewerDirection = new THREE.Vector3();
  const away = new THREE.Vector3();
  const pointer = new THREE.Vector2();
  const rotation = new THREE.Quaternion();
  const wristPosition = new THREE.Vector3();
  let session;
  let requestedPin;
  let hover;

  const observeSession = observeXRSession(renderer.xr, {
    restorePreview: () => {
      root.position.set(0, 0, 0);
      root.rotation.y = 0;
      root.visible = true;
      renderer.setClearAlpha(1);
      resize();
    },
    onVisibility: (interrupted) => callbacks.engine().setXRState(true, interrupted, performance.now()),
    onEnd: () => {
      session?.removeEventListener('select', select);
      session = null;
      hover = undefined;
      requestedPin = null;
      anchor.reset();
      callbacks.onEnd();
      callbacks.engine().setXRState(false);
    },
  });

  function drawBars(engine) {
    let count = 0;
    for (const event of engine.events) {
      const distance = event.beat - engine.beat;
      if (event.expired || distance > LOOKAHEAD || distance + event.duration <= 0) continue;
      const bottom = Math.max(0, distance) * METERS_PER_BEAT + 0.024;
      const top = Math.min(LOOKAHEAD, distance + event.duration) * METERS_PER_BEAT + 0.024;
      if (top - bottom < 0.003) continue;
      for (const note of event.notes) {
        if (event.hit.has(note.midi)) continue;
        const key = pianoKey(note.midi);
        if (!key) continue;
        let bar = bars[count++];
        if (!bar) {
          bar = new THREE.Mesh(barGeometry);
          bars.push(bar);
          falling.add(bar);
        }
        bar.material = materials[note.hand === 'left' ? 1 : 0];
        bar.scale.set(key.width * 0.71, top - bottom, 0.018);
        bar.position.set(key.x, (top + bottom) / 2, key.black ? -0.016 : 0.021);
        bar.visible = true;
      }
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

  function overKeys(frame, source, space) {
    const wrist = source.hand?.get('wrist');
    const pose = wrist ? frame.getJointPose(wrist, space) : null;
    const point = pose?.transform.position ?? ray.ray.origin;
    wristPosition.copy(point);
    root.worldToLocal(wristPosition);
    return Math.abs(wristPosition.x) < PIANO_WIDTH / 2 + 0.1 &&
      Math.abs(wristPosition.y) < 0.15 && wristPosition.z > -0.14 && wristPosition.z < 0.24;
  }

  function select(event) {
    const space = renderer.xr.getReferenceSpace();
    if (!space || !anchor.base || !inputRay(event.frame, event.inputSource, space)) return;
    const action = panel.hit(ray);
    if (action) {
      if (!overKeys(event.frame, event.inputSource, space)) callbacks.action(action);
      return;
    }
    if (!anchor.aligning || requestedPin || ray.ray.direction.y > -0.08) return;
    const y = anchor.placement.y;
    const distance = (y - ray.ray.origin.y) / ray.ray.direction.y;
    if (distance < 0.1 || distance > 3) return;
    ray.ray.at(distance, away);
    requestedPin = {
      ...anchor.base,
      x: away.x - (anchor.placement.x - anchor.base.x),
      z: away.z - (anchor.placement.z - anchor.base.z),
    };
  }

  function mouseAction(event) {
    if (session) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(2 * (event.clientX - rect.left) / rect.width - 1, 1 - 2 * (event.clientY - rect.top) / rect.height);
    ray.setFromCamera(pointer, camera);
    hover = panel.hit(ray);
    renderer.domElement.style.cursor = hover ? 'pointer' : '';
    if (hover && event.type === 'click') callbacks.action(hover);
  }
  renderer.domElement.addEventListener('click', mouseAction);
  renderer.domElement.addEventListener('pointermove', mouseAction);
  renderer.domElement.addEventListener('pointerleave', () => { hover = undefined; });
  hud.addEventListener('beforexrselect', (event) => event.preventDefault());

  renderer.setAnimationLoop((now, frame) => {
    const engine = callbacks.engine();
    const { notation, ...controls } = callbacks.state();
    if (frame) {
      const space = renderer.xr.getReferenceSpace();
      const viewer = space && frame.getViewerPose(space);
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
          anchor.pin(frame, space, requestedPin);
          requestedPin = null;
        }
        const pose = anchor.update(frame, space);
        root.position.set(pose.x, pose.y, pose.z);
        root.rotation.y = pose.yaw;
        root.updateMatrixWorld(true);
      }
      root.visible = Boolean(anchor.base);
      hover = undefined;
      if (space && root.visible) {
        for (const source of frame.session.inputSources) {
          if (!inputRay(frame, source, space) || overKeys(frame, source, space)) continue;
          hover = panel.hit(ray);
          if (hover) break;
        }
      }
    }

    engine.update(now);
    callbacks.tick();
    const showStandard = notation !== 'Synthesia';
    const showFalling = notation !== 'Standard';
    musicStand.visible = showStandard;
    musicStand.position.set(0, showFalling ? 0.64 : 0.31, -0.17);
    if (showStandard) {
      if (staff.draw(engine, now)) staffTexture.needsUpdate = true;
      positionStaffPlayhead(staff.playhead, highlight, cursorLine);
    }
    falling.visible = showFalling;
    if (showFalling) drawBars(engine);
    for (const { key, mesh } of keys) {
      const pressed = engine.pressed.has(key.midi);
      const target = showFalling && engine.target?.notes.find((note) => note.midi === key.midi);
      mesh.material.color.set(pressed ? '#71ffb1' : target ? (target.hand === 'left' ? TEAL : GOLD) : key.black ? '#22252d' : '#eeebe3');
    }
    panel.draw({ ...controls, notation }, hover);
    renderer.render(scene, camera);
  });

  return {
    async enter(aligning) {
      session = await navigator.xr.requestSession('immersive-ar', {
        optionalFeatures: ['anchors', 'local-floor', 'hand-tracking', 'dom-overlay'],
        domOverlay: { root: hud },
      });
      session.addEventListener('select', select);
      const unobserve = observeSession(session);
      anchor.setAligning(aligning);
      try {
        await renderer.xr.setSession(session);
        renderer.setClearAlpha(0);
      } catch (error) {
        try { await session?.end(); } finally {
          unobserve();
          session = null;
          callbacks.engine().setXRState(false);
        }
        throw error;
      }
    },
    exit: () => session?.end(),
    pin: () => { if (anchor.aligning && anchor.base) requestedPin = { ...anchor.base }; },
  };
}
