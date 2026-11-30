import * as THREE from 'three';
import { Stage, ENVS, ANIMS, ANIM_LABEL, FOOTPRINT, PROP_TYPES, DEFAULT_COLOR, newId, normalizeScan, scanToSet, findSeat, SEATED_EYE, STANDING_EYE } from './scene.js';
import { connect } from './net.js';
import { DEMOS } from './demos.js';

const $ = (s) => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

const ASPECTS = { '16:9': [1920, 1080], '2.39:1': [1920, 804], '4:3': [1440, 1080], '1:1': [1080, 1080], '9:16': [1080, 1920] };
const LENSES = [14, 18, 24, 35, 50, 85, 135];
const ADD_LABELS = { person: 'Person', crowd: 'Group of 4', crate: 'Crate', pillar: 'Pillar', wall: 'Wall', table: 'Table', chair: 'Chair', car: 'Car', tree: 'Tree', lamp: 'Lamp' };

// ---------- scene state ----------
const person = (x, z, rot = 0, anim = 'idle', path = 6) => ({ id: newId(), type: 'person', x, z, rot, anim, path, loop: false, color: DEFAULT_COLOR.person, scale: 1, phase: Math.random() * 3 });
const demo = () => ({
  env: 'studio', fog: 1, aspect: '16:9', t0: Date.now(), pauseT: 0, paused: false,
  items: [
    person(0, -7, 0, 'walk', 7),
    person(-1.6, -11, 0, 'walk', 7), person(1.3, -11.8, 0, 'walk', 7), person(2.6, -10.6, 0, 'walk', 7),
  ],
});
let state;
try { state = JSON.parse(localStorage.getItem('previs.scene')) || demo(); } catch { state = demo(); }
state.t0 = Date.now(); state.pauseT = 0; state.paused = false;
let selected = null;

const stage = new Stage($('#view'), { pixelRatio: 1, shadowRes: 2048 });
stage.setState(state);

const net = connect('desktop', onMsg);
let lastSend = 0, pendingSend = null;
function broadcast(force) {
  const now = performance.now();
  clearTimeout(pendingSend);
  if (force || now - lastSend > 60) { lastSend = now; net.send({ t: 'state', state }); }
  else pendingSend = setTimeout(() => broadcast(true), 60);
}
function commit({ save = true, panel = true, force = false } = {}) {
  stage.setState(state);
  broadcast(force);
  if (save) localStorage.setItem('previs.scene', JSON.stringify(state));
  if (panel) renderPanels();
}

// ---------- camera (phone-driven, with a desktop fallback) ----------
const cam = { pos: new THREE.Vector3(0, 1.6, 7), quat: new THREE.Quaternion(), focal: 35 };
const target = { pos: cam.pos.clone(), quat: new THREE.Quaternion(), focal: 35 };
const fly = { yaw: 0, pitch: 0 };
let phoneLast = -1e9, phoneLive = false, phones = 0;

let poseSrc = 'web';
const _q = new THREE.Quaternion(), _yAx = new THREE.Vector3(0, 1, 0);
function onMsg(m) {
  if (m.t === 'pose') {
    if (m.space === 'scan' && state.scan) {
      // ARKit pose in the scan's own world space (same ARSession as the RoomPlan scan): place it like the room
      const sc = state.scan, [ax, ay, az] = sc.align;
      const [x, z] = scanToSet(sc, m.p[0] - ax, m.p[2] - az);
      target.pos.set(x, m.p[1] - ay, z);
      target.quat.fromArray(m.q).premultiply(_q.setFromAxisAngle(_yAx, THREE.MathUtils.degToRad(sc.rot || 0)));
    } else { target.pos.fromArray(m.p); target.quat.fromArray(m.q); }
    target.focal = m.f;
    if ((m.src || 'web') !== poseSrc) { poseSrc = m.src || 'web'; renderStatus(); }
    phoneLast = performance.now();
  } else if (m.t === 'go') {
    if (m.id === '__push') return pushIn();
    const d = state.items.find((i) => i.id === m.id); if (d) goNow(d);
  } else if (m.t === 'people') {
    onPeople(m);
  } else if (m.t === 'scan') {
    try { importScan(m.scan, m.scan?.name || 'Phone scan'); toast('Room scan received from the phone'); } catch (e) { console.error(e); toast('Scan from the phone could not be read'); }
  } else if (m.t === 'need-state') {
    broadcast(true);
    net.send({ t: 'rec', on: !!rec, since: rec ? rec.since : 0 });
  } else if (m.t === 'reset') {
    restartAction();
    const w = DEMOS[state.demo]?.wide || wideShot(); if (w) goCam(w);
    toast('Scene reset from the phone');
  } else if (m.t === 'rec') {
    m.on ? startRec() : stopRec();
  } else if (m.t === 'peers') {
    phones = m.phones; renderStatus(); broadcast(true);
  }
}

const keys = new Set();
addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea')) return;
  keys.add(e.code);
  if (e.code === 'Space') { e.preventDefault(); rec ? stopRec() : startRec(); }
  if ((e.code === 'Delete' || e.code === 'Backspace') && selected) { removeSelected(); }
  if (e.code === 'KeyP') togglePills();
  if (e.code === 'KeyR' && selected) { const d = getSel(); d.rot = ((d.rot || 0) + 15) % 360; commit(); }
});
addEventListener('keyup', (e) => keys.delete(e.code));

const view = $('#view');
let dragLook = null;
view.addEventListener('pointerdown', (e) => { dragLook = { x: e.clientX, y: e.clientY }; view.setPointerCapture(e.pointerId); });
view.addEventListener('pointermove', (e) => {
  if (!dragLook || phoneLive) return;
  fly.yaw -= (e.clientX - dragLook.x) * 0.004;
  fly.pitch = THREE.MathUtils.clamp(fly.pitch - (e.clientY - dragLook.y) * 0.004, -1.5, 1.5);
  dragLook = { x: e.clientX, y: e.clientY };
});
view.addEventListener('pointerup', () => (dragLook = null));
view.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (phoneLive) return;
  target.focal = THREE.MathUtils.clamp(target.focal * Math.exp(-e.deltaY * 0.001), 10, 200);
}, { passive: false });

function updateFly(dt) {
  const sp = (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 8 : 3) * dt;
  const fwd = new THREE.Vector3(-Math.sin(fly.yaw), 0, -Math.cos(fly.yaw));
  const right = new THREE.Vector3(Math.cos(fly.yaw), 0, -Math.sin(fly.yaw));
  if (keys.has('KeyW')) target.pos.addScaledVector(fwd, sp);
  if (keys.has('KeyS')) target.pos.addScaledVector(fwd, -sp);
  if (keys.has('KeyD')) target.pos.addScaledVector(right, sp);
  if (keys.has('KeyA')) target.pos.addScaledVector(right, -sp);
  if (keys.has('KeyE')) target.pos.y += sp;
  if (keys.has('KeyQ')) target.pos.y = Math.max(0.1, target.pos.y - sp);
  target.quat.setFromEuler(new THREE.Euler(fly.pitch, fly.yaw, 0, 'YXZ'));
}

// ---------- layout ----------
const wrap = $('#stageWrap'), hud = $('#hud');
function layout() {
  const [W, H] = ASPECTS[state.aspect] || ASPECTS['16:9'];
  const r = wrap.getBoundingClientRect();
  const s = Math.min((r.width - 24) / W, (r.height - 24) / H);
  const w = Math.round(W * s), h = Math.round(H * s);
  const left = Math.round((r.width - w) / 2), top = Math.round((r.height - h) / 2);
  for (const n of [view, hud]) Object.assign(n.style, { width: w + 'px', height: h + 'px', left: left + 'px', top: top + 'px' });
  if (view.width !== W || view.height !== H) stage.setSize(W, H);
}
addEventListener('resize', () => { layout(); sizeMap(); });

// ---------- recording ----------
let rec = null;
const takes = [];
function startRec() {
  if (rec) return;
  const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
  restartAction();
  const stream = view.captureStream(30);
  const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 20_000_000 });
  const chunks = [];
  mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  const r = { mr, since: Date.now(), focal: Math.round(cam.focal), path: [] };
  mr.onstop = () => {
    const blob = new Blob(chunks, { type: mime.split(';')[0] });
    const ext = mime.includes('mp4') ? 'mp4' : 'webm';
    const n = takes.length + 1;
    const camJson = JSON.stringify({ fps: 30, aspect: state.aspect, filmGauge: 36, scene: state, frames: r.path });
    takes.push({ n, url: URL.createObjectURL(blob), camUrl: URL.createObjectURL(new Blob([camJson], { type: 'application/json' })), secs: (Date.now() - r.since) / 1000, ext, focal: r.focal });
    renderTakes();
  };
  mr.start(250);
  rec = r;
  net.send({ t: 'rec', on: true, since: rec.since });
  renderRecBtn();
}
function stopRec() {
  if (!rec) return;
  rec.mr.stop();
  rec = null;
  net.send({ t: 'rec', on: false });
  renderRecBtn();
}
function renderRecBtn() {
  $('#recBtn').textContent = rec ? '■ Stop' : '● Record';
  hud.classList.toggle('recording', !!rec);
}
function renderTakes() {
  dispatchEvent(new Event('previs:takes'));
  const box = $('#takes'); box.innerHTML = '';
  for (const t of [...takes].reverse()) {
    const name = `take-${String(t.n).padStart(2, '0')}.${t.ext}`;
    box.append(el('div', { className: 'take' },
      el('span', {}, `Take ${t.n} · ${t.secs.toFixed(1)}s · ${t.focal}mm`),
      el('span', {}, el('a', { href: t.url, target: '_blank', textContent: 'Play' }), el('a', { href: t.url, download: name, textContent: 'Download' }), el('a', { href: t.camUrl, download: name.replace(/\.\w+$/, '-camera.json'), textContent: 'Cam path' }))));
  }
}

function restartAction() {
  state.t0 = Date.now(); state.pauseT = 0; state.paused = false; delete state.lookAt;
  for (const d of state.items) if (d.takeSeat) delete d.hideAt;   // blue is back, and her seat cue is armed again
  commit({ save: false, force: true });
}
$('#recBtn').onclick = () => (rec ? stopRec() : startRec());
$('#restart').onclick = restartAction;
$('#pause').onclick = () => {
  if (state.paused) { state.t0 = Date.now(); state.paused = false; }
  else { state.pauseT = stage.time(); state.paused = true; }
  commit({ save: false, force: true });
};

// ---------- side panels ----------
const getSel = () => state.items.find((d) => d.id === selected);
function placeInFront(dist = 5) {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quat); f.y = 0;
  if (f.lengthSq() < 1e-4) f.set(0, 0, -1);
  f.normalize();
  const x = cam.pos.x + f.x * dist, z = cam.pos.z + f.z * dist;
  const rot = THREE.MathUtils.radToDeg(Math.atan2(cam.pos.x - x, cam.pos.z - z)); // face the camera
  return { x: +x.toFixed(2), z: +z.toFixed(2), rot: Math.round(rot) };
}
function addItem(type) {
  const p = placeInFront(type === 'car' || type === 'wall' ? 8 : 5);
  if (type === 'crowd') {
    const r = THREE.MathUtils.degToRad(p.rot);
    const offs = [[0, 0], [-1.1, -1.4], [1.2, -1.7], [0.2, -3]];
    for (const [ox, oz] of offs) {
      const x = p.x + ox * Math.cos(r) + oz * Math.sin(r), z = p.z - ox * Math.sin(r) + oz * Math.cos(r);
      state.items.push(person(+x.toFixed(2), +z.toFixed(2), p.rot, 'idle', 6));
    }
    selected = state.items.at(-1).id;
  } else {
    const d = type === 'person' ? person(p.x, p.z, p.rot) : { id: newId(), type, x: p.x, z: p.z, rot: p.rot, scale: 1, color: DEFAULT_COLOR[type] || DEFAULT_COLOR.other };
    state.items.push(d); selected = d.id;
  }
  commit();
}
function removeSelected() { state.items = state.items.filter((d) => d.id !== selected); selected = null; commit(); }

function slider(label, min, max, step, value, fmt, oninput) {
  const v = el('span', { textContent: fmt(value) });
  const r = el('input', { type: 'range', min, max, step, value });
  r.oninput = () => { v.textContent = fmt(+r.value); oninput(+r.value); };
  r.onchange = () => commit();
  return el('div', { className: 'field' }, el('label', { textContent: label }), r, v);
}

function renderPanels() {
  // add
  const add = $('#addRow'); add.innerHTML = '';
  for (const k of ['person', 'crowd', ...PROP_TYPES]) add.append(el('button', { textContent: '+ ' + ADD_LABELS[k], onclick: () => addItem(k) }));
  // env
  const envRow = $('#envRow'); envRow.innerHTML = '';
  for (const [k, e] of Object.entries(ENVS)) envRow.append(el('button', { textContent: e.label, className: state.env === k ? 'on' : '', onclick: () => { state.env = k; commit(); } }));
  $('#fog').value = state.fog; $('#fogV').textContent = state.fog.toFixed(2);
  // lens + aspect
  const lr = $('#lensRow'); lr.innerHTML = '';
  for (const f of LENSES) lr.append(el('button', { textContent: f + 'mm', className: Math.abs(target.focal - f) < 0.5 ? 'on' : '', onclick: () => { target.focal = f; net.send({ t: 'lens', f }); renderPanels(); } }));
  const ar = $('#aspectRow'); ar.innerHTML = '';
  for (const a of Object.keys(ASPECTS)) ar.append(el('button', { textContent: a, className: state.aspect === a ? 'on' : '', onclick: () => { state.aspect = a; commit(); layout(); } }));
  $('#pills').classList.toggle('on', !!state.pill);
  renderDemos();
  renderScanPanel();
  // selection
  const sel = $('#sel'); sel.innerHTML = '';
  const d = getSel();
  if (!d) return;
  sel.append(el('div', { className: 'row', style: 'justify-content:space-between;margin-bottom:6px' },
    el('b', { textContent: d.type === 'person' ? 'Person' : ADD_LABELS[d.type] }),
    el('span', { className: 'row' },
      el('input', { type: 'color', value: d.color, oninput: (e) => { d.color = e.target.value; commit({ panel: false }); } }),
      el('button', { textContent: 'Duplicate', onclick: () => { const c = { ...d, id: newId(), x: d.x + 1, phase: Math.random() * 3 }; state.items.push(c); selected = c.id; commit(); } }),
      el('button', { textContent: 'Delete', className: 'danger', onclick: removeSelected }))));
  if (d.type === 'person') {
    const ar2 = el('div', { className: 'row', style: 'margin-bottom:6px' });
    for (const a of ANIMS) ar2.append(el('button', { textContent: ANIM_LABEL[a], className: d.anim === a ? 'on' : '', onclick: () => { d.anim = a; commit(); } }));
    const pm = d.once ? 'once' : d.loop ? 'loop' : 'back';
    ar2.append(el('button', { textContent: { back: 'Path: back & forth', loop: 'Path: loop', once: 'Path: once, then stop' }[pm], onclick: () => {
      const n = { back: 'loop', loop: 'once', once: 'back' }[pm]; d.loop = n === 'loop'; d.once = n === 'once'; commit();
    } }));
    sel.append(ar2);
    sel.append(slider('Path', 0, 30, 0.5, d.path || 0, (v) => v + 'm', (v) => { d.path = v; commit({ panel: false, save: false }); }));
    sel.append(slider('Starts at', 0, 60, 0.1, d.delay || 0, (v) => v.toFixed(1) + 's', (v) => { d.delay = v; commit({ panel: false, save: false }); }));
    // live cue: start this person's move right now; the time is kept, so the next take replays it
    sel.append(el('div', { className: 'row', style: 'margin:4px 0 6px' },
      el('button', { className: 'big', textContent: '▶ Go now', title: 'Start their walk now (keeps this time as their cue)', onclick: () => goNow(d) }),
      el('button', { textContent: d.hold ? 'Waits for Go' : 'Starts on time', className: d.hold ? 'on' : '', title: 'Waits for Go: stands on the mark until you press Go (a cue button also appears under Demo scenes)', onclick: () => { d.hold = !d.hold; commit(); } }),
      el('button', { textContent: d.seated ? 'Starts seated' : 'Starts standing', className: d.seated ? 'on' : '', title: 'Starts seated: sits in a chair at their start point, stands up on the cue, then walks', onclick: () => {
        d.seated = !d.seated; if (d.seated && d.sitFace == null) d.sitFace = d.rot || 0; commit();
      } }),
      el('button', { textContent: d.sit ? 'At the mark: sit' : 'At the mark: stand', className: d.sit ? 'on' : '', onclick: () => {
        d.sit = !d.sit; if (d.sit && d.sitFace == null) d.sitFace = d.rot || 0; if (d.sit && (d.path || 0) > 0.01) { d.once = true; d.loop = false; } commit();
      } })));
    if (d.sit || d.seated) sel.append(slider('Sit facing', -180, 180, 1, ((d.sitFace ?? d.rot ?? 0) + 540) % 360 - 180, (v) => v + '°', (v) => { d.sitFace = v; commit({ panel: false, save: false }); }));
    sel.append(slider('Height', 0.8, 1.2, 0.01, d.scale || 1, (v) => (1.8 * v).toFixed(2) + 'm', (v) => { d.scale = v; commit({ panel: false, save: false }); }));
  } else {
    sel.append(slider(d.type === 'lamp' ? 'Bright' : 'Scale', 0.25, 4, 0.05, d.scale || 1, (v) => v.toFixed(2), (v) => { d.scale = v; commit({ panel: false, save: false }); }));
  }
  sel.append(slider('Facing', -180, 180, 1, ((d.rot || 0) + 540) % 360 - 180, (v) => v + '°', (v) => { d.rot = v; commit({ panel: false, save: false }); }));
}
$('#fog').oninput = (e) => { state.fog = +e.target.value; $('#fogV').textContent = state.fog.toFixed(2); commit({ panel: false }); };
// ---------- live people (from the iOS app: Vision finds people, ARKit puts them on the floor) ----------
// Each one is smoothed, faces the way it moves (or the camera when standing), and disappears after 1 s unseen.
const live = new Map();
function phoneToSet(p, space) {
  if (space === 'scan' && state.scan) { const sc = state.scan, [ax, , az] = sc.align; return scanToSet(sc, p[0] - ax, p[2] - az); }
  return [p[0], p[2]];
}
function onPeople(m) {
  const now = performance.now();
  for (const q of m.people || []) {
    const [x, z] = phoneToSet(q.p, m.space);
    let e = live.get(q.id);
    if (!e) { e = { id: q.id, x, z, tx: x, tz: z, yaw: Math.atan2(cam.pos.x - x, cam.pos.z - z), vx: 0, vz: 0 }; live.set(q.id, e); }
    e.tx = x; e.tz = z; e.seen = now;
  }
}
function updateLive(dt) {
  const now = performance.now(), a = 1 - Math.exp(-dt * 8);
  for (const [id, e] of live) {
    if (now - e.seen > 1000) { live.delete(id); continue; }
    const nx = e.x + (e.tx - e.x) * a, nz = e.z + (e.tz - e.z) * a;
    e.vx += ((nx - e.x) / Math.max(dt, 1e-3) - e.vx) * a; e.vz += ((nz - e.z) / Math.max(dt, 1e-3) - e.vz) * a;
    e.x = nx; e.z = nz;
    const want = Math.hypot(e.vx, e.vz) > 0.25 ? Math.atan2(e.vx, e.vz) : Math.atan2(cam.pos.x - e.x, cam.pos.z - e.z);
    let d = want - e.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); e.yaw += d * Math.min(1, dt * 5);
  }
  stage.setLive([...live.values()]);
}

// ---------- pills ----------
function togglePills() { state.pill = !state.pill; commit(); }
$('#pills').onclick = togglePills;

// ---------- room scan ----------
function importScan(raw, name) {
  const sc = normalizeScan(raw.scan || raw, name);
  state.scan = sc;
  // frame the map on the room and drop the camera inside it, by a wall, looking in
  mv.cx = sc.x; mv.cz = sc.z;
  const ext = Math.max(...sc.floor.map(([x, z]) => Math.max(Math.abs(x), Math.abs(z))), 2);
  mv.s = THREE.MathUtils.clamp((Math.min(mapW, mapH) * 0.42) / ext, 3, 80);
  commit({ force: true });
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2600);
}
function renderScanPanel() {
  const box = $('#scanBox'); box.innerHTML = '';
  const sc = state.scan;
  if (!sc) { box.append(el('div', { className: 'small', style: 'margin:0', textContent: 'No room yet. Scan one with the Phone Previs iOS app (it arrives here live), or Import a scan .json.' })); return; }
  box.append(el('div', { className: 'row', style: 'justify-content:space-between;margin-bottom:6px' },
    el('b', { textContent: `${sc.name} · ${sc.walls.length} walls · ${sc.opens.length} openings · ${sc.objects.length} objects` })));
  const sl = (label, min, max, step, key, fmt) => slider(label, min, max, step, sc[key] || 0, fmt, (v) => { sc[key] = v; commit({ panel: false, save: false }); });
  box.append(sl('Move X', -30, 30, 0.05, 'x', (v) => v.toFixed(2) + 'm'), sl('Move Z', -30, 30, 0.05, 'z', (v) => v.toFixed(2) + 'm'), sl('Turn', -180, 180, 1, 'rot', (v) => v + '°'));
  box.append(el('div', { className: 'row' },
    el('button', { textContent: sc.ceiling ? 'Ceiling: on' : 'Ceiling: off', className: sc.ceiling ? 'on' : '', onclick: () => { sc.ceiling = !sc.ceiling; commit(); } }),
    el('button', { textContent: 'Camera to room', onclick: () => { const p = [sc.x, 1.6, sc.z]; target.pos.set(...p); net.send({ t: 'teleport', p, recenter: true }); } }),
    el('button', { textContent: 'Remove room', className: 'danger', onclick: () => { delete state.scan; commit(); } })));
}

// Go: start a person's move right now. The time is kept as their cue, so Restart / the next take replays it.
function goNow(d) {
  if (d.takeSeat) return takeSeat(d);
  d.delay = +stage.time().toFixed(1); d.hold = false;
  if ((d.path || 0) > 0.01) { d.once = true; d.loop = false; if (!['walk', 'run'].includes(d.anim)) d.anim = 'walk'; }
  commit(); toast(`${d.label || 'Cue'} · moves at ${d.delay}s`);
}

// POV takes a person's seat: they vanish, the camera glides into their chair at seated eye height, facing their way.
function takeSeat(d) {
  d.hideAt = +stage.time().toFixed(1);
  const s = findSeat(state.items, d.x, d.z, 1.2) || { x: d.x, y: SEATED_EYE, z: d.z, heading: Math.atan2(-Math.sin(THREE.MathUtils.degToRad(d.sitFace ?? d.rot ?? 0)), -Math.cos(THREE.MathUtils.degToRad(d.sitFace ?? d.rot ?? 0))) };
  commit({ force: true });
  // POV: wide lens, eyes at seated height, looking a touch down the table (per-person overrides: povFocal, povPitch)
  const f = d.povFocal ?? 18, pitch = d.povPitch ?? -0.12;
  target.focal = f;
  if (!phoneLive) { target.pos.set(s.x, s.y, s.z); fly.yaw = s.heading; fly.pitch = pitch; }
  net.send({ t: 'teleport', p: [s.x, s.y, s.z], yaw: s.heading, recenter: true, glide: true });
  net.send({ t: 'lens', f });
  toast(`${d.label || 'Take seat'} · at ${d.hideAt}s`);
}
const cueWaiting = (d) => d.type === 'person' && (d.takeSeat ? d.hideAt == null : d.hold);
// the scene-level push-in cue is offered once nobody's seat is still waiting to be taken
const pushReady = () => state.items.some((d) => d.looker) && !state.items.some((d) => d.takeSeat && d.hideAt == null);
const pushLabel = () => state.pushLabel || 'Push in';

// Push in: the lookers turn to the camera one by one while it glides toward them, fast then easing to a stop.
let camMove = null;
function pushIn() {
  const lookers = state.items.filter((d) => d.looker);
  if (!lookers.length) return;
  state.lookAt = +stage.time().toFixed(2);
  commit({ force: true });
  const c = new THREE.Vector3(lookers.reduce((a, d) => a + d.x, 0) / lookers.length, 1.2, lookers.reduce((a, d) => a + d.z, 0) / lookers.length);
  const from = cam.pos.clone(), dir = c.clone().sub(from); dir.y = 0;
  const dist = dir.length(), stop = state.pushStop ?? 1.9;
  if (dist <= stop) return;
  const to = from.clone().addScaledVector(dir.normalize(), dist - stop);
  const f0 = cam.focal, f1 = Math.min(85, f0 * (state.pushZoom ?? 1.35)), dur = state.pushTime ?? 1.6;
  camMove = { from, to, f0, f1, t0: performance.now(), dur };
  if (!phoneLive) { fly.yaw = Math.atan2(-(c.x - from.x), -(c.z - from.z)); fly.pitch = Math.atan2(c.y - from.y, dist) * 0.5; }
  net.send({ t: 'push', to: to.toArray().map((v) => +v.toFixed(3)), f: +f1.toFixed(1), dur });
  toast(pushLabel());
}
const easeOutQuart = (u) => 1 - (1 - u) ** 4;
function updateCamMove() {
  if (!camMove) return;
  const u = Math.min(1, (performance.now() - camMove.t0) / 1000 / camMove.dur), e = easeOutQuart(u);
  if (!phoneLive) {
    target.pos.lerpVectors(camMove.from, camMove.to, e); cam.pos.copy(target.pos);
    target.focal = camMove.f0 + (camMove.f1 - camMove.f0) * e; cam.focal = target.focal;
  }
  if (u >= 1) camMove = null;
}

// ---------- master wide: frames everyone (and the room, if there is one) ----------
function wideShot(hintYaw = fly.yaw) {
  const pts = [];
  for (const d of state.items) if (d.type === 'person') {
    pts.push([d.x, d.z]);
    if ((d.path || 0) > 0.01) { const r = THREE.MathUtils.degToRad(d.rot || 0); pts.push([d.x + Math.sin(r) * d.path, d.z + Math.cos(r) * d.path]); }
  }
  const sc = state.scan;
  if (sc) {
    // inside the room: high in the corner that best matches the hint direction, looking across the room
    const corners = sc.floor.map(([x, z]) => scanToSet(sc, x, z));
    const cx = corners.reduce((a, c) => a + c[0], 0) / corners.length, cz = corners.reduce((a, c) => a + c[1], 0) / corners.length;
    const fx = -Math.sin(hintYaw), fz = -Math.cos(hintYaw);
    const best = corners.reduce((b, c) => (((c[0] - cx) * -fx + (c[1] - cz) * -fz) > ((b[0] - cx) * -fx + (b[1] - cz) * -fz) ? c : b));
    const ix = cx - best[0], iz = cz - best[1], il = Math.hypot(ix, iz) || 1;
    const p = [best[0] + (ix / il) * 0.45, 2.15, best[1] + (iz / il) * 0.45];
    return { p, f: 16, ...lookYawPitch(p, [cx, 0.9, cz]) };
  }
  if (!pts.length) return null;
  const cx = pts.reduce((a, c) => a + c[0], 0) / pts.length, cz = pts.reduce((a, c) => a + c[1], 0) / pts.length;
  const r = Math.max(2, ...pts.map(([x, z]) => Math.hypot(x - cx, z - cz)));
  const dist = r * 1.9 + 2, fx = -Math.sin(hintYaw), fz = -Math.cos(hintYaw);
  const p = [cx - fx * dist, Math.min(3.2, 1.7 + r * 0.12), cz - fz * dist];
  return { p, f: 24, ...lookYawPitch(p, [cx, 1.0, cz]) };
}
function lookYawPitch(p, t) { const dx = t[0] - p[0], dy = t[1] - p[1], dz = t[2] - p[2]; return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }; }
function goCam({ p, f, yaw, pitch }) {
  target.pos.set(...p); target.focal = f; fly.yaw = yaw; fly.pitch = pitch;
  target.quat.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
  if (!phoneLive) { cam.pos.copy(target.pos); cam.quat.copy(target.quat); cam.focal = f; }
  net.send({ t: 'teleport', p, yaw, recenter: true }); net.send({ t: 'lens', f });
  renderPanels();
}
// POV sit / stand (free cam; the phone has its own Sit button)
let camSeated = false;
$('#sitCam').onclick = () => {
  // if someone's seat is up for grabs (Take blue's seat), Sit takes it: they vanish, you're in their chair
  const pending = state.items.find((d) => d.takeSeat && d.hideAt == null);
  if (!camSeated && pending) { takeSeat(pending); camSeated = true; $('#sitCam').textContent = 'Stand up'; $('#sitCam').classList.add('on'); return; }
  camSeated = !camSeated;
  const s = camSeated ? findSeat(state.items, target.pos.x, target.pos.z) : null;
  if (s) { target.pos.set(s.x, s.y, s.z); fly.yaw = s.heading; fly.pitch = 0; }
  else target.pos.y = camSeated ? SEATED_EYE : STANDING_EYE;
  $('#sitCam').textContent = camSeated ? 'Stand up' : 'Sit (POV)';
  $('#sitCam').classList.toggle('on', camSeated);
};
$('#wide').onclick = () => { const w = DEMOS[state.demo]?.wide || wideShot(); if (w) goCam(w); };

// ---------- demos ----------
async function loadDemo(key) {
  const d = DEMOS[key];
  const ns = await d.build();
  ns.aspect = state.aspect; ns.pill = state.pill; ns.demo = key;
  if (d.script) ns.script = d.script;   // story lines {t, text}: shown as a subtitle on the laptop and the phone
  state = ns; selected = null;
  // always open on the master wide (the demo's own camera only gives the side to shoot from)
  goCam(d.wide || wideShot(d.cam.yaw) || d.cam);
  [mv.cx, mv.cz] = d.center; mv.s = 14;
  restartAction(); commit({ force: true }); layout();
  toast(d.label + ' · action starts now');
}
function renderDemos() {
  const row = $('#demoRow'); row.innerHTML = '';
  for (const [k, d] of Object.entries(DEMOS)) row.append(el('button', { textContent: d.label, className: state.demo === k ? 'on' : '', onclick: () => loadDemo(k) }));
  $('#demoNote').textContent = DEMOS[state.demo]?.note || 'Load a staged scene, then Restart and Record. People start on cue, so every take plays the same.';
  // cue buttons for everyone waiting on Go
  const cues = $('#cueRow'); cues.innerHTML = '';
  for (const d of state.items) if (cueWaiting(d))
    cues.append(el('button', { className: 'big', textContent: '▶ ' + (d.label || 'Go'), onclick: () => goNow(d) }));
  if (pushReady()) cues.append(el('button', { className: 'big', textContent: '▶ ' + pushLabel(), onclick: pushIn }));
}

$('#thirds').onclick = (e) => { hud.classList.toggle('thirdsOn'); e.target.classList.toggle('on'); };
$('#resetCam').onclick = () => {
  target.pos.set(0, 1.6, 7); fly.yaw = 0; fly.pitch = 0; target.quat.identity();
  net.send({ t: 'teleport', p: [0, 1.6, 7], recenter: true });
};
$('#clear').onclick = () => { if (confirm('Remove everything from the set?')) { state.items = []; selected = null; commit(); } };
$('#defaults').onclick = () => { const a = state.aspect; state = demo(); state.aspect = a; selected = null; commit(); };
$('#export').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' })), download: 'previs-scene.json' });
  a.click();
};
$('#import').onclick = () => {
  const inp = el('input', { type: 'file', accept: '.json,application/json' });
  inp.onchange = async () => {
    const f = inp.files[0];
    let j;
    try { j = JSON.parse(await f.text()); } catch { return alert('Could not read that file (it is not JSON).'); }
    try {
      if (Array.isArray(j.items)) { state = j; state.t0 = Date.now(); state.pauseT = 0; selected = null; commit(); layout(); }
      else importScan(j, f.name.replace(/\.json$/i, ''));
    } catch (e) { alert('Could not read that file: ' + e.message); }
  };
  inp.click();
};

function renderStatus() {
  const live = phoneLive;
  $('#phoneStatus').innerHTML = `<span class="dot ${live ? 'live' : ''}"></span>${live ? (poseSrc === 'arkit' ? 'live · ARKit' : 'live') : phones ? 'connected — tap Start on phone' : 'waiting'}`;
  $('#hint').style.display = live ? 'none' : '';
}

fetch('/info').then((r) => r.json()).then(async ({ phoneUrls, appHosts }) => {
  const url = phoneUrls[0] || '(no Wi‑Fi address found)';
  $('#phoneUrl').textContent = url;
  if (appHosts?.[0]) $('#appHost').textContent = `iOS app: enter ${appHosts[0]}`;
  try {
    const QR = (await import('https://esm.sh/qrcode@1.5.4')).default;
    $('#qr').src = await QR.toDataURL(url, { margin: 1, width: 192 });
  } catch { $('#qr').style.display = 'none'; }
});

// ---------- top-down map ----------
const map = $('#map'), mctx = map.getContext('2d');
const mv = { cx: 0, cz: -2, s: 14 };
let mapW = 0, mapH = 0;
function sizeMap() {
  const r = map.getBoundingClientRect(), dpr = devicePixelRatio || 1;
  mapW = r.width; mapH = r.height;
  map.width = r.width * dpr; map.height = r.height * dpr;
  mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const w2m = (x, z) => [mapW / 2 + (x - mv.cx) * mv.s, mapH / 2 + (z - mv.cz) * mv.s];
const m2w = (px, py) => [(px - mapW / 2) / mv.s + mv.cx, (py - mapH / 2) / mv.s + mv.cz];
function camHeading() { const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quat); return Math.atan2(f.x, f.z); }

function drawMap() {
  const c = mctx;
  c.clearRect(0, 0, mapW, mapH);
  // grid
  const [x0, z0] = m2w(0, 0), [x1, z1] = m2w(mapW, mapH);
  for (let x = Math.floor(x0); x <= x1; x++) { const [px] = w2m(x, 0); c.strokeStyle = x % 5 ? '#16181b' : '#22262a'; c.beginPath(); c.moveTo(px, 0); c.lineTo(px, mapH); c.stroke(); }
  for (let z = Math.floor(z0); z <= z1; z++) { const [, py] = w2m(0, z); c.strokeStyle = z % 5 ? '#16181b' : '#22262a'; c.beginPath(); c.moveTo(0, py); c.lineTo(mapW, py); c.stroke(); }
  if (state.scan) drawScan(c, state.scan);
  // camera frustum
  const [cx, cy] = w2m(cam.pos.x, cam.pos.z);
  const h = camHeading();
  const hf = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(stage.camera.fov) / 2) * stage.camera.aspect);
  const L = 40 * mv.s;
  c.fillStyle = 'rgba(79,209,197,0.08)'; c.strokeStyle = 'rgba(79,209,197,0.55)';
  c.beginPath(); c.moveTo(cx, cy);
  c.lineTo(cx + Math.sin(h - hf / 2) * L, cy + Math.cos(h - hf / 2) * L);
  c.lineTo(cx + Math.sin(h + hf / 2) * L, cy + Math.cos(h + hf / 2) * L);
  c.closePath(); c.fill(); c.stroke();
  // items
  for (const d of state.items) {
    const wp = d.type === 'person' ? stage.items.get(d.id)?.wpos : null;   // where scripted (beats) people are right now
    if (d.hideAt != null && stage.time() >= d.hideAt) continue;
    const [px, py] = w2m(wp ? wp.x : d.x, wp ? wp.z : d.z);
    const [fw, fd, shape] = d.type === 'longtable' ? [d.len || 6, 1] : FOOTPRINT[d.type] || [1, 1];
    const sc = d.type === 'person' || d.type === 'lamp' ? 1 : d.scale || 1;
    c.save(); c.translate(px, py); c.rotate(-THREE.MathUtils.degToRad(d.rot || 0));
    const isSel = d.id === selected;
    if (d.type === 'person' && d.anim !== 'idle' && d.path > 0) {
      c.setLineDash([3, 4]); c.strokeStyle = 'rgba(255,255,255,0.35)';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(0, d.path * mv.s); c.stroke(); c.setLineDash([]);
    }
    c.fillStyle = d.type === 'lamp' ? d.color : d.type === 'person' ? '#3f7f8f' : '#6d747a';
    c.strokeStyle = isSel ? '#4fd1c5' : 'rgba(255,255,255,0.5)'; c.lineWidth = isSel ? 2 : 1;
    const w = fw * sc * mv.s, dd = fd * sc * mv.s;
    c.beginPath();
    if (shape === 'circle') c.arc(0, 0, Math.max(w / 2, 3), 0, Math.PI * 2); else c.rect(-w / 2, -dd / 2, w, dd);
    c.fill(); c.stroke();
    // facing tick
    c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, Math.max(dd / 2 + 4, 8)); c.stroke();
    c.restore();
  }
  // live people (tracked by the phone)
  for (const e of live.values()) {
    const [px, py] = w2m(e.x, e.z);
    c.save(); c.translate(px, py); c.rotate(-e.yaw);
    c.fillStyle = '#ffb02e'; c.strokeStyle = '#fff'; c.lineWidth = 1.5;
    c.beginPath(); c.arc(0, 0, Math.max(0.22 * mv.s, 4), 0, Math.PI * 2); c.fill(); c.stroke();
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, Math.max(0.4 * mv.s, 9)); c.stroke();
    c.restore();
  }
  if (live.size) { c.fillStyle = '#ffb02e'; c.font = '11px ui-monospace, Menlo, monospace'; c.fillText(`${live.size} live ${live.size > 1 ? 'people' : 'person'}`, 8, 16); }
  // camera body
  c.save(); c.translate(cx, cy); c.rotate(-h);
  c.fillStyle = phoneLive ? '#4fd1c5' : '#c9ced3';
  c.beginPath(); c.moveTo(0, 9); c.lineTo(-7, -6); c.lineTo(7, -6); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = '#8b9097'; c.font = '11px ui-monospace, Menlo, monospace';
  c.fillText(`cam ${cam.pos.y.toFixed(2)}m high`, 8, mapH - 8);
}

function drawScan(c, sc) {
  const P = (x, z) => w2m(...scanToSet(sc, x, z));
  // floor
  c.fillStyle = 'rgba(217,212,204,0.10)'; c.strokeStyle = 'rgba(217,212,204,0.25)'; c.lineWidth = 1;
  c.beginPath(); sc.floor.forEach(([x, z], i) => { const [px, py] = P(x, z); i ? c.lineTo(px, py) : c.moveTo(px, py); }); c.closePath(); c.fill(); c.stroke();
  // furniture
  for (const o of sc.objects) {
    const [px, py] = P(o.x, o.z);
    c.save(); c.translate(px, py); c.rotate(-(o.yaw + THREE.MathUtils.degToRad(sc.rot || 0)));
    c.fillStyle = 'rgba(150,158,165,0.35)'; c.strokeStyle = 'rgba(200,206,211,0.6)';
    c.fillRect(-o.w * mv.s / 2, -o.d * mv.s / 2, o.w * mv.s, o.d * mv.s); c.strokeRect(-o.w * mv.s / 2, -o.d * mv.s / 2, o.w * mv.s, o.d * mv.s);
    c.restore();
    if (mv.s > 18) { c.fillStyle = 'rgba(231,233,236,0.6)'; c.font = '9px ui-monospace, Menlo, monospace'; c.textAlign = 'center'; c.fillText(o.cat, px, py + 3); c.textAlign = 'start'; }
  }
  // walls, with gaps at openings
  const wallPx = Math.max(2, 0.12 * mv.s);
  for (const w of sc.walls) {
    const ax = Math.cos(w.yaw), az = -Math.sin(w.yaw);
    const holes = sc.opens.map((o) => {
      const dx = o.x - w.x, dz = o.z - w.z;
      if (Math.abs(dx * Math.sin(w.yaw) + dz * Math.cos(w.yaw)) > 0.35) return null;
      const u = dx * ax + dz * az; if (Math.abs(u) > w.w / 2 + 0.05) return null;
      return [u - o.w / 2, u + o.w / 2, o.kind];
    }).filter(Boolean).sort((a, b) => a[0] - b[0]);
    const seg = (u0, u1) => { if (u1 - u0 < 0.01) return; const [x0, y0] = P(w.x + ax * u0, w.z + az * u0), [x1, y1] = P(w.x + ax * u1, w.z + az * u1); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); };
    c.strokeStyle = '#d7dbde'; c.lineWidth = wallPx; c.lineCap = 'butt';
    let u = -w.w / 2;
    for (const [a, b] of holes) { seg(u, Math.max(u, a)); u = Math.max(u, b); }
    seg(u, w.w / 2);
    // windows as a thin blue line, doors as a swing arc
    for (const [a, b, kind] of holes) {
      if (kind === 'window') { c.strokeStyle = '#7fb3cf'; c.lineWidth = Math.max(1, wallPx / 3); seg(a, b); }
      else if (kind === 'door') {
        const [hx, hy] = P(w.x + ax * a, w.z + az * a), [ex, ey] = P(w.x + ax * b, w.z + az * b), r = Math.hypot(ex - hx, ey - hy), a0 = Math.atan2(ey - hy, ex - hx);
        c.strokeStyle = 'rgba(215,219,222,0.45)'; c.lineWidth = 1; c.beginPath(); c.moveTo(hx, hy); c.arc(hx, hy, r, a0, a0 + Math.PI / 2); c.stroke();
      }
      c.strokeStyle = '#d7dbde'; c.lineWidth = wallPx;
    }
  }
}

function hitItem(wx, wz) {
  for (let i = state.items.length - 1; i >= 0; i--) {
    const d = state.items[i];
    const [fw, fd] = d.type === 'longtable' ? [d.len || 6, 1] : FOOTPRINT[d.type] || [1, 1];
    const sc = d.type === 'person' || d.type === 'lamp' ? 1 : d.scale || 1;
    const r = THREE.MathUtils.degToRad(d.rot || 0), dx = wx - d.x, dz = wz - d.z;
    const lx = dx * Math.cos(r) - dz * Math.sin(r), lz = dx * Math.sin(r) + dz * Math.cos(r);
    if (Math.abs(lx) < (fw * sc) / 2 + 0.2 && Math.abs(lz) < (fd * sc) / 2 + 0.2) return d;
  }
  return null;
}

let mdrag = null;
map.addEventListener('pointerdown', (e) => {
  map.setPointerCapture(e.pointerId);
  const r = map.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const [wx, wz] = m2w(px, py);
  if (Math.hypot(wx - cam.pos.x, wz - cam.pos.z) < 0.7) { mdrag = { mode: 'cam' }; return; }
  const d = hitItem(wx, wz);
  if (d) {
    selected = d.id; renderPanels();
    mdrag = e.shiftKey || e.button === 2 ? { mode: 'rot', d } : { mode: 'move', d, ox: wx - d.x, oz: wz - d.z };
  } else {
    mdrag = { mode: 'pan', px, py, cx: mv.cx, cz: mv.cz };
    if (selected) { selected = null; renderPanels(); }
  }
});
map.addEventListener('pointermove', (e) => {
  if (!mdrag) return;
  const r = map.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top;
  const [wx, wz] = m2w(px, py);
  if (mdrag.mode === 'pan') { mv.cx = mdrag.cx - (px - mdrag.px) / mv.s; mv.cz = mdrag.cz - (py - mdrag.py) / mv.s; }
  else if (mdrag.mode === 'move') { mdrag.d.x = +(wx - mdrag.ox).toFixed(2); mdrag.d.z = +(wz - mdrag.oz).toFixed(2); commit({ save: false, panel: false }); }
  else if (mdrag.mode === 'rot') { mdrag.d.rot = Math.round(THREE.MathUtils.radToDeg(Math.atan2(wx - mdrag.d.x, wz - mdrag.d.z))); commit({ save: false, panel: false }); }
  else if (mdrag.mode === 'cam') {
    target.pos.x = wx; target.pos.z = wz;
    net.send({ t: 'teleport', p: [wx, target.pos.y, wz] });
  }
});
map.addEventListener('pointerup', () => { if (mdrag && mdrag.mode !== 'pan') commit(); mdrag = null; });
map.addEventListener('contextmenu', (e) => e.preventDefault());
map.addEventListener('dblclick', (e) => {
  const r = map.getBoundingClientRect();
  const [wx, wz] = m2w(e.clientX - r.left, e.clientY - r.top);
  if (hitItem(wx, wz)) return;
  const rot = Math.round(THREE.MathUtils.radToDeg(Math.atan2(cam.pos.x - wx, cam.pos.z - wz)));
  const d = person(+wx.toFixed(2), +wz.toFixed(2), rot); state.items.push(d); selected = d.id; commit();
});
map.addEventListener('wheel', (e) => { e.preventDefault(); mv.s = THREE.MathUtils.clamp(mv.s * Math.exp(-e.deltaY * 0.0015), 3, 80); }, { passive: false });

// ---------- script lines ----------
let lastLine = null;
function currentLine(script, t) {
  if (!script?.length) return '';
  let cur = '';
  for (const l of script) if (t >= l.t) cur = l.text; else break;
  return cur;
}
function currentEntry(script, t) { let cur = null; for (const l of script || []) if (t >= l.t) cur = l; else break; return cur || {}; }
function renderScript() {
  const box = $('#scriptBox'); if (!box) return;
  const sc = state.script || [], t = stage.time();
  box.innerHTML = '';
  box.parentElement.style.display = sc.length ? '' : 'none';
  let curI = -1; sc.forEach((l, i) => { if (t >= l.t) curI = i; });
  sc.forEach((l, i) => box.append(el('div', { className: 'line' + (i === curI ? ' now' : '') }, el('b', { textContent: l.t.toFixed(0).padStart(2, '0') + 's' }), ' ' + l.text)));
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const live = now - phoneLast < 1500;
  if (live !== phoneLive) {
    phoneLive = live;
    if (!live) { const e = new THREE.Euler().setFromQuaternion(target.quat, 'YXZ'); fly.yaw = e.y; fly.pitch = e.x; }
    renderStatus(); renderPanels();
  }
  if (!phoneLive) updateFly(dt);
  updateCamMove();
  updateLive(dt);
  // gentle extra smoothing so network jitter never shows in the recording
  const a = 1 - Math.exp(-dt * 22);
  cam.pos.lerp(target.pos, a); cam.quat.slerp(target.quat, a); cam.focal += (target.focal - cam.focal) * a;
  stage.camera.position.copy(cam.pos); stage.camera.quaternion.copy(cam.quat); stage.setFocal(cam.focal);
  stage.update(); stage.render();
  if (rec) rec.path.push({ t: +((Date.now() - rec.since) / 1000).toFixed(3), p: cam.pos.toArray().map((v) => +v.toFixed(4)), q: cam.quat.toArray().map((v) => +v.toFixed(5)), f: +cam.focal.toFixed(2),
    ...(live.size ? { people: [...live.values()].map((e) => ({ id: e.id, x: +e.x.toFixed(3), z: +e.z.toFixed(3), yaw: +e.yaw.toFixed(3) })) } : {}) });
  drawMap();
  // script: the line that is playing now
  const line = currentLine(state.script, stage.time());
  if (line !== lastLine) { lastLine = line; $('#sub').innerHTML = ''; if (line) { const l = currentEntry(state.script, stage.time()); $('#sub').append(el('div', { textContent: l.line || l.text }), ...(l.cam ? [el('div', { className: 'cam', textContent: '🎥 ' + l.cam })] : [])); } $('#sub').style.display = line ? '' : 'none'; renderScript(); }
  $('#hudTL').textContent = `${Math.round(cam.focal)}mm · ${state.aspect} · ${ENVS[state.env]?.label || ''}`;
  $('#hudBL').textContent = `${phoneLive ? (poseSrc === 'arkit' ? 'ARKIT CAM' : 'PHONE CAM') : 'FREE CAM'} · h ${cam.pos.y.toFixed(2)}m · t ${stage.time().toFixed(1)}s${state.paused ? ' (paused)' : ''}`;
  const tr = $('#hudTR');
  if (rec) { const s = (Date.now() - rec.since) / 1000; tr.textContent = `● REC ${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; tr.className = 'hudTxt rec'; }
  else { tr.textContent = 'STBY'; tr.className = 'hudTxt'; }
  requestAnimationFrame(frame);
}

layout(); sizeMap(); renderPanels(); renderStatus(); renderRecBtn();
requestAnimationFrame(frame);

// console handle for debugging / scripting: __previs.state, __previs.commit()
window.__previs = { takes, DEMOS, get demoKey() { return state.demo; }, get state() { return state; }, commit, loadDemo, wideShot, goCam };
