// Shared 3D stage: used by the desktop (record) and the phone (live preview).
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

// Rigged mannequin with idle / walk / run clips (three.js example asset, MIT).
const MODEL_URL = 'https://cdn.jsdelivr.net/gh/mrdoob/three.js@r170/examples/models/gltf/Xbot.glb';

export const ENVS = {
  studio:   { label: 'Studio',      bg: '#e6ebee', ground: '#eef1f3', fog: [18, 95], hemi: ['#ffffff', '#cdd4d8', 1.5], sun: ['#ffffff', 1.5, [6, 14, 9]], exposure: 1.0 },
  overcast: { label: 'Overcast',    bg: '#9da6ad', ground: '#8a9196', fog: [10, 60], hemi: ['#e4ebef', '#5d6368', 1.5], sun: ['#ffffff', 0.5, [4, 16, 4]], exposure: 1.0 },
  golden:   { label: 'Golden hour', bg: '#e6a06c', ground: '#a47b5d', fog: [14, 80], hemi: ['#ffd2a0', '#4b3022', 0.8], sun: ['#ff9a4d', 3.4, [-16, 4.5, -8]], exposure: 1.05 },
  night:    { label: 'Night',       bg: '#0a1120', ground: '#151c28', fog: [6, 45], hemi: ['#3b5682', '#04060a', 0.6], sun: ['#a9c0ff', 1.0, [-6, 12, -10]], exposure: 1.1 },
  smoky:    { label: 'Smoky room',  bg: '#1d1813', ground: '#2a221b', fog: [3, 22], hemi: ['#8a6a4a', '#0c0906', 0.5], sun: ['#ffd9a8', 1.8, [10, 7, 2]], exposure: 1.15 },
  void:     { label: 'Black void',  bg: '#050505', ground: '#0c0c0c', fog: [8, 40], hemi: ['#ffffff', '#000000', 0.25], sun: ['#ffffff', 2.6, [3, 10, 6]], exposure: 1.0 },
};

export const ANIMS = ['idle', 'walk', 'run', 'agree', 'headShake'];
export const ANIM_LABEL = { idle: 'Idle', walk: 'Walk', run: 'Run', agree: 'Nod', headShake: 'Shake head' };
const SPEED = { idle: 0, walk: 1.3, run: 3.6, agree: 0, headShake: 0 };
const GESTURES = new Set(['agree', 'headShake']);   // head-only clips, layered (additive) on top of idle
const SEAT_H = 0.46, SIT_TIME = 1.6;                 // chair seat height; seconds to turn + sit down

// Footprint (width along local X, depth along local Z) in meters — used by the top-down map.
export const FOOTPRINT = {
  person: [0.6, 0.6, 'circle'], crate: [1, 1], longtable: [6, 1], pillar: [0.7, 0.7, 'circle'], wall: [4, 0.25],
  table: [1.6, 0.9], chair: [0.5, 0.5], car: [1.8, 4.3], tree: [2.2, 2.2, 'circle'], lamp: [0.4, 0.4, 'circle'],
};
export const PROP_TYPES = ['crate', 'pillar', 'wall', 'table', 'chair', 'car', 'tree', 'lamp'];
export const DEFAULT_COLOR = { person: '#2f5662', lamp: '#ffc58a', other: '#b9c0c5' };

// Pills read best in bright colours (the pill-method palette); a dark mannequin colour is swapped for a bright one.
const BRIGHT = ['#e3261f', '#1f5fe3', '#ffe600', '#1fa84a', '#ff7a00', '#d81fb5', '#00c8d7'];
function pillColor(hex) {
  const c = new THREE.Color(hex), hsl = {}; c.getHSL(hsl);
  if (hsl.l >= 0.3) return hex;
  return BRIGHT[Math.abs([...hex].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7)) % BRIGHT.length];
}

// POV sitting: the nearest chair within `reach` m of (x, z) -> where a seated person's eyes are and which way they face.
export const SEATED_EYE = 1.18, STANDING_EYE = 1.6;
export function findSeat(items, x, z, reach = 2.5) {
  let best = null, bd = reach;
  for (const d of items || []) {
    if (d.type !== 'chair') continue;
    const dist = Math.hypot(d.x - x, d.z - z);
    if (dist < bd) { bd = dist; best = d; }
  }
  if (!best) return null;
  const r = THREE.MathUtils.degToRad(best.rot || 0), fx = Math.sin(r), fz = Math.cos(r);   // chairs face their local +z
  return { x: best.x - fx * 0.08, y: SEATED_EYE, z: best.z - fz * 0.08, heading: Math.atan2(-fx, -fz) };
}

export const newId = () => Math.random().toString(36).slice(2, 9);

let modelPromise = null;
function loadModel() {
  if (!modelPromise) {
    modelPromise = new GLTFLoader().loadAsync(MODEL_URL).then((g) => {
      const box = new THREE.Box3().setFromObject(g.scene);
      const h = box.max.y - box.min.y;
      g.scene.userData.fit = h > 0.5 ? 1.8 / h : 1;
      g.userData.additive = {};
      for (const name of GESTURES) {
        const c = THREE.AnimationClip.findByName(g.animations, name);
        if (c) g.userData.additive[name] = THREE.AnimationUtils.makeClipAdditive(c.clone());
      }
      return g;
    }).catch((e) => { console.warn('Mannequin model failed to load, using simple figures.', e); return null; });
  }
  return modelPromise;
}

const shadowed = (m) => { m.castShadow = true; m.receiveShadow = true; return m; };

function fallbackMannequin(mat) {
  const g = new THREE.Group();
  const add = (geo, x, y, z) => { const m = shadowed(new THREE.Mesh(geo, mat)); m.position.set(x, y, z); g.add(m); };
  add(new THREE.CapsuleGeometry(0.2, 0.5, 4, 12), 0, 1.25, 0);
  add(new THREE.SphereGeometry(0.13, 16, 12), 0, 1.72, 0);
  add(new THREE.CapsuleGeometry(0.08, 0.7, 4, 8), -0.11, 0.45, 0);
  add(new THREE.CapsuleGeometry(0.08, 0.7, 4, 8), 0.11, 0.45, 0);
  add(new THREE.CapsuleGeometry(0.06, 0.55, 4, 8), -0.3, 1.2, 0);
  add(new THREE.CapsuleGeometry(0.06, 0.55, 4, 8), 0.3, 1.2, 0);
  return g;
}

const darkMat = new THREE.MeshStandardMaterial({ color: '#2a2d30', roughness: 0.7 });

// ---- pill mode: the "pill method" from the street-pov previs: a striped capsule as tall as the person,
// with a white dot on the side they face (+z) at eye height. Reads instantly for blocking.
function stripes(hex) {
  const c = new THREE.Color(hex), d = new THREE.Color('#141414'), n = 64, px = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = ((x + y) % 32) < 16 ? c : d, i = (y * n + x) * 4;
    px[i] = k.r * 255; px[i + 1] = k.g * 255; px[i + 2] = k.b * 255; px[i + 3] = 255;
  }
  const t = new THREE.DataTexture(px, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 6);
  t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t;
}
const PILL_H = 1.8, PILL_R = 0.22, PILL_EYE = 0.88;
const dotMat = new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.6, emissive: '#f4f4f2', emissiveIntensity: 0.25 });
function makePill(mat, h = PILL_H) {
  const g = new THREE.Group(), r = PILL_R;
  const body = shadowed(new THREE.Mesh(new THREE.CapsuleGeometry(r, h - 2 * r, 8, 28), mat));
  body.position.y = h / 2; g.add(body);
  const ey = h * PILL_EYE, dy = ey - (h - r), zs = Math.sqrt(Math.max(r * r - Math.max(dy, 0) ** 2, 0.0001));
  const dot = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.45, r * 0.08, 32), dotMat);
  dot.rotation.x = Math.PI / 2 - (Math.max(dy, 0) / r) * 0.6; dot.position.set(0, ey, zs); g.add(dot);
  return g;
}

const TABLE_TOP = 0.78;   // top of the long table (things sit here)
const tumblerMat = new THREE.MeshStandardMaterial({ color: '#dfeef2', roughness: 0.08, transparent: true, opacity: 0.45 });
const drinkMat = new THREE.MeshStandardMaterial({ color: '#7a1420', roughness: 0.3 });
const bottleMat = new THREE.MeshStandardMaterial({ color: '#1f3a2a', roughness: 0.2 });
function makeProp(type, mat, item) {
  const G = new THREE.Group();
  const box = (w, h, d, x = 0, y = 0, z = 0, m = mat) => { const o = shadowed(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m)); o.position.set(x, y, z); G.add(o); return o; };
  const cyl = (rt, rb, h, x = 0, y = 0, z = 0, m = mat) => { const o = shadowed(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, 24), m)); o.position.set(x, y, z); G.add(o); return o; };
  switch (type) {
    case 'crate': box(1, 1, 1, 0, 0.5, 0); break;
    case 'longtable': {   // dinner table: `len` m long (local x), 1 m wide, with a place setting at every seat
      const L = item.d.len || 6;
      box(L, 0.06, 1.0, 0, 0.75, 0);
      for (const [x, z] of [[-L / 2 + 0.1, -0.42], [L / 2 - 0.1, -0.42], [-L / 2 + 0.1, 0.42], [L / 2 - 0.1, 0.42]]) box(0.08, 0.72, 0.08, x, 0.36, z);
      const plate = new THREE.MeshStandardMaterial({ color: '#e9e6df', roughness: 0.4 });
      for (const [x, z] of item.d.plates || []) cyl(0.13, 0.13, 0.015, x, 0.79, z, plate);
      // loose things people handle (see the beats doc: pick / place / slide / drink): each is a small group moved every frame
      item.things = {};
      const part = (g, geo, m, y) => { const o = shadowed(new THREE.Mesh(geo, m)); o.position.y = y; g.add(o); };
      for (const th of item.d.things || []) {
        const g = new THREE.Group();
        if (th.kind === 'plate') part(g, new THREE.CylinderGeometry(0.13, 0.13, 0.015, 24), plate, 0.008);
        else if (th.kind === 'bottle') { part(g, new THREE.CylinderGeometry(0.038, 0.04, 0.2, 16), bottleMat, 0.1); part(g, new THREE.CylinderGeometry(0.014, 0.03, 0.1, 12), bottleMat, 0.25); }
        else { part(g, new THREE.CylinderGeometry(0.034, 0.026, 0.11, 16), tumblerMat, 0.055); part(g, new THREE.CylinderGeometry(0.027, 0.023, 0.05, 12), drinkMat, 0.032); }
        g.position.set(th.at[0] - item.d.x, TABLE_TOP, th.at[1] - item.d.z);
        G.add(g); item.things[th.name] = g;
      }
      break;
    }
    case 'pillar': cyl(0.35, 0.35, 4, 0, 2, 0); break;
    case 'wall': box(4, 3, 0.25, 0, 1.5, 0); break;
    case 'table':
      box(1.6, 0.08, 0.9, 0, 0.75, 0);
      for (const [x, z] of [[-0.72, -0.37], [0.72, -0.37], [-0.72, 0.37], [0.72, 0.37]]) box(0.07, 0.72, 0.07, x, 0.36, z);
      break;
    case 'chair':
      box(0.46, 0.05, 0.46, 0, 0.46, 0);
      box(0.46, 0.5, 0.05, 0, 0.73, -0.21);
      for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) box(0.04, 0.45, 0.04, x, 0.22, z);
      break;
    case 'car': {
      box(1.8, 0.7, 4.3, 0, 0.65, 0);
      box(1.6, 0.6, 2.2, 0, 1.28, -0.25);
      for (const [x, z] of [[-0.86, 1.35], [0.86, 1.35], [-0.86, -1.35], [0.86, -1.35]]) {
        const w = cyl(0.36, 0.36, 0.26, x, 0.36, z, darkMat); w.rotation.z = Math.PI / 2;
      }
      break;
    }
    case 'tree': {
      cyl(0.14, 0.2, 2.2, 0, 1.1, 0);
      const c = shadowed(new THREE.Mesh(new THREE.IcosahedronGeometry(1.2, 1), mat));
      c.material = mat; c.position.y = 2.9; G.add(c);
      break;
    }
    case 'lamp': {
      cyl(0.04, 0.05, 2.2, 0, 1.1, 0, darkMat);
      item.bulbMat = new THREE.MeshStandardMaterial({ color: '#222', emissive: '#ffc58a', emissiveIntensity: 4 });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), item.bulbMat);
      bulb.position.y = 2.28; G.add(bulb);
      item.light = new THREE.PointLight('#ffc58a', 30, 14, 2);
      item.light.position.y = 2.2; G.add(item.light);
      break;
    }
    default: box(1, 1, 1, 0, 0.5, 0);
  }
  return G;
}

// ---------------- beats: a per-person timeline of actions ----------------
// A person with `beats: [{ t, do, ... }]` is driven by this timeline instead of the single path (delay / path / once / sit).
// Everything is a pure function of the scene clock t, so takes replay exactly and scrubbing works.
// Give people a `name` ('red') so beats can refer to them; `who` / `face` also accept an id, [x, z] or 'camera'.
//   start       `seated: true` starts in the chair facing `sitFace` (else standing, facing `rot`)
//   body        { t, do: 'stand', fast?, dur?, step?: m forward out of the chair, face? }
//               { t, do: 'sit', face?, at?: [x, z] chair centre, dur? }
//               { t, do: 'walk', to: [x, z], speed?: m/s (1.3), anim?: 'walk'|'run', face?: turn to this on arrival }
//               { t, do: 'turn', face, dur? }
//   eyes        { t, do: 'lookAt', who }   head + shoulders turn to that person and follow them; who: null releases
//   head        { t, do: 'nod' | 'shake', dur? }
//   arms        { t, do: 'point', who, hand?: 'left'|'right', dur? }      (dur: 0 = hold until the next arm beat)
//               { t, do: 'lean', dur?, h?: hand height, reach?, w?, bend? }  both hands on the table, torso in
//               { t, do: 'slam', hand?: 'left'|'right'|'both', then?: 'lean', h?, reach? }   impact 0.3 s after t
//               { t, do: 'cross' | 'talk' | 'calm', dur?, hand? }          arms crossed / talking hands / palms out
//               { t, do: 'rest' }                                         (seated: hands settle on the thighs)
//               { t, do: 'lap' | 'fold', bend?, reach?, w? }               hands on the thighs / together on the table; `bend` < 0 sits back, > 0 leans in
//               { t, do: 'tap', hand?, dur?, reach?, w? }                  fingers drumming on the table (`w`: how far to that side)
//   things      loose things on a long table: `things: [{ name, kind: 'glass'|'plate'|'bottle', at: [x, z] }]` on the longtable item (world x, z)
//               { t, do: 'pick', what, hand?, bend? }                      reach for it (0.4 s), then carry it in that hand
//               { t, do: 'drink', hand?, dur? }                            the carried glass goes to the mouth and back
//               { t, do: 'place', what, to: [x, z], hand?, bend? }         set it down there (lands 0.45 s after t); it stays there
//               { t, do: 'slide', what, to: [x, z], hand?, dur?, bend? }   hand flat on it, shove it across the table to `to`
//               A pick at t < 0 means they start the take already holding it. Where a thing is, is a pure function of the clock.
//   cue-relative: add `after: 'push'` (the scene's push-in cue) or `after: 'seat'` (a take-seat cue); t then counts from that press.
const D2R = Math.PI / 180;
const clamp01 = (u) => Math.min(1, Math.max(0, u));
const ease = (u) => { u = clamp01(u); return u * u * (3 - 2 * u); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ARM_DO = new Set(['point', 'lean', 'slam', 'cross', 'talk', 'calm', 'rest', 'lap', 'fold', 'tap', 'pick', 'drink', 'place', 'slide']);
const GRAB = 0.4, PUT = 0.45, SLIDE_IN = 0.3;   // s from the beat to the moment the hand closes on / lets go of a thing
// What happens to a named thing over the take, from everybody's beats: [{ t, by, hand, flat } (in that hand) | { t, at: [x, z], slow } (left there)]
export function thingEvents(items, name) {
  const ev = [];
  for (const d of items || []) for (const b of d.beats || []) {
    if (b.what !== name || b.after) continue;
    const who = { by: d.name ?? d.id, hand: b.hand === 'left' ? 'L' : 'R' };
    if (b.do === 'pick') ev.push({ t: b.t + GRAB, ...who });
    else if (b.do === 'place') ev.push({ t: b.t + PUT, at: b.to });
    else if (b.do === 'slide') ev.push({ t: b.t + SLIDE_IN, ...who, flat: true }, { t: b.t + SLIDE_IN + (b.dur ?? 0.4), at: b.to, slow: true });
  }
  return ev.sort((a, b) => a.t - b.t);
}
// where a thing is lying at time t (its last resting place)
export function thingRest(items, name, t) {
  let at = null;
  for (const d of items || []) for (const th of d.things || []) if (th.name === name) at = th.at;
  for (const e of thingEvents(items, name)) if (e.at && e.t <= t + 1e-6) at = e.at;
  return at;
}
const who2d = (items, w) => (Array.isArray(w) ? w : (() => { const it = (items || []).find((i) => i.name === w || i.id === w); return it ? [it.x, it.z] : null; })());

export function compileBeats(d, state) {
  const items = state?.items || [];
  const seatT = items.find((i) => i.takeSeat && i.hideAt != null)?.hideAt;
  const beats = [];
  for (const b of d.beats || []) {
    const base = b.after === 'push' ? state?.lookAt : b.after === 'seat' ? seatT : 0;
    if (base != null) beats.push({ ...b, t: base + (b.t || 0) });
  }
  beats.sort((a, b) => a.t - b.t);
  const tr = { body: [], look: [], arms: [], head: [] };
  tr.start = { x: d.x, z: d.z, yaw: (d.seated ? d.sitFace ?? d.rot ?? 0 : d.rot || 0) * D2R, sit: d.seated ? 1 : 0 };
  const faceYaw = (f, from, fallback) => {
    if (f == null) return fallback;
    if (typeof f === 'number') return from.yaw + wrap(f * D2R - from.yaw);
    const p = who2d(items, f);
    return p ? from.yaw + wrap(Math.atan2(p[0] - from.x, p[1] - from.z) - from.yaw) : fallback;
  };
  for (const b of beats) {
    const t = b.t;
    if (b.do === 'stand' || b.do === 'sit' || b.do === 'walk' || b.do === 'turn') {
      const s = evalBody(tr, t), a = { x: s.x, z: s.z, yaw: s.yaw, sit: s.sit };
      if (b.do === 'stand') {
        const step = b.step || 0;
        tr.body.push({ kind: 'stand', t0: t, t1: t + (b.dur ?? (b.fast ? 0.55 : 1.1)), a, b: { x: a.x + Math.sin(a.yaw) * step, z: a.z + Math.cos(a.yaw) * step, yaw: faceYaw(b.face, a, a.yaw), sit: 0 } });
      } else if (b.do === 'sit') {
        tr.body.push({ kind: 'sit', t0: t, t1: t + (b.dur ?? SIT_TIME), a, b: { x: b.at?.[0] ?? a.x, z: b.at?.[1] ?? a.z, yaw: faceYaw(b.face ?? d.sitFace, a, a.yaw), sit: 1 } });
      } else if (b.do === 'turn') {
        tr.body.push({ kind: 'turn', t0: t, t1: t + (b.dur ?? 0.5), a, b: { ...a, yaw: faceYaw(b.face, a, a.yaw) } });
      } else {
        const to = who2d(items, b.to) || [a.x, a.z], dx = to[0] - a.x, dz = to[1] - a.z, dist = Math.hypot(dx, dz);
        const anim = b.anim || 'walk', speed = b.speed ?? SPEED[anim], travel = dist / speed;
        const head = dist > 0.01 ? a.yaw + wrap(Math.atan2(dx, dz) - a.yaw) : a.yaw;
        const end = { x: to[0], z: to[1], yaw: head, sit: 0 };
        const yawEnd = faceYaw(b.face, end, head);
        tr.body.push({ kind: 'walk', t0: t, t1: t + travel + (b.face != null ? 0.4 : 0), travel, head, anim, rate: speed / SPEED[anim], a: { ...a, sit: 0 }, b: { ...end, yaw: yawEnd } });
      }
    } else if (b.do === 'lookAt') tr.look.push({ t, who: b.who ?? b.at ?? null, blend: b.dur ?? 0.45 });
    else if (b.do === 'nod' || b.do === 'shake') tr.head.push({ t, kind: b.do, dur: b.dur ?? 1.3 });
    else if (ARM_DO.has(b.do)) {
      const k = { src: b, t, pose: b.do, who: b.who ?? b.at, hand: b.hand, h: b.h, reach: b.reach, w: b.w, bend: b.bend };
      const rest = (at, blend = 0.45) => tr.arms.push({ src: b, t: at, pose: 'rest', blend, auto: t });
      if (b.do === 'slam') {
        tr.arms.push({ ...k, pose: 'raise', blend: 0.22 }, { ...k, t: t + 0.22, pose: 'table', blend: 0.08 });
        if (b.then === 'lean') tr.arms.push({ ...k, t: t + 0.75, pose: 'lean', blend: 0.4, hand: undefined });
        else rest(t + (b.dur ?? 0.95));
      } else if (b.do === 'pick') {
        tr.arms.push({ ...k, pose: 'grab', at: thingRest(items, b.what, t), blend: GRAB }, { ...k, t: t + GRAB + 0.15, pose: 'hold', blend: 0.45, bend: undefined });
      } else if (b.do === 'place') {
        tr.arms.push({ ...k, pose: 'grab', at: b.to, blend: PUT }); rest(t + (b.dur ?? 0.85));
      } else if (b.do === 'slide') {
        const dur = b.dur ?? 0.4;
        tr.arms.push({ ...k, pose: 'grab', at: thingRest(items, b.what, t), lift: 0.05, blend: SLIDE_IN }, { ...k, t: t + SLIDE_IN, pose: 'grab', at: b.to, lift: 0.05, blend: dur });
        rest(t + SLIDE_IN + dur + 0.35);
      } else if (b.do === 'drink') {
        tr.arms.push({ ...k, pose: 'mouth', blend: 0.45 }, { src: b, t: t + (b.dur ?? 1.3), pose: 'hold', hand: b.hand, blend: 0.45, auto: t });
      } else {
        tr.arms.push({ ...k, blend: b.blend ?? (b.do === 'lean' || b.do === 'cross' || b.do === 'lap' || b.do === 'fold' ? 0.55 : 0.35) });
        const dur = b.dur ?? (b.do === 'point' ? 2.5 : 0);
        if (dur > 0) rest(t + dur);
      }
    }
  }
  // an automatic "arms down" is dropped when another arm beat started before it was due
  tr.arms = tr.arms.filter((k) => !(k.auto != null && tr.arms.some((o) => o.src !== k.src && o.auto == null && o.t > k.auto && o.t <= k.t)));
  tr.arms.sort((a, b) => a.t - b.t);
  return tr;
}

// Where the body is at time t: { x, z (world), yaw (rad), sit 0..1, walk 0..1 (walk-clip weight), anim, rate }
export function evalBody(tr, t) {
  let seg = null;
  for (const s of tr.body) { if (s.t0 <= t) seg = s; else break; }
  if (!seg) return { ...tr.start, walk: 0 };
  const { a, b } = seg, u = seg.t1 > seg.t0 ? clamp01((t - seg.t0) / (seg.t1 - seg.t0)) : 1;
  const mix = (k, sit) => ({ x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + (b.yaw - a.yaw) * k, sit, walk: 0 });
  if (seg.kind === 'walk') {
    const tw = t - seg.t0, k = seg.travel > 0 ? clamp01(tw / seg.travel) : 1;
    let yaw = a.yaw + (seg.head - a.yaw) * ease(tw / THREE.MathUtils.clamp(Math.abs(seg.head - a.yaw) / 5.5, 0.25, 0.6));   // turn into the walk
    if (tw >= seg.travel) yaw = seg.head + (b.yaw - seg.head) * ease((tw - seg.travel) / 0.4);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k, yaw, sit: 0, walk: Math.min(ease(tw / 0.2), ease((seg.travel - tw) / 0.2)), anim: seg.anim, rate: seg.rate };
  }
  // The hips travel with the sit / rise itself (feet stay planted), so nobody is ever upright on the chair's own spot.
  const part = (kp, ky, sit) => ({ x: a.x + (b.x - a.x) * kp, z: a.z + (b.z - a.z) * kp, yaw: a.yaw + (b.yaw - a.yaw) * ky, sit, walk: 0 });
  if (seg.kind === 'sit') { const ks = ease(Math.max(0, u * 2 - 1)); return part(ks, ease(Math.min(1, u * 2)), a.sit + (1 - a.sit) * ks); }   // turn, then sit back and down
  if (seg.kind === 'stand') { const kr = ease(u * 1.5); return part(kr, ease((u - 0.3) / 0.7), a.sit * (1 - kr)); }                           // rise forward out of the seat, then turn
  return mix(ease(u), a.sit);
}

const prevCur = (keys, t) => { let i = -1; for (let j = 0; j < keys.length; j++) { if (keys[j].t <= t) i = j; else break; } return i < 0 ? [null, null, 0] : [keys[i - 1] || null, keys[i], ease((t - keys[i].t) / (keys[i].blend || 0.4))]; };
const BEND = { lean: [0.7, 0.3], table: [0.42, 0.2], raise: [-0.06, -0.04], calm: [0.08, 0.05] };   // torso lean [standing, seated], rad
const _v = () => new THREE.Vector3(), _q = () => new THREE.Quaternion();
const V = { a: _v(), b: _v(), c: _v(), d: _v(), e: _v(), n: _v(), p: _v(), s: _v(), t: _v() }, Q = { a: _q(), b: _q(), c: _q(), d: _q() };

class Item {
  constructor(stage, d) {
    this.stage = stage;
    this.type = d.type;
    this.group = new THREE.Group();   // placed at base position + facing
    this.mover = new THREE.Group();   // offset along path for walkers
    this.body = new THREE.Group();    // scaled
    this.group.add(this.mover); this.mover.add(this.body);
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 });
    this.d = d;
    if (d.type === 'person') this.buildPerson();
    else this.body.add(makeProp(d.type, this.mat, this));
    stage.scene.add(this.group);
    this.apply(d);
  }

  buildPerson() {
    const fb = fallbackMannequin(this.mat);
    this.body.add(fb); this.figure = fb;
    this.pillMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    this.pill = new THREE.Group(); this.body.add(this.pill);
    this.pillStand = makePill(this.pillMat); this.pill.add(this.pillStand);
    this.pillSeat = makePill(this.pillMat, 0.85); this.pillSeat.position.y = SEAT_H; this.pillSeat.visible = false; this.pill.add(this.pillSeat);
    this.setLook(this.stage.pill);
    loadModel().then((g) => {
      if (!g || this.disposed) return;
      const m = SkeletonUtils.clone(g.scene);
      m.scale.setScalar(g.scene.userData.fit);
      this.jointMat = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.25 });
      m.traverse((o) => {
        if (o.isMesh) {
          o.material = /joint/i.test(o.name) ? this.jointMat : this.mat;
          o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        }
      });
      this.body.remove(fb);
      this.body.add(m); this.figure = m;
      this.setLook(this.stage.pill);
      this.mixer = new THREE.AnimationMixer(m);
      this.clips = g.animations;
      this.additive = g.userData.additive;
      const bone = (n) => m.getObjectByName('mixamorig' + n);
      this.bones = { lUp: bone('LeftUpLeg'), rUp: bone('RightUpLeg'), lLeg: bone('LeftLeg'), rLeg: bone('RightLeg'), spine: bone('Spine'), spine1: bone('Spine1'), spine2: bone('Spine2'), neck: bone('Neck'), head: bone('Head'),
        lArm: bone('LeftArm'), lFore: bone('LeftForeArm'), lHand: bone('LeftHand'), lTip: bone('LeftHandMiddle1'), rArm: bone('RightArm'), rFore: bone('RightForeArm'), rHand: bone('RightHand'), rTip: bone('RightHandMiddle1') };
      this.curAnim = null;
      this.apply(this.d);
    });
  }

  setLook(pill) {
    if (!this.pill) return;
    this.pill.visible = !!pill;
    if (this.figure) this.figure.visible = !pill;
  }

  setPillColor(color) {
    if (this.pillColor === color) return;
    this.pillColor = color;
    this.pillMat.map?.dispose();
    this.pillMat.map = stripes(color); this.pillMat.needsUpdate = true;
  }

  setAnim(name) {
    if (!this.mixer || this.curAnim === name) return;
    this.mixer.stopAllAction();
    const gesture = GESTURES.has(name);
    const clip = THREE.AnimationClip.findByName(this.clips, gesture ? 'idle' : name) || THREE.AnimationClip.findByName(this.clips, 'idle');
    if (clip) this.mixer.clipAction(clip).setEffectiveTimeScale(1).setEffectiveWeight(1).play();
    if (gesture && this.additive[name]) this.mixer.clipAction(this.additive[name], undefined, THREE.AdditiveAnimationBlendMode).play();
    this.curAnim = name;
  }

  apply(d) {
    this.d = d;
    this.group.position.set(d.x, 0, d.z);
    this.group.rotation.y = THREE.MathUtils.degToRad(d.rot || 0);
    this.body.scale.setScalar(d.scale || 1);
    const color = d.color || DEFAULT_COLOR[d.type] || DEFAULT_COLOR.other;
    if (this.light) { this.light.color.set(color); this.bulbMat.emissive.set(color); this.light.intensity = 30 * (d.scale || 1); }
    else this.mat.color.set(color);
    if (this.jointMat) this.jointMat.color.set(color).multiplyScalar(0.45);
    if (d.type === 'person') { if (!d.beats?.length) this.setAnim(d.anim || 'idle'); this.setPillColor(pillColor(color)); }
  }

  update(t) {
    const d = this.d;
    if (d.type !== 'person') return;
    if (d.beats?.length) return this.updateBeats(t);   // timeline of actions: supersedes the single path below
    const spd = SPEED[d.anim] || 0;
    const L = d.path || 0;
    const tt = d.hold ? -1 : t - (d.delay || 0);   // cue: stand still until `delay` s into the take (or until Go if on hold)
    // starts seated: stays in the chair until the cue, stands up (SIT_TIME s), then walks
    let kTurn = 0, kSit = 0, wt = tt;
    if (d.seated) {
      const u = tt < 0 ? 0 : THREE.MathUtils.clamp(tt / SIT_TIME, 0, 1);
      kSit = 1 - THREE.MathUtils.smoothstep(Math.min(1, u * 2), 0, 1);
      kTurn = 1 - THREE.MathUtils.smoothstep(Math.max(0, u * 2 - 1), 0, 1);
      wt = tt - SIT_TIME;
    }
    let z = 0, back = false, moving = spd > 0;
    if (spd > 0 && L > 0.01) {
      if (wt < 0) moving = false;
      else if (d.once) { z = Math.min(wt * spd, L); if (wt * spd >= L) moving = false; }   // walk to the mark, then stop
      else if (d.loop) z = (wt * spd) % L;
      else { const s = (wt * spd) % (2 * L); if (s < L) z = s; else { z = 2 * L - s; back = true; } }
    }
    if (d.seated && (kSit > 0 || kTurn > 0)) moving = false;
    // sit at the mark: turn to `sitFace` (world degrees), then sit down. Driven by the clock, so takes replay exactly.
    if (d.sit && !(d.hold && spd > 0 && L > 0.01)) {
      const walks = spd > 0 && L > 0.01;
      const at = walks ? (d.delay || 0) + (d.seated ? SIT_TIME : 0) + (d.once ? L / spd : Infinity) : (d.delay || 0);
      // someone placed in a chair with no cue is simply seated from the first frame
      const k = !walks && !(d.delay > 0) ? 1 : THREE.MathUtils.clamp((t - at) / SIT_TIME, 0, 1);
      if (k > 0) {
        kTurn = THREE.MathUtils.smoothstep(Math.min(1, k * 2), 0, 1);
        kSit = THREE.MathUtils.smoothstep(Math.max(0, k * 2 - 1), 0, 1);
        moving = false;
      }
    }
    let yaw = back ? Math.PI : 0;
    if (kTurn > 0) {
      const target = THREE.MathUtils.degToRad(d.sitFace ?? d.rot ?? 0) - this.group.rotation.y;
      yaw = Math.atan2(Math.sin(target), Math.cos(target)) * kTurn;
    }
    this.mover.position.set(-Math.sin(yaw) * 0.12 * kSit, 0, z - Math.cos(yaw) * 0.12 * kSit);   // sit back onto the seat
    this.mover.rotation.y = yaw;
    { const r0 = this.group.rotation.y, mp = this.mover.position; this.wpos = { x: d.x + mp.x * Math.cos(r0) + mp.z * Math.sin(r0), z: d.z - mp.x * Math.sin(r0) + mp.z * Math.cos(r0), sit: kSit }; }
    this.setAnim(kSit > 0 ? (GESTURES.has(d.anim) ? d.anim : 'idle') : spd > 0 ? (moving ? d.anim : 'idle') : d.anim);
    this.runClip(Math.max(0, t + (d.phase || 0)));
    this.poseSit(kSit);
    this.lookAtCamera(t, kSit);
    // vanish cue: shrink away over 0.35 s from `hideAt` (replays on every take once set)
    const hk = d.hideAt != null ? THREE.MathUtils.clamp((t - d.hideAt) / 0.35, 0, 1) : 0;
    this.group.scale.setScalar(1 - hk); this.group.visible = hk < 1;
    // pills bob a little in step while they walk or run
    if (this.pill) this.pill.position.y = moving && L > 0.01 ? Math.abs(Math.sin((t + (d.phase || 0)) * (d.anim === 'run' ? 9 : 5.5))) * (d.anim === 'run' ? 0.06 : 0.03) : 0;
  }

  // Run the clips at `time`, then pose on top. The mixer only writes a bone when its value changed since the last frame
  // (never while paused), so the bones we pose are first put back to the clip's own values: poses can't pile up.
  runClip(time) {
    if (!this.mixer) return;
    const bones = this.poseBones ??= Object.values(this.bones || {}).filter(Boolean), base = this.baseQ ??= [];
    if (base.length) for (let i = 0; i < bones.length; i++) bones[i].quaternion.copy(base[i]);
    this.mixer.setTime(time);
    for (let i = 0; i < bones.length; i++) (base[i] ??= new THREE.Quaternion()).copy(bones[i].quaternion);
  }

  // ---- beats: the person follows a timeline of actions (see compileBeats) ----
  // idle + walk + run all play at once and are cross-faded by weight, so starts and stops don't pop
  setBlend(w, anim = 'walk', rate = 1) {
    if (!this.mixer) return;
    if (this.curAnim !== 'beats') {
      this.mixer.stopAllAction(); this.acts = {};
      for (const n of ['idle', 'walk', 'run']) { const c = THREE.AnimationClip.findByName(this.clips, n); if (c) { this.acts[n] = this.mixer.clipAction(c); this.acts[n].play(); } }
      this.curAnim = 'beats';
    }
    for (const n in this.acts) {
      this.acts[n].setEffectiveWeight(n === 'idle' ? 1 - w : n === anim ? w : 0);
      this.acts[n].setEffectiveTimeScale(n === anim ? rate : 1);
    }
  }

  updateBeats(t) {
    const d = this.d, st = this.stage.state || {}, sc = d.scale || 1;
    const seatT = (st.items || []).find((i) => i.takeSeat && i.hideAt != null)?.hideAt;
    const key = `${d.x},${d.z},${d.rot},${d.sitFace},${d.seated},${st.lookAt},${seatT},${st.items?.length}`;
    if (this.trackBeats !== d.beats || this.trackKey !== key) { this.track = compileBeats(d, st); this.trackBeats = d.beats; this.trackKey = key; }
    const tr = this.track, B = evalBody(tr, t);
    // the group stays on the start mark; the mover carries the person (world -> group frame)
    const r0 = this.group.rotation.y, c = Math.cos(r0), s = Math.sin(r0);
    const fx = Math.sin(B.yaw), fz = Math.cos(B.yaw);
    const px = B.x - fx * 0.12 * B.sit, pz = B.z - fz * 0.12 * B.sit;   // sit back onto the seat
    this.mover.position.set((px - d.x) * c - (pz - d.z) * s, 0, (px - d.x) * s + (pz - d.z) * c);
    this.mover.rotation.y = B.yaw - r0;
    this.wpos = { x: px, z: pz, sit: B.sit };
    const hk = d.hideAt != null ? THREE.MathUtils.clamp((t - d.hideAt) / 0.35, 0, 1) : 0;
    this.group.scale.setScalar(1 - hk); this.group.visible = hk < 1;
    this.setBlend(B.walk, B.anim, B.rate);
    this.runClip(Math.max(0, t + (d.phase || 0)));
    this.poseSit(B.sit);
    if (this.pill) this.pill.position.y = B.walk > 0 ? Math.abs(Math.sin((t + (d.phase || 0)) * 5.5)) * 0.03 * B.walk : 0;

    // eyes: toward a person (followed live), blended from the previous target; the push-in cue pulls them to the lens
    const eyeY = (1.62 - 0.4 * B.sit) * sc;
    const dirTo = (w) => {
      const p = w == null ? null : this.stage.whereIs(w);
      if (!p) return [0, 0];
      const dx = p.x - px, dz = p.z - pz;
      return [wrap(Math.atan2(dx, dz) - B.yaw), THREE.MathUtils.clamp(Math.atan2(p.y - eyeY, Math.hypot(dx, dz)), -0.6, 0.6)];
    };
    const [lp, lc, lk] = prevCur(tr.look, t);
    const a0 = dirTo(lp?.who), a1 = dirTo(lc?.who);
    let yaw = a0[0] + (a1[0] - a0[0]) * lk, pitch = a0[1] + (a1[1] - a0[1]) * lk;
    if (d.looker && st.lookAt != null) {
      const k = THREE.MathUtils.smoothstep((t - st.lookAt - (d.lookDelay || 0)) / 0.7, 0, 1);
      if (k > 0) { const cm = dirTo('camera'); yaw += (cm[0] - yaw) * k; pitch += (cm[1] - pitch) * k; }
    }
    let nod = 0, shake = 0;
    for (const h of tr.head) {
      const u = (t - h.t) / h.dur;
      if (u <= 0 || u >= 1) continue;
      const env = ease(u / 0.2) * ease((1 - u) / 0.25), ph = (t - h.t) * Math.PI * 2;
      if (h.kind === 'nod') nod += 0.2 * Math.sin(ph * 2.1) * env; else shake += 0.34 * Math.sin(ph * 2.2) * env;
    }
    // arms: the pose before and the pose now, cross-faded; leaning poses also bend the torso
    const [ap, ac, ak] = prevCur(tr.arms, t);
    const bendOf = (k) => { const v = k && (k.bend != null ? [k.bend, k.bend * 0.45] : BEND[k.pose]); return v ? v[0] + (v[1] - v[0]) * B.sit : 0; };
    const ph = d.phase || 0;
    // nobody is a statue: a slow shift of weight, a little more when seated
    const sway = (Math.sin(t * 0.47 + ph * 2.1) * 0.022 + Math.sin(t * 0.19 + ph) * 0.02) * (0.6 + 0.6 * B.sit), roll = Math.sin(t * 0.31 + ph * 3.3) * 0.016 * (0.6 + 0.6 * B.sit);
    const bend = bendOf(ap) + (bendOf(ac) - bendOf(ap)) * ak + sway;
    if (this.pill) this.pill.rotation.set(bend * 0.5 + nod, yaw + shake, 0);   // pills: lean and turn whole, the face dot finds the speaker
    const b = this.bones;
    if (!b?.head || !this.figure) return;
    b.spine?.rotateX(bend * 0.6); b.spine1?.rotateX(bend * 0.25); b.spine2?.rotateX(bend * 0.15); b.spine?.rotateZ(roll);
    const yc = THREE.MathUtils.clamp(yaw, -1.5, 1.5);
    b.spine2?.rotateY(yc * 0.22); b.neck?.rotateY(yc * 0.33); b.head.rotateY(yc * 0.45 + shake);
    b.neck?.rotateX(-pitch * 0.4 - bend * 0.3); b.head.rotateX(-pitch * 0.6 - bend * 0.35 + nod);
    if (hk >= 1 || !b.lArm || !b.rArm || (!(ap || ac) && B.sit < 0.02)) return;
    this.group.updateMatrixWorld(true);
    const SL = b.lArm.getWorldPosition(new THREE.Vector3()), SR = b.rArm.getWorldPosition(new THREE.Vector3());
    const M = SL.clone().add(SR).multiplyScalar(0.5);
    const armLen = SL.distanceTo(b.lFore.getWorldPosition(V.a)) + V.a.distanceTo(b.lHand.getWorldPosition(V.b));
    const left = new THREE.Vector3(fz, 0, -fx), fwd = new THREE.Vector3(fx, 0, fz);
    const rel = (S, lx, y, z) => new THREE.Vector3(S.x + (left.x * lx + fwd.x * z) * sc, S.y + y * sc, S.z + (left.z * lx + fwd.z * z) * sc);
    const top = (k, lx, z) => new THREE.Vector3(px + (left.x * lx + fwd.x * z) * sc, k.h ?? 0.84, pz + (left.z * lx + fwd.z * z) * sc);
    const lap = (side) => { const sg = side === 'L' ? 1 : -1; return new THREE.Vector3(px + (left.x * sg * 0.1 + fwd.x * 0.3) * sc, 0.63 * sc, pz + (left.z * sg * 0.1 + fwd.z * 0.3) * sc); };
    const target = (k, side) => {
      if (!k || k.pose === 'rest') return null;
      const sg = side === 'L' ? 1 : -1, S = side === 'L' ? SL : SR;
      const uses = (def) => { const h = k.hand === 'left' ? 'L' : k.hand === 'right' ? 'R' : k.hand === 'both' ? 'B' : def; return h === 'B' || h === side; };
      switch (k.pose) {
        case 'point': {
          const p = this.stage.whereIs(k.who);
          if (!p) return null;
          if (!uses((p.x - px) * left.x + (p.z - pz) * left.z >= 0 ? 'L' : 'R')) return null;
          return new THREE.Vector3(p.x - S.x, p.y - 0.25 - S.y, p.z - S.z).normalize().multiplyScalar(armLen * 0.985).add(S);
        }
        case 'lean': return top(k, sg * (k.w ?? 0.2), k.reach ?? 0.45);
        case 'fold': return top(k, sg * (k.w ?? 0.045), k.reach ?? 0.45);
        case 'tap': { if (!uses('R')) return null; const p = top(k, sg * (k.w ?? 0.16), k.reach ?? 0.42); p.y += 0.03 * Math.max(0, Math.sin(t * 11 + ph)); return p; }
        case 'grab': {   // wrist just short of the thing, so the fingers close on it
          if (!k.at || !uses('R')) return null;
          const dx = k.at[0] - S.x, dz = k.at[1] - S.z, dl = Math.hypot(dx, dz) || 1;
          return new THREE.Vector3(k.at[0] - (dx / dl) * 0.08, TABLE_TOP + (k.lift ?? 0.1), k.at[1] - (dz / dl) * 0.08);
        }
        case 'hold': return uses('R') ? rel(S, -sg * 0.08, -0.3, 0.24) : null;
        case 'mouth': return uses('R') ? rel(M, sg * 0.07, 0.07, 0.17) : null;
        case 'table': return uses('R') ? top(k, sg * (k.w ?? 0.16), k.reach ?? 0.42) : null;
        case 'raise': return uses('R') ? rel(S, sg * 0.03, 0.12, 0.24) : null;
        case 'cross': return side === 'L' ? rel(M, -0.06, -0.27, 0.15) : rel(M, 0.08, -0.31, 0.2);
        case 'talk': return uses('B') ? rel(S, -sg * 0.05, -0.24 + 0.05 * Math.sin(t * 7 + sg), 0.3 + 0.04 * Math.sin(t * 4.3 + sg * 2)) : null;
        case 'calm': return uses('B') ? rel(S, -sg * 0.02, -0.15 + 0.05 * Math.sin(t * 5), 0.4) : null;
      }
      return null;
    };
    const FLAT = new Set(['lean', 'table', 'tap', 'fold']);
    const flatOf = (k) => (!k || k.pose === 'rest' || k.pose === 'lap' ? B.sit : FLAT.has(k.pose) || (k.pose === 'grab' && k.lift != null) ? 1 : 0);
    const flat = flatOf(ap) + (flatOf(ac) - flatOf(ap)) * ak;
    // a hand with nothing to do settles on the thigh while seated (weight = how seated they are)
    const aim = (k, side) => { const p = k?.pose === 'lap' ? null : target(k, side); return p ? { p, w: 1 } : B.sit > 0.02 ? { p: lap(side), w: B.sit } : null; };
    for (const side of ['L', 'R']) {
      const a0 = aim(ap, side), a1 = aim(ac, side);
      if (!a0 && !a1) continue;
      const el = (ac || ap)?.pose === 'cross' ? [1.1, 0.35] : [0.55, -0.6];   // elbow out / forward: crossed arms keep the elbows by the ribs
      const w0 = a0 ? a0.w : 0, w1 = a1 ? a1.w : 0;
      this.solveArm(side, a0 && a1 ? a0.p.lerp(a1.p, ak) : (a1 || a0).p, w0 + (w1 - w0) * ak, flat, left, fwd, el);
    }
  }

  // Two-bone IK in world space: shoulder -> elbow -> wrist reaches for `T`; blended with the clip's arm by weight w.
  solveArm(side, T, w, flat, left, fwd, [out, front] = [0.55, -0.6]) {
    const b = this.bones, up = side === 'L' ? b.lArm : b.rArm, fore = side === 'L' ? b.lFore : b.rFore, hand = side === 'L' ? b.lHand : b.rHand, tip = side === 'L' ? b.lTip : b.rTip;
    const sg = side === 'L' ? 1 : -1;
    const qU = up.quaternion.clone(), qF = fore.quaternion.clone(), qH = hand.quaternion.clone();
    const aim = (bone, from, to) => {   // turn `bone` (world space) so the direction `from` becomes `to`
      Q.a.setFromUnitVectors(from.normalize(), to.normalize());
      bone.getWorldQuaternion(Q.b); bone.parent.getWorldQuaternion(Q.c);
      bone.quaternion.copy(Q.c.invert().multiply(Q.a.multiply(Q.b)));
    };
    const S = up.getWorldPosition(V.s), E0 = fore.getWorldPosition(V.e), H0 = hand.getWorldPosition(V.d);
    const la = S.distanceTo(E0), lb = E0.distanceTo(H0);
    const n = V.n.copy(T).sub(S), dist = THREE.MathUtils.clamp(n.length(), Math.abs(la - lb) + 0.01, (la + lb) * 0.999);
    n.normalize();
    const cosA = THREE.MathUtils.clamp((la * la + dist * dist - lb * lb) / (2 * la * dist), -1, 1);
    // elbow: down, out to the side and a little back
    const pole = V.p.set(left.x * sg * out + fwd.x * front, -1, left.z * sg * out + fwd.z * front);
    pole.addScaledVector(n, -pole.dot(n));
    if (pole.lengthSq() < 1e-6) pole.set(0, -1, 0); pole.normalize();
    const E = V.t.copy(S).addScaledVector(n, la * cosA).addScaledVector(pole, la * Math.sqrt(1 - cosA * cosA));
    aim(up, V.a.copy(E0).sub(S), V.b.copy(E).sub(S));
    up.updateWorldMatrix(false, true);
    const E1 = fore.getWorldPosition(V.e), H1 = hand.getWorldPosition(V.d);
    aim(fore, V.a.copy(H1).sub(E1), V.b.copy(S).addScaledVector(n, dist).sub(E1));
    if (flat > 0 && tip) {   // hands on the table lie flat, fingers forward
      fore.updateWorldMatrix(false, true);
      const H = hand.getWorldPosition(V.d), F = tip.getWorldPosition(V.e);
      aim(hand, V.a.copy(F).sub(H), V.b.set(fwd.x - left.x * sg * 0.35, 0, fwd.z - left.z * sg * 0.35));
      hand.quaternion.slerpQuaternions(qH, Q.d.copy(hand.quaternion), flat * w);
    }
    if (w < 1) { up.quaternion.slerpQuaternions(qU, Q.d.copy(up.quaternion), w); fore.quaternion.slerpQuaternions(qF, Q.d.copy(fore.quaternion), w); }
  }

  // "Look at the camera" cue: from state.lookAt (+ a per-person stagger) the head, neck and a little of the
  // spine turn toward the camera that is rendering this view (desktop and phone show the same pose).
  lookAtCamera(t, kSit) {
    const d = this.d, at = this.stage.state?.lookAt;
    let k = 0;
    if (d.looker && at != null) k = THREE.MathUtils.smoothstep((t - at - (d.lookDelay || 0)) / 0.7, 0, 1);
    if (this.pill) this.pill.rotation.set(0, 0, 0);
    if (k <= 0) return;
    const cam = this.stage.camera.position, gp = this.group.position;
    const eye = (kSit > 0.5 ? 1.25 : 1.62) * (d.scale || 1);
    const dx = cam.x - gp.x, dz = cam.z - gp.z, dy = cam.y - eye;
    const bodyYaw = this.group.rotation.y + this.mover.rotation.y;
    let a = Math.atan2(dx, dz) - bodyYaw; a = Math.atan2(Math.sin(a), Math.cos(a));
    const pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.6, 0.6);
    if (this.pill) this.pill.rotation.y = a * k;                      // pills turn whole: the face dot finds the lens
    const b = this.bones;
    if (!b?.head) return;
    const ac = THREE.MathUtils.clamp(a, -1.4, 1.4) * k;
    b.spine2?.rotateY(ac * 0.25); b.neck?.rotateY(ac * 0.35); b.head.rotateY(ac * 0.4);
    b.neck?.rotateX(-pitch * k * 0.4); b.head.rotateX(-pitch * k * 0.6);
  }

  // Seated pose: thighs forward, shins down, hips lowered onto a chair seat. Applied on top of the clip.
  poseSit(k) {
    if (this.pillStand) { this.pillStand.visible = k < 0.5; this.pillSeat.visible = k >= 0.5; }
    this.figureDrop ??= 0;
    if (!this.bones?.lUp || !this.figure) return;
    this.figure.position.y = -0.43 * k;
    if (k <= 0) return;
    const b = this.bones;
    for (const up of [b.lUp, b.rUp]) up.rotateX(-1.5 * k);
    for (const leg of [b.lLeg, b.rLeg]) leg.rotateX(1.55 * k);
    b.spine?.rotateX(0.08 * k);
  }

  dispose() {
    this.disposed = true;
    this.stage.scene.remove(this.group);
    if (this.type !== 'person') this.group.traverse((o) => { if (o.isMesh && o.material !== darkMat) o.geometry.dispose(); });
  }
}

// ---------------- room scan (RoomPlan) ----------------
// Native scan format sent by the iOS app (and accepted from a file): see README "Scan format".
// Also tolerates Apple's own CapturedRoom JSON (dimensions [x,y,z], transform = 16 floats column-major).
const flat16 = (t) => (Array.isArray(t?.[0]) ? t.flat() : t);
const dims = (d) => (Array.isArray(d) ? d : d ? [d.w ?? d.x ?? d.width, d.h ?? d.y ?? d.height, d.d ?? d.z ?? d.depth ?? d.length ?? 0] : [1, 1, 0]);
const catName = (c) => (typeof c === 'string' ? c : c && typeof c === 'object' ? Object.keys(c)[0] : '');

// Turns a raw scan into a compact, normalized record: floor at y = 0, room centred on the origin, yaw-only boxes.
export function normalizeScan(raw, name = 'Room scan') {
  const m4 = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler();
  const read = (o, kind) => {
    const [w, h, d] = dims(o.dimensions ?? o.size).map((v) => +v || 0);
    m4.fromArray(flat16(o.transform)); m4.decompose(P, Q, S); E.setFromQuaternion(Q, 'YXZ');
    return { kind, cat: catName(o.category) || kind, w, h, d, x: P.x, y: P.y, z: P.z, yaw: E.y };
  };
  const walls = (raw.walls || []).map((o) => read(o, 'wall'));
  const opens = [...(raw.doors || []).map((o) => read(o, 'door')), ...(raw.windows || []).map((o) => read(o, 'window')), ...(raw.openings || []).map((o) => read(o, 'opening'))];
  const objects = (raw.objects || []).map((o) => read(o, 'object'));
  if (!walls.length && !objects.length) throw new Error('No walls or objects in this scan.');
  let floorY = Infinity;
  for (const o of [...walls, ...objects]) floorY = Math.min(floorY, o.y - o.h / 2);
  if (!isFinite(floorY)) floorY = 0;
  let outline = null;
  const fl = (raw.floors || [])[0];
  if (fl?.polygonCorners?.length > 2) {
    m4.fromArray(flat16(fl.transform));
    outline = fl.polygonCorners.map((c) => { const v = new THREE.Vector3(c[0], c[1], c[2] ?? 0).applyMatrix4(m4); return [v.x, v.z]; });
  }
  const pts = [];
  for (const o of walls) { const c = Math.cos(o.yaw) * o.w / 2, s = -Math.sin(o.yaw) * o.w / 2; pts.push([o.x - c, o.z - s], [o.x + c, o.z + s]); }
  for (const o of objects) pts.push([o.x, o.z]);
  const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  if (!outline) outline = [[Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)], [Math.min(...xs), Math.max(...zs)]];
  const r3 = (v) => +v.toFixed(3);
  const fix = (o) => ({ ...o, x: r3(o.x - cx), y: r3(o.y - floorY), z: r3(o.z - cz), w: r3(o.w), h: r3(o.h), d: r3(o.d), yaw: r3(o.yaw) });
  return {
    id: newId(), name: raw.name || name, x: 0, z: 0, rot: 0, ceiling: false,
    align: [r3(cx), r3(floorY), r3(cz)],   // the raw scan / ARKit world point that maps to the room's local origin
    walls: walls.map(fix), opens: opens.map(fix), objects: objects.map(fix),
    floor: outline.map(([x, z]) => [r3(x - cx), r3(z - cz)]),
  };
}

// Room-local point -> set coordinates (room placed at scan.x/z, turned by scan.rot degrees).
export function scanToSet(scan, x, z) {
  const r = THREE.MathUtils.degToRad(scan.rot || 0), c = Math.cos(r), s = Math.sin(r);
  return [scan.x + x * c + z * s, scan.z - x * s + z * c];
}

// Openings that sit in a wall, in the wall's local x (along) and y (up from floor).
function wallHoles(w, opens) {
  const ax = Math.cos(w.yaw), az = -Math.sin(w.yaw), nx = Math.sin(w.yaw), nz = Math.cos(w.yaw), holes = [];
  for (const o of opens) {
    const dx = o.x - w.x, dz = o.z - w.z;
    if (Math.abs(dx * nx + dz * nz) > 0.35) continue;
    const u = dx * ax + dz * az;
    if (Math.abs(u) > w.w / 2 + 0.05) continue;
    const y0 = o.kind === 'door' || o.kind === 'opening' ? 0 : Math.max(0, o.y - o.h / 2), y1 = Math.min(w.h, o.y + o.h / 2);
    holes.push({ u0: Math.max(-w.w / 2, u - o.w / 2), u1: Math.min(w.w / 2, u + o.w / 2), y0, y1, kind: o.kind });
  }
  return holes.sort((a, b) => a.u0 - b.u0);
}

const SCAN_T = 0.12; // wall thickness drawn for scans
const OBJ_SHADE = { table: '#b7aa98', sofa: '#9aa6b0', bed: '#a9b3a2', chair: '#a7a1b5', storage: '#b0a796', refrigerator: '#c4c9cc', stove: '#9da3a8', sink: '#c4c9cc', toilet: '#d2d5d7', bathtub: '#d2d5d7', television: '#55595d', fireplace: '#8f857c', washerDryer: '#c4c9cc', oven: '#9da3a8', dishwasher: '#c4c9cc', stairs: '#a8a39b' };

function buildScan(scan) {
  const G = new THREE.Group(), geos = [];
  const wallMat = new THREE.MeshStandardMaterial({ color: '#cfd3d6', roughness: 0.92 });
  const glassMat = new THREE.MeshStandardMaterial({ color: '#9fc3d6', roughness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  const frameMat = new THREE.MeshStandardMaterial({ color: '#6f767c', roughness: 0.6 });
  const mats = [wallMat, glassMat, frameMat];
  const box = (parent, w, h, d, x, y, z, mat) => {
    const g = new THREE.BoxGeometry(Math.max(w, 0.01), Math.max(h, 0.01), Math.max(d, 0.01)); geos.push(g);
    const m = new THREE.Mesh(g, mat); m.position.set(x, y, z);
    if (mat !== glassMat) shadowed(m);
    parent.add(m); return m;
  };
  if (scan.floor?.length > 2) {
    const shape = new THREE.Shape(scan.floor.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape); geos.push(g);
    const fm = new THREE.MeshStandardMaterial({ color: '#d9d4cc', roughness: 0.95 }); mats.push(fm);
    const f = new THREE.Mesh(g, fm); f.rotation.x = -Math.PI / 2; f.position.y = 0.004; f.receiveShadow = true; G.add(f);
    if (scan.ceiling) {
      const cm = new THREE.MeshStandardMaterial({ color: '#cfd3d6', roughness: 0.92, side: THREE.DoubleSide }); mats.push(cm);
      const c = new THREE.Mesh(g, cm); c.rotation.x = -Math.PI / 2; c.position.y = Math.max(2.2, ...scan.walls.map((w) => w.h)); c.castShadow = true; G.add(c);
    }
  }
  for (const w of scan.walls) {
    const wg = new THREE.Group(); wg.position.set(w.x, 0, w.z); wg.rotation.y = w.yaw; G.add(wg);
    const holes = wallHoles(w, scan.opens);
    let u = -w.w / 2;
    const solid = (a, b, y0, y1) => { if (b - a > 0.005 && y1 - y0 > 0.005) box(wg, b - a, y1 - y0, SCAN_T, (a + b) / 2, (y0 + y1) / 2, 0, wallMat); };
    for (const hl of holes) {
      solid(u, hl.u0, 0, w.h);
      const a = Math.max(u, hl.u0);
      solid(a, hl.u1, 0, hl.y0);
      solid(a, hl.u1, hl.y1, w.h);
      if (hl.kind === 'window') box(wg, hl.u1 - a, hl.y1 - hl.y0, 0.02, (a + hl.u1) / 2, (hl.y0 + hl.y1) / 2, 0, glassMat);
      if (hl.kind === 'door') for (const e of [a, hl.u1]) box(wg, 0.04, hl.y1, SCAN_T + 0.02, e, hl.y1 / 2, 0, frameMat);
      u = Math.max(u, hl.u1);
    }
    solid(u, w.w / 2, 0, w.h);
  }
  for (const o of scan.objects) {
    const m = new THREE.MeshStandardMaterial({ color: OBJ_SHADE[o.cat] || '#b4b9bd', roughness: 0.8 }); mats.push(m);
    const b = box(G, o.w, o.h, o.d, o.x, Math.max(o.h / 2, o.y), o.z, m); b.rotation.y = o.yaw;
  }
  G.userData.dispose = () => { geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); };
  return G;
}

export class Stage {
  constructor(canvas, { pixelRatio = 1, shadowRes = 2048 } = {}) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    r.setPixelRatio(pixelRatio);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(40, 16 / 9, 0.05, 800);
    this.camera.filmGauge = 36; // full-frame: focal lengths behave like a real camera
    this.camera.position.set(0, 1.6, 7);

    this.groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000), this.groundMat);
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
    this.scene.add(ground);

    this.hemi = new THREE.HemisphereLight();
    this.scene.add(this.hemi);
    const sun = this.sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    sun.shadow.mapSize.set(shadowRes, shadowRes);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 0.5, far: 120 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
    this.scene.add(sun, sun.target);

    this.items = new Map();
    this.state = null;
    this.pill = false;
    this.scanGroup = null; this.scanKey = null;
    this.envKey = null;
  }

  setEnv(key, fogScale = 1) {
    const e = ENVS[key] || ENVS.studio;
    const bg = new THREE.Color(e.bg);
    this.scene.background = bg;
    this.scene.fog = new THREE.Fog(bg, e.fog[0] / fogScale, e.fog[1] / fogScale);
    this.groundMat.color.set(e.ground);
    this.hemi.color.set(e.hemi[0]); this.hemi.groundColor.set(e.hemi[1]); this.hemi.intensity = e.hemi[2];
    this.sun.color.set(e.sun[0]); this.sun.intensity = e.sun[1];
    this.sun.position.set(...e.sun[2]).multiplyScalar(2.5);
    this.renderer.toneMappingExposure = e.exposure;
    this.envKey = key; this.fogScale = fogScale;
  }

  setState(state) {
    if (state.env !== this.envKey || state.fog !== this.fogScale) this.setEnv(state.env, state.fog || 1);
    const seen = new Set();
    for (const d of state.items) {
      seen.add(d.id);
      let it = this.items.get(d.id);
      if (it && it.type !== d.type) { it.dispose(); it = null; }
      if (!it) this.items.set(d.id, new Item(this, d));
      else it.apply(d);
    }
    for (const [id, it] of this.items) if (!seen.has(id)) { it.dispose(); this.items.delete(id); }
    if (!!state.pill !== this.pill) { this.pill = !!state.pill; for (const it of this.items.values()) it.setLook?.(this.pill); }
    this.setScan(state.scan);
    this.state = state;
  }

  // Live people from the phone (Vision + ARKit): always drawn as pills. list = [{ id, x, z, yaw }] in set coordinates.
  setLive(list) {
    this.live ??= new Map();
    const seen = new Set();
    for (const p of list) {
      seen.add(p.id);
      let e = this.live.get(p.id);
      if (!e) {
        const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, map: stripes(BRIGHT[this.live.size % BRIGHT.length]) });
        e = { g: makePill(mat), mat }; this.scene.add(e.g); this.live.set(p.id, e);
      }
      e.g.position.set(p.x, 0, p.z); e.g.rotation.y = p.yaw;
    }
    for (const [id, e] of this.live) if (!seen.has(id)) { this.scene.remove(e.g); e.mat.map?.dispose(); e.mat.dispose(); this.live.delete(id); }
  }

  setScan(scan) {
    const key = scan ? scan.id + (scan.ceiling ? 'c' : '') : null;
    if (key !== this.scanKey) {
      if (this.scanGroup) { this.scene.remove(this.scanGroup); this.scanGroup.userData.dispose(); this.scanGroup = null; }
      if (scan) { this.scanGroup = buildScan(scan); this.scene.add(this.scanGroup); }
      this.scanKey = key;
    }
    if (this.scanGroup) { this.scanGroup.position.set(scan.x || 0, 0, scan.z || 0); this.scanGroup.rotation.y = THREE.MathUtils.degToRad(scan.rot || 0); }
  }

  // Where someone's eyes are right now (for lookAt / point beats): a person's `name` or id, 'camera', or [x, z].
  whereIs(w) {
    if (w === 'camera') return this.camera.position;
    if (Array.isArray(w)) return { x: w[0], y: w[2] ?? 1.45, z: w[1] };
    for (const it of this.items.values()) if (it.type === 'person' && (it.d.name === w || it.d.id === w)) {
      const p = it.wpos || { x: it.d.x, z: it.d.z, sit: 0 };
      return { x: p.x, y: (1.62 - 0.4 * p.sit) * (it.d.scale || 1), z: p.z };
    }
    return null;
  }

  // Scene clock, shared by phone and desktop via wall-clock timestamps.
  time() {
    const s = this.state;
    if (!s) return 0;
    return s.paused ? s.pauseT : s.pauseT + (Date.now() - s.t0) / 1000;
  }

  setSize(w, h) {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  setFocal(mm) { this.camera.setFocalLength(mm); }

  update() {
    const t = this.time();
    for (const it of this.items.values()) it.update(t);
    for (const it of this.items.values()) if (it.things) this.updateThings(it, t);
  }

  // Loose things on a table: lying where they were last left, or in the hand that picked them up (see thingEvents).
  updateThings(table, t) {
    const items = this.state?.items;
    const hand = (e) => {   // the palm of whoever has it
      let it = null;
      for (const p of this.items.values()) if (p.type === 'person' && (p.d.name === e.by || p.d.id === e.by)) it = p;
      if (!it) return null;
      const h = it.bones?.[e.hand === 'L' ? 'lHand' : 'rHand'], tip = it.bones?.[e.hand === 'L' ? 'lTip' : 'rTip'];
      if (!h || !tip || !it.figure?.visible) { const w = it.wpos || it.d; return new THREE.Vector3(w.x, 1.0 - 0.3 * (w.sit || 0), w.z); }
      it.group.updateMatrixWorld(true);
      const H = h.getWorldPosition(new THREE.Vector3()), T = tip.getWorldPosition(new THREE.Vector3());
      H.lerp(T, 0.85);
      H.y = e.flat ? TABLE_TOP : H.y - 0.07;
      return H;
    };
    table.group.updateMatrixWorld(true);
    for (const th of table.d.things || []) {
      const g = table.things[th.name];
      if (!g) continue;
      const ev = thingEvents(items, th.name);
      let i = -1, at = th.at;
      for (let j = 0; j < ev.length; j++) { if (ev[j].t > t) break; i = j; }
      for (let j = 0; j < i; j++) if (ev[j].at) at = ev[j].at;   // where it lay before the current event
      const lie = (a) => new THREE.Vector3(a[0], TABLE_TOP, a[1]);
      let p = lie(at);
      if (i >= 0) {
        const e = ev[i], k = ease((t - e.t) / (e.slow ? 0.28 : 0.14));
        if (e.at) { const from = k < 1 && i > 0 && ev[i - 1].by != null ? hand(ev[i - 1]) : null; p = from ? from.lerp(lie(e.at), k) : lie(e.at); }
        else { const h = hand(e); if (h) p = p.lerp(h, k); }
      }
      g.position.copy(g.parent.worldToLocal(p));
    }
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
