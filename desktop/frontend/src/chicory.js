// Chicory: a real-time 3D panda companion for the Chicory desktop app.
// One shared WebGL renderer draws every Chicory on the page into its own 2D canvas,
// so a page can show many of them without running out of WebGL contexts.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export const MOODS = ['idle', 'look', 'yawn', 'wave', 'sent', 'search', 'browse', 'calendar', 'mail', 'think', 'write', 'reply', 'sleep'];

const reduceMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const lerp = (a, b, k) => a + (b - a) * k;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// the pointer, shared by every Chicory on the page, so it can look at you
const pointer = { x: 0, y: 0, at: -1e9 };
if (typeof window !== 'undefined') {
  window.addEventListener('pointermove', (e) => { pointer.x = e.clientX; pointer.y = e.clientY; pointer.at = performance.now(); }, { passive: true });
}

// springs give every motion weight, overshoot and follow-through
class Spring {
  constructor(x = 0, freq = 3, damp = 0.8) { this.x = x; this.v = 0; this.f = freq; this.z = damp; }
  step(target, dt) {
    const w = TAU * this.f, n = Math.max(1, Math.ceil(dt * 120)), h = dt / n;
    for (let i = 0; i < n; i++) { this.v += (w * w * (target - this.x) - 2 * this.z * w * this.v) * h; this.x += this.v * h; }
    return this.x;
  }
}

// ---------- shared renderer ----------
let R = null;
function shared() {
  if (R) return R;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, premultipliedAlpha: false });
  renderer.setPixelRatio(1);
  renderer.setSize(640, 790, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);
  renderer.autoClear = false;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  R = { renderer, env, list: new Set(), raf: 0, last: 0, mats: makeMaterials(), geo: makeGeometries() };
  const tick = (now) => {
    R.raf = requestAnimationFrame(tick);
    if (document.hidden) { R.last = now; return; }
    const dt = clamp((now - (R.last || now)) / 1000, 0, 1 / 20);
    R.last = now;
    const still = reduceMotion();
    for (const inst of R.list) {
      if (!inst.visible && !inst.dirty) continue;
      if (still && !inst.dirty && inst.drawn > 40) continue;
      drawInstance(inst, still ? inst.stillT : now / 1000, still ? 1 / 20 : dt, still);
    }
  };
  R.raf = requestAnimationFrame(tick);
  return R;
}

function drawInstance(inst, t, dt, still) {
  const { renderer } = R;
  const c = inst.canvas;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (!c.clientWidth) return;
  const size = renderer.getSize(new THREE.Vector2());
  if (w > size.x || h > size.y) renderer.setSize(Math.max(w, size.x), Math.max(h, size.y), false);
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  inst.update(t, dt, still);
  inst.camera.aspect = w / h;
  inst.camera.updateProjectionMatrix();
  renderer.setViewport(0, 0, w, h);
  renderer.setScissor(0, 0, w, h);
  renderer.setScissorTest(true);
  renderer.clear();
  renderer.render(inst.scene, inst.camera);
  renderer.setScissorTest(false);
  const ctx = inst.ctx;
  ctx.clearRect(0, 0, w, h);
  const H = renderer.domElement.height;
  ctx.drawImage(renderer.domElement, 0, H - h, w, h, 0, 0, w, h);
  inst.dirty = false;
  inst.drawn = (inst.drawn || 0) + 1;
}

// ---------- materials and shapes ----------
function makeMaterials() {
  const plush = (color, sheenColor) => new THREE.MeshPhysicalMaterial({
    color, roughness: 0.62, metalness: 0, sheen: 1, sheenColor, sheenRoughness: 0.55, clearcoat: 0.08, clearcoatRoughness: 0.6,
  });
  const gloss = (color, rough = 0.18) => new THREE.MeshPhysicalMaterial({ color, roughness: rough, clearcoat: 1, clearcoatRoughness: 0.08 });
  const matte = (color, rough = 0.45) => new THREE.MeshStandardMaterial({ color, roughness: rough });
  return {
    fur: plush(0xf2e9df, 0xfff6ec),
    furWarm: plush(0xebdfd2, 0xfff3e6),
    ink: plush(0x2c1d1c, 0x7a5c57),
    bead: gloss(0x140b0a, 0.06),
    sclera: gloss(0xfffdf9, 0.25),
    glint: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    lid: new THREE.MeshBasicMaterial({ color: 0xfff7ef }),
    blush: new THREE.MeshStandardMaterial({ color: 0xf29a90, roughness: 0.9, transparent: true, opacity: 0.55, depthWrite: false }),
    earPink: plush(0xe9a39b, 0xffd6d0),
    mouth: gloss(0x2a1615, 0.3),
    tongue: matte(0xf08a84, 0.5),
    ring: gloss(0x5a3b35, 0.25),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xcfe1f8, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.62 }),
    globe: gloss(0x7cc3a6, 0.3),
    globeLine: matte(0x2f6e5f, 0.5),
    paper: matte(0xfffcf7, 0.7),
    red: gloss(0xe1685f, 0.35),
    envelope: matte(0xf6dc94, 0.6),
    envLine: matte(0xa7802c, 0.6),
    pencil: gloss(0xf2c25e, 0.35),
    wood: matte(0xf0cfa0, 0.6),
    lead: gloss(0x3a2a28, 0.3),
    inkLine: matte(0x9a4a2c, 0.5),
    teal: gloss(0x4f9383, 0.2), gold: gloss(0xe0ae58, 0.2), coral: gloss(0xe7867f, 0.2),
  };
}

function makeGeometries() {
  return {
    sphere: new THREE.SphereGeometry(1, 48, 32),
    smallSphere: new THREE.SphereGeometry(1, 24, 16),
    capsule: new THREE.CapsuleGeometry(0.2, 0.36, 8, 20),
    arcUp: new THREE.TorusGeometry(0.075, 0.019, 8, 24, Math.PI),
    smileArc: new THREE.TorusGeometry(0.07, 0.019, 8, 20, Math.PI),
    star: makeStar(),
    capTop: new THREE.SphereGeometry(1, 32, 12, 0, TAU, 0, Math.PI / 2),
    brow: new THREE.CapsuleGeometry(0.03, 0.11, 6, 12),
    ring: new THREE.TorusGeometry(0.2, 0.045, 14, 40),
    lensDisc: new THREE.CylinderGeometry(0.19, 0.19, 0.03, 40),
    handle: new THREE.CapsuleGeometry(0.045, 0.24, 6, 12),
    globeRing: new THREE.TorusGeometry(0.235, 0.012, 6, 40),
    box: new THREE.BoxGeometry(1, 1, 1),
    stick: new THREE.CylinderGeometry(1, 1, 1, 18),
    cone: new THREE.ConeGeometry(1, 1, 18),
  };
}

function makeStar() {
  const s = new THREE.Shape();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 0.045 : 0.15;
    const a = (i / 8) * TAU + Math.PI / 2;
    if (i === 0) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 3 });
}

let shadowTex = null;
function shadowTexture() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0, 'rgba(63,43,41,0.42)'); grd.addColorStop(0.6, 'rgba(63,43,41,0.14)'); grd.addColorStop(1, 'rgba(63,43,41,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  shadowTex = new THREE.CanvasTexture(c); shadowTex.colorSpace = THREE.SRGBColorSpace;
  return shadowTex;
}
const zTexCache = {};
function zTexture() {
  if (zTexCache.t) return zTexCache.t;
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  g.font = '700 78px "Hanken Grotesk", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = '#7a6664'; g.fillText('z', 48, 52);
  zTexCache.t = new THREE.CanvasTexture(c); zTexCache.t.colorSpace = THREE.SRGBColorSpace;
  return zTexCache.t;
}

function mesh(geo, mat, pos, scale, rot) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(...pos);
  if (scale) typeof scale === 'number' ? m.scale.setScalar(scale) : m.scale.set(...scale);
  if (rot) m.rotation.set(...rot);
  return m;
}

// ---------- the character ----------
function buildChicory() {
  const { mats: M, geo: G } = R;
  const scene = new THREE.Scene();
  scene.environment = R.env;
  scene.environmentIntensity = 0.5;
  const key = new THREE.DirectionalLight(0xfff4e8, 1.9); key.position.set(-3, 4.5, 5); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffe2c8, 1.3); rim.position.set(3.5, 2.5, -4); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xdfe8ff, 0.45); fill.position.set(4, -1, 3); scene.add(fill);
  scene.add(new THREE.HemisphereLight(0xfffaf2, 0xb89a86, 0.55));

  const camera = new THREE.PerspectiveCamera(24, 120 / 148, 0.1, 50);
  camera.position.set(0, 0.25, 10.2);
  camera.lookAt(0, -0.22, 0);

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.MeshBasicMaterial({ map: shadowTexture(), transparent: true, depthWrite: false }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = -2.18; scene.add(shadow);

  const root = new THREE.Group(); scene.add(root);          // hop and sway
  const squash = new THREE.Group(); squash.position.y = -2.15; root.add(squash);
  const body = new THREE.Group(); body.position.y = 2.15; squash.add(body);

  // body, belly, legs
  body.add(mesh(G.sphere, M.fur, [0, -1.28, 0], [0.92, 0.84, 0.8]));
  body.add(mesh(G.sphere, M.furWarm, [0, -1.36, 0.5], [0.5, 0.45, 0.32]));
  const legL = mesh(G.sphere, M.ink, [-0.46, -1.95, 0.28], [0.36, 0.26, 0.44]); body.add(legL);
  const legR = mesh(G.sphere, M.ink, [0.46, -1.95, 0.28], [0.36, 0.26, 0.44]); body.add(legR);
  // a black band over the shoulders, like a real panda
  body.add(mesh(G.sphere, M.ink, [0, -0.78, -0.08], [0.84, 0.3, 0.66]));

  const arm = (side) => {
    const pivot = new THREE.Group(); pivot.position.set(0.7 * side, -0.82, 0.08);
    const m = mesh(G.capsule, M.ink, [0, -0.3, 0], [1, 1, 1]); pivot.add(m);
    const hand = new THREE.Group(); hand.position.set(0, -0.58, 0.02); pivot.add(hand);
    body.add(pivot);
    return { pivot, hand };
  };
  const armL = arm(-1), armR = arm(1);

  // head
  const head = new THREE.Group(); head.position.set(0, -0.6, 0); body.add(head);
  const H = new THREE.Group(); H.position.set(0, 0.92, 0); head.add(H);
  H.add(mesh(G.sphere, M.fur, [0, 0, 0], [1.14, 0.98, 0.98]));
  const ears = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Group(); e.position.set(0.8 * s, 0.6, -0.12); H.add(e);
    e.add(mesh(G.sphere, M.ink, [0, 0.16, 0], [0.36, 0.36, 0.24]));
    e.add(mesh(G.sphere, M.earPink, [0, 0.14, 0.15], [0.18, 0.18, 0.1]));
    ears.push(e);
  }
  // eye patches follow the head's surface
  for (const s of [-1, 1]) {
    const p = mesh(G.sphere, M.ink, [0.4 * s, 0.0, 0.8], [0.25, 0.32, 0.2], [0, 0.4 * s, -0.6 * s]);
    H.add(p);
  }
  const eyes = { open: new THREE.Group(), happy: new THREE.Group(), shut: new THREE.Group(), pupils: [], lids: [], glints: [] };
  for (const s of [-1, 1]) {
    const g = new THREE.Group(); g.position.set(0.38 * s, 0.04, 0.985); g.rotation.y = 0.38 * s;
    g.add(mesh(G.smallSphere, M.sclera, [0, 0, 0], [0.135, 0.145, 0.06]));
    const pupil = new THREE.Group();
    pupil.add(mesh(G.smallSphere, M.bead, [0, -0.005, 0.025], [0.117, 0.127, 0.065]));
    pupil.add(mesh(G.smallSphere, M.glint, [0.04, 0.045, 0.085], 0.036));
    pupil.add(mesh(G.smallSphere, M.glint, [-0.035, -0.045, 0.08], 0.016));
    g.add(pupil); eyes.pupils.push(pupil);
    const lid = mesh(G.capTop, M.ink, [0, 0, 0], [0.15, 0.16, 0.085], [-1.57, 0, 0]); g.add(lid);
    eyes.lids.push(lid); eyes.glints.push(pupil.children[1], pupil.children[2]);
    eyes.open.add(g);
    const hp = mesh(G.arcUp, M.lid, [0.38 * s, 0.0, 1.03], 1.15, [0, 0.38 * s, 0]); eyes.happy.add(hp);
    const sh = mesh(G.arcUp, M.lid, [0.38 * s, 0.07, 1.03], 1.15, [0, 0.38 * s, Math.PI]); eyes.shut.add(sh);
  }
  H.add(eyes.open, eyes.happy, eyes.shut);
  // brows: soft dashes above the patches that carry most of the feeling
  const brows = [];
  for (const s of [-1, 1]) {
    const b = new THREE.Group(); b.position.set(0.38 * s, 0.4, 0.85); b.rotation.set(-0.42, 0.36 * s, 0); H.add(b);
    b.add(mesh(G.brow, M.ink, [0, 0, 0], 1, [0, 0, Math.PI / 2]));
    brows.push(b);
  }
  // muzzle, nose, mouths, cheeks
  H.add(mesh(G.sphere, M.furWarm, [0, -0.28, 0.8], [0.36, 0.25, 0.24]));
  H.add(mesh(G.smallSphere, M.bead, [0, -0.17, 1.03], [0.12, 0.085, 0.075]));
  const mouth = { smile: new THREE.Group(), o: new THREE.Group(), open: new THREE.Group() };
  for (const s of [-1, 1]) mouth.smile.add(mesh(G.smileArc, M.mouth, [0.08 * s, -0.31, 1.03], 1.2, [0.45, 0.15 * s, Math.PI]));
  mouth.o.add(mesh(G.smallSphere, M.mouth, [0, -0.35, 0.99], [0.075, 0.092, 0.05]));
  mouth.open.add(mesh(G.smallSphere, M.mouth, [0, -0.345, 0.99], [0.14, 0.1, 0.05]));
  mouth.open.add(mesh(G.smallSphere, M.tongue, [0, -0.39, 1.02], [0.078, 0.042, 0.03]));
  H.add(mouth.smile, mouth.o, mouth.open);
  const cheeks = new THREE.Group(); H.add(cheeks);
  for (const s of [-1, 1]) cheeks.add(mesh(G.smallSphere, M.blush, [0.67 * s, -0.24, 0.74], [0.2, 0.115, 0.06], [0, 0.65 * s, 0]));

  // props held in the right hand
  const props = {};
  const mag = new THREE.Group();
  mag.add(mesh(G.ring, M.ring, [0, 0.26, 0]));
  mag.add(mesh(G.lensDisc, M.lens, [0, 0.26, 0], 1, [Math.PI / 2, 0, 0]));
  mag.add(mesh(G.handle, M.ring, [0, -0.04, 0]));
  props.glass = mag;
  const globe = new THREE.Group();
  const ball = new THREE.Group(); ball.position.y = 0.26; globe.add(ball);
  ball.add(mesh(G.sphere, M.globe, [0, 0, 0], 0.22));
  ball.add(mesh(G.globeRing, M.globeLine, [0, 0, 0], 1, [Math.PI / 2, 0, 0]));
  ball.add(mesh(G.globeRing, M.globeLine, [0, 0, 0], 1, [0, 0, 0]));
  ball.add(mesh(G.globeRing, M.globeLine, [0, 0, 0], 1, [0, Math.PI / 2, 0]));
  globe.userData.ball = ball;
  props.globe = globe;
  const cal = new THREE.Group();
  cal.add(mesh(G.box, M.paper, [0, 0.24, 0], [0.42, 0.38, 0.07]));
  cal.add(mesh(G.box, M.red, [0, 0.39, 0.005], [0.43, 0.11, 0.08]));
  for (const x of [-0.11, 0.11]) cal.add(mesh(G.stick, M.ring, [x, 0.46, 0.02], [0.022, 0.09, 0.022]));
  for (const [x, m] of [[-0.11, M.ring], [0, M.ring], [0.11, M.teal]]) cal.add(mesh(G.smallSphere, m, [x, 0.2, 0.045], 0.03));
  props.calendar = cal;
  const env = new THREE.Group();
  env.add(mesh(G.box, M.envelope, [0, 0.24, 0], [0.5, 0.33, 0.06]));
  for (const s of [-1, 1]) env.add(mesh(G.box, M.envLine, [0.12 * s, 0.31, 0.033], [0.29, 0.025, 0.01], [0, 0, 0.5 * s]));
  props.envelope = env;
  for (const k in props) { props[k].visible = false; body.add(props[k]); }

  // notepad and pencil for writing
  const pad = new THREE.Group(); pad.position.set(0.18, -1.38, 1.0); pad.rotation.set(-0.9, -0.1, 0); pad.scale.setScalar(1.2); body.add(pad);
  pad.add(mesh(G.box, M.paper, [0, 0, 0], [0.7, 0.48, 0.04]));
  const scribble = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(
    Array.from({ length: 13 }, (_, i) => new THREE.Vector3(-0.25 + i * 0.042, 0.08 + Math.sin(i * 1.4) * 0.035, 0.03))), 60, 0.012, 6), M.inkLine);
  pad.add(scribble);
  pad.add(mesh(G.box, M.envLine, [-0.08, -0.08, 0.025], [0.34, 0.018, 0.005]));
  const pencil = new THREE.Group();
  pencil.add(mesh(G.stick, M.pencil, [0, 0.12, 0], [0.045, 0.42, 0.045]));
  pencil.add(mesh(G.cone, M.wood, [0, -0.13, 0], [0.045, 0.09, 0.045], [Math.PI, 0, 0]));
  pencil.add(mesh(G.cone, M.lead, [0, -0.19, 0], [0.016, 0.035, 0.016], [Math.PI, 0, 0]));
  pencil.visible = false; body.add(pencil); props.pencil = pencil;

  // things that float around
  const orbit = new THREE.Group(); orbit.position.set(0, 1.55, 0); orbit.rotation.x = 0.35; root.add(orbit);
  [[M.teal, 0.1], [M.gold, 0.085], [M.coral, 0.075]].forEach(([m, r], i) => {
    const a = (i / 3) * TAU; orbit.add(mesh(G.sphere, m, [Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42], r));
  });
  const sparks = new THREE.Group(); root.add(sparks);
  [[-1.25, 0.9, M.gold, 1.2], [1.25, 1.1, M.teal, 1], [0.85, 1.65, M.coral, 0.7]].forEach(([x, y, m, s]) => sparks.add(mesh(G.star, m, [x, y, 0.3], s)));
  const burst = new THREE.Group(); burst.position.set(0, 1.25, 0.2); root.add(burst);
  [-0.55, 0, 0.55].forEach((a) => {
    const b = mesh(G.capsule, M.gold, [Math.sin(a) * 0.45, Math.cos(a) * 0.45, 0], [0.22, 0.45, 0.22], [0, 0, -a]); burst.add(b);
  });
  const zs = new THREE.Group(); root.add(zs);
  const zMat = new THREE.SpriteMaterial({ map: zTexture(), transparent: true, depthWrite: false });
  [0, 1, 2].forEach((i) => { const sp = new THREE.Sprite(zMat.clone()); sp.userData.i = i; zs.add(sp); });

  return { scene, camera, root, squash, body, head, H, ears, brows, eyes, mouth, cheeks, armL, armR, props, pad, pencil, scribble, orbit, sparks, burst, zs, shadow };
}

// what each mood looks like
const CFG = {
  idle: {}, look: {}, yawn: { eyes: 'shut', mouth: 'o' }, wave: { arm: 'wave', eyes: 'happy', mouth: 'open' },
  sent: { mouth: 'o', burst: true }, search: { arm: 'up', prop: 'glass' }, browse: { arm: 'up', prop: 'globe' },
  calendar: { arm: 'up', prop: 'calendar' }, mail: { arm: 'up', prop: 'envelope' },
  think: { arm: 'chin', orbit: true }, write: { arm: 'write' }, reply: { eyes: 'happy', mouth: 'open', sparks: true },
  sleep: { eyes: 'shut', zzz: true },
};

const FRAME = {
  full: { pos: [0, 0.25, 10.2], at: [0, -0.22, 0], fov: 24 },
  face: { pos: [0, 0.5, 7.0], at: [0, 0.36, 0], fov: 23 },
};

function makeInstance(canvas, mood, framing) {
  const c = buildChicory();
  const small = (canvas.clientWidth || 120) < 70;
  const f = FRAME[framing] || FRAME[small ? 'face' : 'full'];
  c.camera.fov = f.fov; c.camera.position.set(...f.pos); c.camera.lookAt(...f.at);
  const phase = Math.random() * 10;
  const S = {};
  const sp = (k, x, fr, z) => (S[k] = new Spring(x, fr, z));
  sp('y', 0, 3.2, 0.5); sp('sq', 1, 4.2, 0.42); sp('lean', 0, 1.4, 0.9); sp('turn', 0, 1.6, 0.85);
  sp('hYaw', 0, 2.4, 0.72); sp('hPitch', 0, 2.4, 0.72); sp('hTilt', 0, 2, 0.7); sp('lag', 0, 4, 0.4);
  sp('eyeX', 0, 9, 0.95); sp('eyeY', 0, 9, 0.95); sp('open', 1, 7, 1); sp('lid', 0, 5, 1);
  sp('aRx', -0.3, 3, 0.6); sp('aRz', 0.32, 3, 0.6); sp('aLx', -0.3, 3, 0.6); sp('aLz', -0.32, 3, 0.6);
  sp('browL', 0, 5, 0.6); sp('browR', 0, 5, 0.6); sp('browTilt', 0.1, 4, 0.7);
  sp('cheek', 0.55, 3, 1); sp('ear', 0, 5, 0.3); sp('earL', 0, 7, 0.22); sp('earR', 0, 7, 0.22); sp('ps', 0, 4.5, 0.5);
  let blinkAt = 1 + Math.random() * 2, blinkUntil = 0, twice = false;
  let glance = { x: 0, y: 0, until: 0 };
  const v = new THREE.Vector3();
  const inst = {
    canvas, ctx: canvas.getContext('2d'), scene: c.scene, camera: c.camera, mood, visible: true, dirty: true, stillT: 1.3, shown: null,
    update(tAbs, dt, still) {
      const t = tAbs + phase;
      const cfg = CFG[inst.mood] || {};
      const m = inst.mood;

      // where to look: at your pointer while it moves, otherwise at you, with the odd glance away
      let gaze = { x: 0, y: 0 };
      if (!still && performance.now() - pointer.at < 4000) {
        const r = canvas.getBoundingClientRect();
        const sx = Math.max(240, r.width * 2.5);
        gaze = { x: clamp((pointer.x - (r.left + r.width / 2)) / sx, -1, 1), y: clamp((r.top + r.height * 0.35 - pointer.y) / sx, -1, 1) };
      } else if (!still) {
        if (t > glance.until) {
          const away = Math.random() < 0.35;
          glance = { x: away ? (Math.random() * 2 - 1) * 0.7 : 0, y: away ? (Math.random() * 2 - 1) * 0.4 : 0, until: t + (away ? 0.8 + Math.random() : 2.5 + Math.random() * 3) };
        }
        gaze = glance;
      }

      const T = {
        y: 0, sq: 1, lean: Math.sin(t * 0.8) * 0.02, hYaw: gaze.x * 0.3, hPitch: -gaze.y * 0.15 + Math.sin(t * 1.7) * 0.015,
        hTilt: 0.06 + Math.sin(t * 0.6) * 0.03, eyeX: gaze.x * 0.035, eyeY: gaze.y * 0.03,
        aRz: 0.32, aRx: -0.3, aLz: -0.32, aLx: -0.3, open: cfg.eyes ? 0 : 1, lid: 0,
        browL: 0, browR: 0, browTilt: 0.1, cheek: 0.6, ear: 0,
      };
      const breathe = Math.sin(t * 1.8);
      T.aRz += breathe * 0.02; T.aLz -= breathe * 0.02;
      let yawnK = 0;
      if (m === 'look') { const q = Math.sin(t * 0.8); T.hYaw = q * 0.5; T.eyeX = Math.sign(q) * Math.min(1, Math.abs(q) * 2) * 0.04; T.hTilt = 0.04 + q * 0.06; T.browL = T.browR = 0.3; }
      if (m === 'yawn') {
        const u = (t % 4.2) / 4.2; yawnK = smooth(0, 0.35, u) * (1 - smooth(0.55, 0.85, u));
        T.hPitch = -0.2 * yawnK; T.hTilt = 0.06; T.aRz = 0.32 + 2.0 * yawnK; T.aLz = -0.32 - 2.0 * yawnK; T.aRx = T.aLx = -0.3 - 0.3 * yawnK;
        T.browL = T.browR = 0.7 * yawnK; T.browTilt = 0.35 * yawnK; T.sq = 1 + 0.03 * yawnK;
      }
      if (m === 'wave') { T.aRz = 2.55 + Math.sin(t * 7) * 0.32; T.aRx = 0.1; T.hTilt = 0.14; T.hYaw = 0.12; T.browL = T.browR = 0.55; T.browTilt = 0.25; T.cheek = 0.75; }
      if (m === 'sent') {
        const u = (t % 2.6) / 2.6;
        const dip = u < 0.1 ? Math.sin(u / 0.1 * Math.PI) : 0;
        const air = u > 0.1 && u < 0.34 ? Math.sin((u - 0.1) / 0.24 * Math.PI) : 0;
        T.y = air * 0.28; T.sq = 1 - dip * 0.07 + air * 0.03; T.ear = air; T.browL = T.browR = 1; T.hPitch -= air * 0.08;
      }
      if (cfg.arm === 'up') {
        const w = Math.sin(t * 2.4);
        T.aRz = 2.25 + w * 0.22; T.aRx = -0.35; T.hYaw = 0.22 + w * 0.1; T.hTilt = 0.08; T.eyeX = 0.04; T.eyeY = 0.03;
        T.lid = 0.18; T.browTilt = -0.45; T.browL = T.browR = -0.15;
      }
      if (m === 'think') { T.aRz = 2.75; T.aRx = -1.25; T.hTilt = 0.17; T.hYaw = -0.12; T.eyeX = 0.025; T.eyeY = 0.04; T.browR = 1; T.browL = -0.1; T.browTilt = 0.2; }
      if (m === 'write') {
        T.aRz = 0.42 + Math.sin(t * 13) * 0.07; T.aRx = -1.45 + Math.sin(t * 9) * 0.05; T.hPitch = 0.2; T.hYaw = 0.15;
        T.eyeX = 0.01; T.eyeY = -0.035; T.lid = 0.3; T.browTilt = -0.3; T.browL = T.browR = -0.1;
      }
      if (m === 'reply') {
        const u = (t % 1.9) / 1.9;
        const crouch = u < 0.1 ? Math.sin(u / 0.1 * Math.PI) : 0;
        const air = u > 0.1 && u < 0.45 ? Math.sin((u - 0.1) / 0.35 * Math.PI) : 0;
        const land = u > 0.45 && u < 0.56 ? Math.sin((u - 0.45) / 0.11 * Math.PI) : 0;
        T.y = air * 0.55; T.sq = 1 - crouch * 0.1 - land * 0.08 + air * 0.04; T.ear = air - land * 0.6;
        T.aRz = 0.9 + air * 1.2; T.aLz = -0.9 - air * 1.2; T.cheek = 0.8; T.browL = T.browR = 0.6 + air * 0.4; T.browTilt = 0.25;
      }
      if (m === 'sleep') { T.hPitch = 0.24 + Math.sin(t * 1.1) * 0.05; T.hTilt = 0.16; T.hYaw = 0; T.lean = 0.03 + Math.sin(t * 1.1) * 0.015; T.cheek = 0.35; T.browL = T.browR = -0.3; T.browTilt = 0.35; T.eyeX = T.eyeY = 0; }

      // natural blinks: quick to close, a little slower to open, sometimes twice
      if (!still && !cfg.eyes && t > blinkAt) { blinkUntil = t + 0.13; blinkAt = t + (twice ? 0.3 : 2.4 + Math.random() * 3.6); twice = !twice && Math.random() < 0.25; }
      const blinking = !still && t < blinkUntil;
      if (blinking) { S.open.x = Math.max(0, S.open.x - dt * 22); S.open.v = 0; }

      // body
      const y = S.y.step(T.y, dt), sq = S.sq.step(T.sq, dt), yv = S.y.v;
      c.root.position.y = y;
      c.root.rotation.y = S.turn.step(T.hYaw * 0.35, dt);
      c.root.rotation.z = S.lean.step(T.lean, dt);
      c.squash.scale.set(1 + (1 - sq) * 0.6, sq, 1 + (1 - sq) * 0.6);
      c.body.scale.set(1, 1 + breathe * (m === 'sleep' ? 0.026 : 0.016), 1);
      // head moves on its own and trails a beat behind hops
      const lag = S.lag.step(clamp(yv * 0.09, -0.25, 0.25), dt);
      c.head.rotation.set(S.hPitch.step(T.hPitch, dt) + lag, S.hYaw.step(T.hYaw, dt) * 0.65, S.hTilt.step(T.hTilt, dt));
      // ears flop and settle
      const eb = S.ear.step(T.ear, dt), eL = S.earL.step(-yv * 0.14, dt), eR = S.earR.step(-yv * 0.14, dt);
      c.ears.forEach((e, i) => { const s = i ? 1 : -1; e.rotation.z = -s * (eb * 0.14 + (i ? eR : eL)); e.position.y = 0.6 + eb * 0.05; });
      c.armR.pivot.rotation.set(S.aRx.step(T.aRx, dt), 0, S.aRz.step(T.aRz, dt));
      c.armL.pivot.rotation.set(S.aLx.step(T.aLx, dt), 0, S.aLz.step(T.aLz, dt));
      c.shadow.scale.setScalar(1 - y * 0.35);
      c.shadow.material.opacity = 1 - y * 0.6;

      // eyes
      const o = S.open.step(blinking ? 0 : T.open, dt);
      const lid = S.lid.step(T.lid, dt);
      const ex = S.eyeX.step(T.eyeX, dt), ey = S.eyeY.step(T.eyeY, dt);
      c.eyes.open.visible = o > 0.1;
      c.eyes.open.children.forEach((g) => { g.scale.y = Math.max(0.08, o); });
      c.eyes.pupils.forEach((p) => p.position.set(ex, ey, 0));
      c.eyes.lids.forEach((l) => { l.rotation.x = -1.57 + 1.05 * lid; l.visible = lid > 0.02; });
      c.eyes.glints.forEach((g) => { g.visible = lid < 0.2; });
      const arcs = clamp(1 - o * 1.6, 0, 1);
      c.eyes.happy.visible = cfg.eyes === 'happy' && arcs > 0.05; c.eyes.happy.scale.set(1, 0.4 + 0.6 * arcs, 1);
      c.eyes.shut.visible = cfg.eyes === 'shut' && arcs > 0.05; c.eyes.shut.scale.set(1, 0.4 + 0.6 * arcs, 1);
      // brows lift with surprise and joy, knit when focused, droop when sleepy
      const bL = S.browL.step(T.browL, dt), bR = S.browR.step(T.browR, dt), bt = S.browTilt.step(T.browTilt, dt);
      c.brows.forEach((b, i) => { const s = i ? 1 : -1; b.position.y = 0.4 + (i ? bR : bL) * 0.055 - (blinking ? 0.012 : 0); b.rotation.z = -s * bt * 0.45; });
      // mouth and cheeks
      c.mouth.smile.visible = !cfg.mouth; c.mouth.o.visible = cfg.mouth === 'o'; c.mouth.open.visible = cfg.mouth === 'open';
      if (m === 'yawn') { const k = 0.6 + yawnK * 1.0; c.mouth.o.scale.set(0.85 + yawnK * 0.4, k, 1); } else c.mouth.o.scale.set(1, 1, 1);
      const ck = S.cheek.step(T.cheek, dt);
      c.cheeks.children.forEach((ch) => { ch.material.opacity = ck; });

      // props pop in with a little overshoot, shrink away before the next, and stay upright in the paw
      const want = cfg.prop || (m === 'write' ? 'pencil' : null);
      if (want !== inst.shown && (!inst.shown || S.ps.x < 0.04)) inst.shown = want;
      const ps = Math.max(0, S.ps.step(want && want === inst.shown ? 1 : 0, dt));
      c.scene.updateMatrixWorld(true);
      c.armR.hand.getWorldPosition(v); c.body.worldToLocal(v);
      for (const k in c.props) c.props[k].visible = k === inst.shown && ps > 0.01;
      if (inst.shown) {
        const p = c.props[inst.shown];
        const pen = inst.shown === 'pencil';
        p.scale.setScalar((pen ? 1.5 : 1.35) * ps);
        p.position.set(v.x + (pen ? 0 : 0.06), v.y + (pen ? 0.06 : 0.02), v.z + (pen ? 0.14 : 0.22));
        p.rotation.set(0, -0.15, pen ? 0.35 : Math.sin(t * 2.4) * 0.08);
        if (inst.shown === 'globe') p.userData.ball.rotation.y = t * 1.6;
      }
      c.pad.visible = m === 'write';
      if (m === 'write') { const n = c.scribble.geometry.index.count; c.scribble.geometry.setDrawRange(0, Math.floor(((t % 1.8) / 1.8) * n / 6) * 6 || 6); }
      c.orbit.visible = !!cfg.orbit; c.orbit.rotation.y = t * 2.2;
      c.sparks.visible = !!cfg.sparks;
      c.sparks.children.forEach((s, i) => { const k = 0.6 + Math.sin(t * 3.4 + i * 2) * 0.4; s.scale.setScalar(k * [1.2, 1, 0.7][i]); s.rotation.z = t * 0.8 + i; s.rotation.y = Math.sin(t + i) * 0.6; });
      if (cfg.burst) { const u = (t % 2.6) / 2.6; const k = smooth(0.08, 0.2, u) * (1 - smooth(0.34, 0.5, u)); c.burst.scale.setScalar(0.6 + k * 0.5); c.burst.visible = k > 0.02; } else c.burst.visible = false;
      c.zs.visible = !!cfg.zzz;
      c.zs.children.forEach((z) => {
        const u = ((t * 0.33 + z.userData.i / 3) % 1);
        z.position.set(0.75 + u * 0.55, 1.0 + u * 1.0, 0.4);
        const k = 0.26 + z.userData.i * 0.04 + u * 0.12; z.scale.set(k, k, 1);
        z.material.opacity = u < 0.2 ? u / 0.2 : 1 - (u - 0.2) / 0.8;
      });
    },
  };
  return inst;
}

export function mount(canvas, opts = {}) {
  shared();
  const inst = makeInstance(canvas, opts.mood || 'idle', opts.framing);
  R.list.add(inst);
  let io = null;
  if (typeof IntersectionObserver === 'function') {
    io = new IntersectionObserver((es) => { for (const e of es) inst.visible = e.isIntersecting; });
    io.observe(canvas);
  }
  return {
    setMood(m) { inst.mood = MOODS.includes(m) ? m : 'idle'; inst.dirty = true; inst.drawn = 0; },
    destroy() { R.list.delete(inst); if (io) io.disconnect(); },
  };
}
