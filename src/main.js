import * as THREE from "https://esm.sh/three@0.164.1";

const canvas = document.querySelector("#scene");
const statusText = document.querySelector("#statusText");
const soundButton = document.querySelector("#soundButton");
const resetButton = document.querySelector("#resetButton");
const zenButton = document.querySelector("#zenButton");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x171a1d);
scene.fog = new THREE.Fog(0x171a1d, 11, 24);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const camera = new THREE.PerspectiveCamera(44, 1, 0.1, 80);
const cameraTarget = new THREE.Vector3(0, 0.45, 0);
const cameraState = { yaw: 0.7, pitch: 0.92, distance: 10.6 };

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const dragPoint = new THREE.Vector3();
const lastPoint = new THREE.Vector3();
const worldPoint = new THREE.Vector3();
const clock = new THREE.Clock();

const interactables = [];
const fidgets = [];
let active = null;
let isOrbiting = false;
let soundOn = true;
let zenDrift = true;
let pointerStart = { x: 0, y: 0 };
let lastPointer = { x: 0, y: 0 };
let audioContext = null;

const palette = {
  brass: 0xf7bf5a,
  coral: 0xff7c66,
  mint: 0x8ed7c6,
  blue: 0x6fa4ff,
  plum: 0xa98bff,
  graphite: 0x303840,
  cream: 0xf4ead4,
  green: 0xa3cf65,
};

setupLights();
createRoom();
createObjects();
resize();
updateCamera();
setStatus("Pick up an object");

soundButton.addEventListener("click", () => {
  soundOn = !soundOn;
  soundButton.classList.toggle("is-active", soundOn);
  ensureAudio();
  playTone(soundOn ? 520 : 180, 0.08, "sine", soundOn ? 0.05 : 0.03);
  setStatus(soundOn ? "Sound on" : "Sound muted");
});
resetButton.addEventListener("click", resetObjects);
zenButton.addEventListener("click", () => {
  zenDrift = !zenDrift;
  zenButton.classList.toggle("is-active", zenDrift);
  playTone(zenDrift ? 420 : 240, 0.12, "triangle", 0.035);
  setStatus(zenDrift ? "Zen drift on" : "Zen drift off");
});
soundButton.classList.add("is-active");
zenButton.classList.add("is-active");

window.addEventListener("resize", resize);
canvas.addEventListener("pointerdown", onPointerDown);
canvas.addEventListener("pointermove", onPointerMove);
canvas.addEventListener("pointerup", onPointerUp);
canvas.addEventListener("pointercancel", onPointerUp);
canvas.addEventListener("wheel", onWheel, { passive: false });

renderer.setAnimationLoop(animate);

function ensureAudio() {
  if (!soundOn) return null;
  audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
  if (audioContext.state === "suspended") audioContext.resume();
  return audioContext;
}

function playTone(frequency, duration = 0.08, type = "sine", volume = 0.04, slideTo = frequency) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const now = ctx.currentTime;
  const oscillator = ctx.createOscillator();
  const gain = ctx.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  oscillator.frequency.exponentialRampToValueAtTime(Math.max(24, slideTo), now + duration);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  oscillator.connect(gain);
  gain.connect(ctx.destination);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
}

function playNoise(duration = 0.08, volume = 0.035, filterFrequency = 900) {
  const ctx = ensureAudio();
  if (!ctx) return;
  const buffer = ctx.createBuffer(1, Math.max(1, ctx.sampleRate * duration), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  source.buffer = buffer;
  filter.type = "lowpass";
  filter.frequency.value = filterFrequency;
  gain.gain.value = volume;
  source.connect(filter);
  filter.connect(gain);
  gain.connect(ctx.destination);
  source.start();
}

function playChord(notes, duration = 0.14, type = "sine", volume = 0.026) {
  notes.forEach((note, index) => {
    window.setTimeout(() => playTone(note, duration, type, volume), index * 22);
  });
}

function setupLights() {
  const hemi = new THREE.HemisphereLight(0xe7f3ff, 0x26201b, 1.6);
  scene.add(hemi);

  const key = new THREE.DirectionalLight(0xffedd0, 4.6);
  key.position.set(-4.5, 8.8, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.camera.near = 1;
  key.shadow.camera.far = 22;
  key.shadow.camera.left = -9;
  key.shadow.camera.right = 9;
  key.shadow.camera.top = 9;
  key.shadow.camera.bottom = -9;
  scene.add(key);

  const rim = new THREE.PointLight(0x8bd7ff, 2.2, 12);
  rim.position.set(4.6, 3.2, -4.6);
  scene.add(rim);
}

function createRoom() {
  const floorMaterial = new THREE.MeshStandardMaterial({
    color: 0x24292b,
    roughness: 0.72,
    metalness: 0.04,
  });
  const floor = new THREE.Mesh(new THREE.CylinderGeometry(8.2, 8.8, 0.36, 72), floorMaterial);
  floor.position.y = -0.2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(14, 28, 0x62706d, 0x39413f);
  grid.position.y = 0.004;
  grid.material.transparent = true;
  grid.material.opacity = 0.18;
  scene.add(grid);

  const back = new THREE.Mesh(
    new THREE.TorusGeometry(5.9, 0.018, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0.24 }),
  );
  back.position.set(0, 0.02, 0);
  back.rotation.x = Math.PI / 2;
  scene.add(back);
}

function createObjects() {
  createSpinner();
  createSwitchBank();
  createSquish();
  createSlider();
  createStack();
  createBeadOrbit();
}

function makePhysical(color, options = {}) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness: options.roughness ?? 0.38,
    metalness: options.metalness ?? 0.1,
    clearcoat: options.clearcoat ?? 0.55,
    clearcoatRoughness: options.clearcoatRoughness ?? 0.25,
    iridescence: options.iridescence ?? 0,
  });
}

function addFidget({ root, meshes, name, kind, base, onClick, onDrag, tick }) {
  root.position.copy(base);
  root.userData.home = base.clone();
  root.userData.velocity = new THREE.Vector3();
  root.userData.spin = new THREE.Vector3();
  root.userData.name = name;
  root.userData.kind = kind;
  root.userData.onClick = onClick;
  root.userData.onDrag = onDrag;
  root.userData.tick = tick;
  root.userData.selected = false;
  root.userData.dragSoundAt = 0;

  root.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;
      child.userData.root = root;
      child.userData.homePosition = child.position.clone();
      child.userData.homeRotation = child.rotation.clone();
      child.userData.homeScale = child.scale.clone();
      interactables.push(child);
    }
  });

  fidgets.push(root);
  scene.add(root);
  return root;
}

function createSpinner() {
  const root = new THREE.Group();
  const metal = makePhysical(palette.brass, { roughness: 0.22, metalness: 0.42, clearcoat: 0.85 });
  const rubber = makePhysical(palette.graphite, { roughness: 0.55, metalness: 0.03 });

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.24, 48), metal);
  hub.rotation.x = Math.PI / 2;
  root.add(hub);
  root.userData.glow = 0;

  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (Math.PI * 2 * i) / 3;
    const capsule = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.42, 8, 24), metal);
    capsule.position.z = 0.66;
    capsule.rotation.x = Math.PI / 2;
    arm.add(capsule);

    const bearing = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.055, 16, 48), rubber);
    bearing.position.z = 1.38;
    bearing.rotation.x = Math.PI / 2;
    arm.add(bearing);
    root.add(arm);
  }

  return addFidget({
    root,
    name: "Brass spinner",
    kind: "spin",
    base: new THREE.Vector3(-2.55, 0.28, -0.75),
    onClick: (object) => {
      object.userData.spin.y += object.userData.spin.y > 10 ? -5.2 : 8.5;
      object.userData.glow = 1;
      playTone(170, 0.22, "sawtooth", 0.028, 620);
      setStatus("Brass spinner: speed flick");
    },
    tick: (object, dt) => {
      object.rotation.y += object.userData.spin.y * dt;
      object.userData.spin.y *= Math.pow(0.945, dt * 60);
      object.userData.glow = Math.max(0, object.userData.glow - dt * 1.8);
      hub.scale.setScalar(1 + object.userData.glow * 0.16);
    },
  });
}

function createSwitchBank() {
  const root = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 0.28, 1.08),
    makePhysical(0x283135, { roughness: 0.46, metalness: 0.05 }),
  );
  base.position.y = 0.12;
  root.add(base);

  const toggles = [];
  const indicator = new THREE.Mesh(
    new THREE.SphereGeometry(0.08, 20, 12),
    new THREE.MeshBasicMaterial({ color: 0xffcf70, transparent: true, opacity: 0.35 }),
  );
  indicator.position.set(0, 0.45, -0.42);
  indicator.userData.isIndicator = true;
  root.add(indicator);
  const colors = [palette.coral, palette.mint, palette.blue];
  for (let i = 0; i < 3; i++) {
    const toggle = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.18, 0.72),
      makePhysical(colors[i], { roughness: 0.28, metalness: 0.08, clearcoat: 0.75 }),
    );
    toggle.position.set(-0.56 + i * 0.56, 0.39, 0);
    toggle.rotation.x = i === 1 ? -0.52 : 0.52;
    toggle.userData.isToggle = true;
    toggle.userData.toggleIndex = i;
    root.add(toggle);
    toggles.push(toggle);
  }

  return addFidget({
    root,
    name: "Clicky switch bank",
    kind: "switch",
    base: new THREE.Vector3(0.15, 0.14, -1.22),
    onClick: (object, hit) => {
      const mesh = hit?.object?.userData.isToggle ? hit.object : toggles[Math.floor(Math.random() * toggles.length)];
      mesh.userData.on = !mesh.userData.on;
      mesh.rotation.x = mesh.userData.on ? -0.54 : 0.54;
      object.userData.spin.z += mesh.userData.on ? 0.9 : -0.9;
      const allOn = toggles.every((toggle) => toggle.userData.on);
      indicator.material.opacity = allOn ? 0.95 : 0.35;
      indicator.scale.setScalar(allOn ? 1.8 : 1);
      playTone(mesh.userData.on ? 580 : 320, 0.07, "square", 0.026, mesh.userData.on ? 720 : 220);
      if (allOn) playChord([660, 830, 990], 0.12, "triangle", 0.022);
      setStatus(`Switch ${mesh.userData.toggleIndex + 1}: ${mesh.userData.on ? "on" : "off"}`);
    },
    tick: (object, dt) => {
      object.rotation.z += object.userData.spin.z * dt;
      object.userData.spin.z *= Math.pow(0.82, dt * 60);
      indicator.scale.lerp(new THREE.Vector3(1, 1, 1), dt * 5);
    },
  });
}

function createSquish() {
  const root = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.62, 64, 32),
    makePhysical(palette.plum, {
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.35,
      iridescence: 0.25,
    }),
  );
  body.position.y = 0.56;
  root.add(body);

  const shine = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 24, 12),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.26 }),
  );
  shine.position.set(-0.2, 0.86, 0.42);
  root.add(shine);

  root.userData.squish = 0;
  root.userData.squishTone = 0;
  return addFidget({
    root,
    name: "Soft squish",
    kind: "squish",
    base: new THREE.Vector3(2.08, 0, -0.55),
    onClick: (object) => {
      object.userData.squish = 1;
      object.userData.squishTone = Math.min(5, object.userData.squishTone + 1);
      object.userData.velocity.y += 1.8;
      playTone(210 + object.userData.squishTone * 22, 0.16, "sine", 0.045, 120);
      playNoise(0.05, 0.016, 500);
      setStatus("Soft squish: boop");
    },
    onDrag: (object, point) => {
      const stretch = THREE.MathUtils.clamp(point.distanceTo(object.position) * 0.18, 0, 0.42);
      object.userData.squish = Math.max(object.userData.squish, stretch);
    },
    tick: (object, dt, elapsed) => {
      object.userData.squish = Math.max(0, object.userData.squish - dt * 2.8);
      const pulse = Math.sin(elapsed * 2.2) * 0.018;
      const squash = object.userData.squish;
      body.scale.set(1 + squash * 0.22 + pulse, 1 - squash * 0.34 - pulse, 1 + squash * 0.22 + pulse);
      shine.scale.copy(body.scale);
    },
  });
}

function createSlider() {
  const root = new THREE.Group();
  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(2.35, 0.16, 0.22),
    makePhysical(0x30373a, { roughness: 0.4, metalness: 0.18 }),
  );
  rail.position.y = 0.18;
  root.add(rail);

  const bead = new THREE.Mesh(
    new THREE.SphereGeometry(0.28, 40, 24),
    makePhysical(palette.green, { roughness: 0.32, clearcoat: 0.75 }),
  );
  bead.position.set(-0.75, 0.36, 0);
  bead.userData.sliderBead = true;
  root.add(bead);

  root.userData.slide = -0.75;
  root.userData.lastDetent = -1;
  return addFidget({
    root,
    name: "Magnetic slider",
    kind: "slider",
    base: new THREE.Vector3(-1.32, 0.1, 1.42),
    onClick: (object) => {
      object.userData.slide = object.userData.slide > 0 ? -0.95 : 0.95;
      playTone(260, 0.12, "triangle", 0.035, 520);
      setStatus("Magnetic slider: snap");
    },
    onDrag: (object, point) => {
      const local = object.worldToLocal(point.clone());
      object.userData.slide = THREE.MathUtils.clamp(local.x, -0.98, 0.98);
    },
    tick: (object, dt) => {
      bead.position.x = THREE.MathUtils.damp(bead.position.x, object.userData.slide, 16, dt);
      bead.rotation.z -= (object.userData.slide - bead.position.x) * 0.15;
      const detent = Math.round((bead.position.x + 1) * 2);
      if (detent !== object.userData.lastDetent && Math.abs(bead.position.x - object.userData.slide) < 0.035) {
        object.userData.lastDetent = detent;
        playTone(340 + detent * 85, 0.045, "sine", 0.018);
      }
    },
  });
}

function createStack() {
  const root = new THREE.Group();
  const stones = [];
  const colors = [0xf4ead4, 0xbccfe6, 0xeaa486, 0xd4de87];
  for (let i = 0; i < 4; i++) {
    const stone = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58 - i * 0.07, 0.64 - i * 0.07, 0.22, 34),
      makePhysical(colors[i], { roughness: 0.62, metalness: 0.02, clearcoat: 0.2 }),
    );
    stone.position.y = 0.13 + i * 0.24;
    stone.rotation.y = i * 0.64;
    stone.scale.x = 1 + (i % 2) * 0.18;
    stone.scale.z = 0.82 + (i % 2) * 0.16;
    stone.userData.homeY = stone.position.y;
    root.add(stone);
    stones.push(stone);
  }
  root.userData.bump = 0;

  return addFidget({
    root,
    name: "Pebble stack",
    kind: "stack",
    base: new THREE.Vector3(1.1, 0, 1.44),
    onClick: (object) => {
      object.userData.spin.y += 2.8;
      object.userData.bump = 1;
      playChord([180, 240, 310, 390], 0.09, "triangle", 0.022);
      setStatus("Pebble stack: soft wobble");
    },
    tick: (object, dt, elapsed) => {
      object.rotation.y += object.userData.spin.y * dt;
      object.userData.bump = Math.max(0, object.userData.bump - dt * 2.4);
      object.rotation.z = Math.sin(elapsed * 1.3) * 0.035 + Math.sin(elapsed * 12) * object.userData.bump * 0.08;
      stones.forEach((stone, index) => {
        stone.position.y = stone.userData.homeY + Math.sin(elapsed * 9 - index) * object.userData.bump * 0.08;
      });
      object.userData.spin.y *= Math.pow(0.9, dt * 60);
    },
  });
}

function createBeadOrbit() {
  const root = new THREE.Group();
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.84, 0.045, 14, 96),
    makePhysical(0x40484d, { roughness: 0.34, metalness: 0.32 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.25;
  root.add(ring);

  const beads = [];
  for (let i = 0; i < 8; i++) {
    const bead = new THREE.Mesh(
      new THREE.SphereGeometry(0.13, 24, 16),
      makePhysical(i % 2 ? palette.coral : palette.cool, { roughness: 0.28, clearcoat: 0.75 }),
    );
    bead.userData.angle = (Math.PI * 2 * i) / 8;
    bead.position.y = 0.25;
    root.add(bead);
    beads.push(bead);
  }

  root.userData.beadSpeed = 0.8;
  root.userData.direction = 1;
  return addFidget({
    root,
    name: "Bead orbit",
    kind: "beads",
    base: new THREE.Vector3(-3.15, 0, 1.12),
    onClick: (object) => {
      object.userData.direction *= -1;
      object.userData.beadSpeed += 2.6;
      playChord(object.userData.direction > 0 ? [420, 520, 640] : [640, 520, 420], 0.08, "sine", 0.024);
      setStatus(`Bead orbit: ${object.userData.direction > 0 ? "forward" : "reverse"}`);
    },
    tick: (object, dt) => {
      object.userData.beadSpeed *= Math.pow(0.982, dt * 60);
      beads.forEach((bead, i) => {
        bead.userData.angle += object.userData.beadSpeed * object.userData.direction * dt * (i % 2 ? 0.78 : 1);
        bead.position.x = Math.cos(bead.userData.angle) * 0.84;
        bead.position.z = Math.sin(bead.userData.angle) * 0.84;
      });
    },
  });
}

function onPointerDown(event) {
  ensureAudio();
  canvas.setPointerCapture(event.pointerId);
  pointerStart = { x: event.clientX, y: event.clientY };
  lastPointer = { x: event.clientX, y: event.clientY };
  setPointer(event);

  const hits = raycaster.intersectObjects(interactables, false);
  if (hits.length) {
    active = hits[0].object.userData.root;
    active.userData.selected = true;
    active.userData.velocity.multiplyScalar(0);
    active.userData.spin.multiplyScalar(0.65);
    raycaster.ray.intersectPlane(dragPlane, dragPoint);
    lastPoint.copy(dragPoint);
    playTone(160, 0.045, "sine", 0.018, 120);
    setStatus(`${active.userData.name}: hold and move`);
  } else {
    isOrbiting = true;
  }
}

function onPointerMove(event) {
  const dx = event.clientX - lastPointer.x;
  const dy = event.clientY - lastPointer.y;
  lastPointer = { x: event.clientX, y: event.clientY };

  if (active) {
    setPointer(event);
    if (raycaster.ray.intersectPlane(dragPlane, worldPoint)) {
      active.userData.onDrag?.(active, worldPoint);
      if (active.userData.kind !== "slider") {
        active.position.x += worldPoint.x - lastPoint.x;
        active.position.z += worldPoint.z - lastPoint.z;
        active.position.x = THREE.MathUtils.clamp(active.position.x, -4.5, 4.5);
        active.position.z = THREE.MathUtils.clamp(active.position.z, -3.4, 3.4);
        active.userData.velocity.set(worldPoint.x - lastPoint.x, 0, worldPoint.z - lastPoint.z).multiplyScalar(16);
      }
      active.rotation.y += dx * 0.006;
      const now = performance.now();
      if (now - active.userData.dragSoundAt > 110) {
        active.userData.dragSoundAt = now;
        playNoise(0.035, active.userData.kind === "squish" ? 0.009 : 0.012, active.userData.kind === "slider" ? 1200 : 650);
      }
      lastPoint.copy(worldPoint);
    }
  } else if (isOrbiting) {
    cameraState.yaw -= dx * 0.006;
    cameraState.pitch = THREE.MathUtils.clamp(cameraState.pitch + dy * 0.004, 0.45, 1.28);
    updateCamera();
  }
}

function onPointerUp(event) {
  const moved = Math.hypot(event.clientX - pointerStart.x, event.clientY - pointerStart.y);
  if (active) {
    if (moved < 7) {
      setPointer(event);
      const hits = raycaster.intersectObjects(interactables, false);
      active.userData.onClick?.(active, hits[0]);
    } else {
      const speed = active.userData.velocity.length();
      if (speed > 0.35) playTone(120 + Math.min(speed, 4) * 38, 0.07, "triangle", 0.022, 90);
      setStatus(`${active.userData.name}: released`);
    }
    active.userData.selected = false;
  }
  active = null;
  isOrbiting = false;
}

function onWheel(event) {
  event.preventDefault();
  cameraState.distance = THREE.MathUtils.clamp(cameraState.distance + event.deltaY * 0.006, 6.3, 15);
  updateCamera();
}

function setPointer(event) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -(((event.clientY - rect.top) / rect.height) * 2 - 1);
  raycaster.setFromCamera(pointer, camera);
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.033);
  const elapsed = clock.elapsedTime;

  fidgets.forEach((object, index) => {
    if (!object.userData.selected) {
      object.position.addScaledVector(object.userData.velocity, dt);
      object.userData.velocity.multiplyScalar(Math.pow(0.88, dt * 60));
      object.position.x = THREE.MathUtils.clamp(object.position.x, -4.8, 4.8);
      object.position.z = THREE.MathUtils.clamp(object.position.z, -3.6, 3.6);
    }

    if (zenDrift && !object.userData.selected) {
      object.rotation.y += Math.sin(elapsed * 0.48 + index) * dt * 0.05;
    }

    object.userData.tick?.(object, dt, elapsed);
  });

  renderer.render(scene, camera);
}

function updateCamera() {
  const distance = cameraState.distance * (window.innerWidth < 640 ? 1.32 : 1);
  const x = Math.sin(cameraState.yaw) * Math.sin(cameraState.pitch) * distance;
  const y = Math.cos(cameraState.pitch) * distance + 1.25;
  const z = Math.cos(cameraState.yaw) * Math.sin(cameraState.pitch) * distance;
  camera.position.set(x, y, z);
  camera.lookAt(cameraTarget);
}

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  updateCamera();
}

function resetObjects() {
  fidgets.forEach((object) => {
    object.position.copy(object.userData.home);
    object.rotation.set(0, 0, 0);
    object.userData.velocity.set(0, 0, 0);
    object.userData.spin.set(0, 0, 0);
    object.traverse((child) => {
      if (!child.isMesh) return;
      if (child.userData.homePosition) child.position.copy(child.userData.homePosition);
      if (child.userData.homeRotation) child.rotation.copy(child.userData.homeRotation);
      if (child.userData.homeScale) child.scale.copy(child.userData.homeScale);
      if (child.userData.isToggle) child.userData.on = false;
      if (child.userData.isIndicator) child.material.opacity = 0.35;
    });
    if (object.userData.kind === "slider") {
      object.userData.slide = -0.75;
      object.userData.lastDetent = -1;
    }
    if (object.userData.kind === "squish") {
      object.userData.squish = 0;
      object.userData.squishTone = 0;
    }
    if (object.userData.kind === "stack") object.userData.bump = 0;
    if (object.userData.kind === "spin") object.userData.glow = 0;
    if (object.userData.kind === "beads") object.userData.direction = 1;
  });
  playChord([320, 260, 210], 0.08, "triangle", 0.026);
  setStatus("Everything is back on the desk");
}

function setStatus(text) {
  statusText.textContent = text;
}
