// Ready-made scenes to rehearse with. Each one returns a full scene state plus where the camera starts.
// People use cues: `delay` (seconds before they start moving) and `once` (walk to the mark, then stop),
// or a `beats` timeline (stand, sit, walk, point, lean, slam, lookAt ...: see compileBeats in scene.js).
import { newId } from './scene.js';

const R2D = 180 / Math.PI;
const PAL = { red: '#e3261f', blue: '#1f5fe3', yellow: '#ffe600', green: '#1fa84a', orange: '#ff7a00', pink: '#d81fb5', cyan: '#00c8d7', grey: '#2f5662' };

// someone standing at (x, z), facing a point
const stand = (x, z, face, color, o = {}) => ({ id: newId(), type: 'person', x, z, rot: Math.round(Math.atan2(face[0] - x, face[1] - z) * R2D), anim: 'idle', path: 0, loop: false, color, scale: 1, phase: Math.random() * 3, ...o });
// someone moving from A to B (walk or run), starting at `delay` s, stopping at B when `once`
const move = (from, to, color, { anim = 'walk', delay = 0, once = true, ...o } = {}) => {
  const dx = to[0] - from[0], dz = to[1] - from[1];
  return { id: newId(), type: 'person', x: from[0], z: from[1], rot: Math.round(Math.atan2(dx, dz) * R2D), anim, path: +Math.hypot(dx, dz).toFixed(2), loop: false, once, delay, color, scale: 1, phase: Math.random() * 3, ...o };
};
const prop = (type, x, z, rot = 0, o = {}) => ({ id: newId(), type, x, z, rot, scale: 1, color: type === 'lamp' ? '#ffc58a' : '#b9c0c5', ...o });
// camera at p looking at target t (yaw/pitch in the desktop fly-cam convention)
const camAt = (p, t, f) => {
  const dx = t[0] - p[0], dy = t[1] - p[1], dz = t[2] - p[2];
  return { p, f, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
};
const base = (env, fog = 1) => ({ env, fog, aspect: '16:9', t0: Date.now(), pauseT: 0, paused: false });

// chair (+ seated person) at (x, z), turned to face a point
const towards = (x, z, t) => Math.round(Math.atan2(t[0] - x, t[1] - z) * R2D);

// ---- "Who talked?": the dinner-table argument (demo key: takeSeat) ----
// The table runs along x from -0.6 to 4.4 (z -4 .. -3). Blue at the near head, orange beside her on the camera side,
// red / yellow / green / pink at the far end with their chairs turned to look down the table.
const SEATS = {
  blue: [-1.15, -3.5], orange: [0.6, -2.7],
  red: [3.7, -2.7], yellow: [4.95, -3.22], green: [4.95, -3.78], pink: [3.7, -4.3],
};
// who the table is looking at, and from when: [t, who, people who do NOT turn]. Each listener follows with their own lag.
const FOCUS = [
  [3.2, 'blue'], [10.1, 'red'], [13.7, 'pink'], [19.2, 'red', ['pink']], [21.3, 'green', ['red', 'pink']],
  [24.7, 'pink'], [28.3, 'red', ['pink']], [33.2, 'yellow', ['pink']], [35.2, 'red', ['yellow']],
  [40.2, 'green'], [49.3, 'orange'],
];
const eyes = (me, lag) => FOCUS.filter(([, w, not]) => w !== me && !not?.includes(me)).map(([t, who]) => ({ t: +(t + lag).toFixed(2), do: 'lookAt', who }));
// Nobody stands on a chair's own spot: getting up is a step forward out of the seat (RISE m, feet stay where they were),
// and sitting down starts from that same spot in front of the chair (`at` = the chair).
const RISE = 0.32;
// after the scripted beats run out the table stays alive: small glances, on each person's own rhythm
const glances = (list) => list.map(([t, who]) => ({ t, do: 'lookAt', who, dur: 0.7 }));
// Loose things on the table (world x, z) that get handled: see `things` in the beats doc (scene.js).
// Table side per seat: blue's right hand, orange's left, red's right, pink's left. Yellow and green sit back from the end.
const SPOT = {
  glassBlue: [-0.45, -3.1], glassOrange: [0.85, -3.12], glassPink: [3.92, -3.85], glassGreen: [4.05, -3.55],
  plateRed: [3.7, -3.2], plateRedShoved: [3.3, -3.5],
};
const sip = (t, what, hand, dur = 1.2, back = SPOT[what]) => [   // pick it up, drink, set it back down
  { t, do: 'pick', what, hand }, { t: t + 0.7, do: 'drink', hand, dur }, { t: +(t + dur + 1.5).toFixed(2), do: 'place', what, to: back, hand },
];
const BEATS = {
  // the boss: says one line on her feet, sits, and watches it burn
  blue: [
    // opens with her glass in her hand: sets it down, then both hands on the table for the line
    { t: -3, do: 'pick', what: 'glassBlue', hand: 'right' }, { t: 0.5, do: 'place', what: 'glassBlue', to: SPOT.glassBlue, hand: 'right', bend: 0.45 },
    { t: 1.2, do: 'lean', reach: 0.5, w: 0.24, bend: 0.38, dur: 4.6 }, { t: 0.2, do: 'lookAt', who: 'red' }, { t: 1.7, do: 'lookAt', who: 'pink' }, { t: 2.8, do: 'lookAt', who: 'green' },
    { t: 6.0, do: 'sit', face: 90, at: SEATS.blue },
    // she sits back and lets them fight: arms folded through the worst of it, in again for the look with orange
    { t: 9.0, do: 'lap', bend: -0.3 }, { t: 24.9, do: 'cross' }, { t: 44.6, do: 'lap', bend: 0.3 }, { t: 50.2, do: 'lap', bend: -0.25 },
    ...eyes('blue', 0.35), { t: 45.2, do: 'lookAt', who: 'orange' }, { t: 47.5, do: 'lookAt', who: 'green' },
    ...glances([[59.6, 'red'], [62.2, 'orange'], [65.0, 'pink'], [67.6, 'orange'], [71.0, 'green'], [74.0, 'orange']]),
  ],
  // her right hand: silent the whole fight, then gets up, walks down the table and turns it on blue
  orange: [
    { t: 0, do: 'lookAt', who: 'blue' }, { t: 6.4, do: 'lookAt', who: 'red' }, ...eyes('orange', 0.5).filter((b) => b.t > 7),
    { t: 45.0, do: 'lookAt', who: 'blue' },
    // she drinks while they tear each other apart
    ...sip(1.6, 'glassOrange', 'left', 1.1), ...sip(15.2, 'glassOrange', 'left', 1.3), ...sip(30.2, 'glassOrange', 'left'),
    { t: 37.0, do: 'tap', hand: 'left', w: 0.42, reach: -0.12, dur: 2.4 }, ...sip(45.4, 'glassOrange', 'left', 0.9),
    { t: 49.0, do: 'stand', dur: 1.3, step: RISE }, { t: 49.4, do: 'lookAt', who: 'green' },
    { t: 50.5, do: 'walk', to: [1.55, -2.18] }, { t: 51.17, do: 'walk', to: [2.1, -2.08], face: 180 },   // out past the corner of the empty chair, then in behind it
    { t: 52.5, do: 'lean', h: 1.03, reach: 0.37, w: 0.17, bend: 0.14 }, { t: 53.4, do: 'lookAt', who: 'red' }, { t: 54.3, do: 'lookAt', who: 'pink' },
    { t: 55.4, do: 'lookAt', who: 'blue' }, { t: 55.8, do: 'point', who: 'blue', hand: 'left', dur: 2.2 },
    { t: 58.6, do: 'lookAt', who: 'red' }, { t: 59.2, do: 'cross' }, { t: 60.4, do: 'lookAt', who: 'blue' },
    ...glances([[63.4, 'green'], [65.2, 'blue'], [68.6, 'red'], [70.4, 'blue'], [73.8, 'pink'], [75.4, 'blue']]),
  ],
  // hothead: first on his feet, accuses pink, paces, gets accused himself
  red: [
    { t: 0, do: 'lookAt', who: 'pink' }, { t: 0.3, do: 'talk', hand: 'right', dur: 2.6 }, ...eyes('red', 0.15),
    { t: 4.4, do: 'lap', bend: 0.3 }, { t: 8.2, do: 'shake', dur: 1.2 },
    { t: 9.2, do: 'slide', what: 'plateRed', to: SPOT.plateRedShoved, hand: 'right', dur: 0.25, bend: 0.5 },   // shoves his plate away, then he is up
    { t: 10.0, do: 'stand', fast: true, step: 0.4, face: -135 }, { t: 10.1, do: 'lookAt', who: 'blue' }, { t: 10.45, do: 'slam', hand: 'right' },
    { t: 13.3, do: 'turn', face: 180 }, { t: 13.5, do: 'point', who: 'pink', hand: 'right', dur: 3.6 },
    { t: 19.0, do: 'lean' }, { t: 19.1, do: 'lookAt', who: 'pink' },
    { t: 25.2, do: 'point', who: 'pink', hand: 'right', dur: 2.4 },
    { t: 28.0, do: 'walk', to: [3.1, -2.1] }, { t: 28.2, do: 'talk', dur: 4.6 }, { t: 28.3, do: 'lookAt', who: 'green' },
    { t: 28.6, do: 'walk', to: [4.3, -2.0] }, { t: 30.0, do: 'lookAt', who: null },
    { t: 30.6, do: 'walk', to: [3.1, -2.1], face: 'green' }, { t: 31.4, do: 'lookAt', who: 'green' },
    { t: 33.5, do: 'turn', face: 'yellow' }, { t: 33.6, do: 'lookAt', who: 'yellow' },
    { t: 36.0, do: 'walk', to: [3.3, -2.76], speed: 2, face: 180 }, { t: 36.75, do: 'slam', hand: 'left', then: 'lean' }, { t: 37.9, do: 'point', who: 'yellow', hand: 'right', dur: 2 },
    { t: 40.7, do: 'rest' },
    { t: 43.4, do: 'sit', face: SEATS.blue, at: SEATS.red },
    { t: 46.6, do: 'tap', hand: 'right', w: 0.45, reach: 0.1, dur: 2.6 }, { t: 52.0, do: 'lap', bend: 0.3 }, { t: 57.0, do: 'lap', bend: -0.25 },
    { t: 62.0, do: 'lap', bend: 0.15 }, { t: 67.0, do: 'lap', bend: -0.2 },   // (nothing table-bound after 57 s: he may be on his feet for the push-in)
    { t: 57.4, do: 'lookAt', who: 'pink' },
    ...glances([[60.2, 'orange'], [62.4, 'blue'], [64.8, 'yellow'], [66.6, 'orange'], [69.8, 'blue'], [72.6, 'pink'], [74.6, 'blue']]), { t: 63.0, do: 'shake', dur: 1.1 },
    { t: 0.9, after: 'push', do: 'stand', dur: 1.5, step: 0.4 },
  ],
  // the accused: leans over the table into red's face, storms off to the far wall, comes back
  pink: [
    { t: 0, do: 'lookAt', who: 'red' }, { t: 1.2, do: 'nod', dur: 1.2 }, ...eyes('pink', 0.3),
    // glass in hand from the top; it goes down when blue speaks, and down hard when red points at her
    { t: -3, do: 'pick', what: 'glassPink', hand: 'left' }, { t: 2.0, do: 'drink', hand: 'left', dur: 1.1 }, { t: 3.7, do: 'place', what: 'glassPink', to: SPOT.glassPink, hand: 'left' },
    { t: 7.6, do: 'lap', bend: -0.25 }, { t: 11.2, do: 'pick', what: 'glassPink', hand: 'left' }, { t: 11.9, do: 'drink', hand: 'left', dur: 1.2 }, { t: 13.8, do: 'place', what: 'glassPink', to: SPOT.glassPink, hand: 'left', dur: 0.6 },
    { t: 14.3, do: 'shake', dur: 1.5 }, { t: 14.0, do: 'lookAt', who: 'red' },
    { t: 17.0, do: 'stand', fast: true, step: 0.5, face: 0 }, { t: 17.5, do: 'lean' },
    { t: 24.5, do: 'rest' }, { t: 24.6, do: 'walk', to: [3.0, -5.85], speed: 1.9 }, { t: 24.7, do: 'lookAt', who: null }, { t: 25.9, do: 'cross' },
    { t: 33.6, do: 'turn', face: 'yellow', dur: 0.8 }, { t: 33.8, do: 'lookAt', who: 'yellow' }, { t: 35.5, do: 'lookAt', who: 'red' },
    { t: 42.6, do: 'rest' }, { t: 42.8, do: 'walk', to: [3.33, -4.24] }, { t: 44.2, do: 'sit', face: SEATS.blue, at: SEATS.pink },
    ...sip(50.2, 'glassPink', 'left'), { t: 56.5, do: 'lap', bend: 0.3 }, { t: 60.5, do: 'lap', bend: -0.2 }, { t: 66.0, do: 'lap', bend: 0.2 },
    { t: 57.6, do: 'lookAt', who: 'red' },
    ...glances([[59.4, 'orange'], [61.6, 'blue'], [64.0, 'green'], [66.2, 'blue'], [69.0, 'orange'], [71.4, 'red'], [73.6, 'blue']]),
    { t: 1.5, after: 'push', do: 'stand', dur: 1.5, step: 0.38 },
  ],
  // the witness: arms crossed, then stands and points at red
  yellow: [
    { t: 0, do: 'lookAt', who: 'green' }, ...eyes('yellow', 0.25),
    { t: 4.0, do: 'lap', bend: 0.35 }, { t: 7.0, do: 'shake', dur: 1.4 }, { t: 8.4, do: 'lap', bend: -0.3 }, { t: 13.9, do: 'lap', bend: 0.3 }, { t: 22.0, do: 'cross', dur: 10.6 }, { t: 31.6, do: 'shake', dur: 1.3 },
    { t: 33.0, do: 'stand', face: 'red', dur: 0.9, step: RISE }, { t: 33.3, do: 'lookAt', who: 'red' }, { t: 33.7, do: 'point', who: 'red', dur: 3.4 },
    { t: 37.6, do: 'talk', dur: 2.3 },
    { t: 42.4, do: 'sit', face: SEATS.blue, at: SEATS.yellow }, { t: 44.4, do: 'cross' }, { t: 51.5, do: 'lap', bend: 0.35 }, { t: 56.8, do: 'cross' }, { t: 64.0, do: 'lap', bend: -0.2 },
    { t: 58.0, do: 'lookAt', who: 'green' },
    ...glances([[60.0, 'orange'], [62.8, 'blue'], [65.6, 'red'], [67.8, 'orange'], [70.6, 'blue'], [73.0, 'green'], [75.0, 'blue']]), { t: 66.0, do: 'shake', dur: 1.2 },
  ],
  // the elder: tries to calm it, then ends it with both hands on the table
  green: [
    { t: 0, do: 'lookAt', who: 'yellow' }, { t: 1.0, do: 'nod', dur: 1.3 }, ...eyes('green', 0.4),
    { t: 4.2, do: 'lap', bend: 0.4 }, { t: 10.6, do: 'lap', bend: -0.2 }, { t: 14.5, do: 'lap', bend: 0.3 },
    { t: 21.0, do: 'stand', face: -72, step: RISE }, { t: 21.2, do: 'lookAt', who: 'red' }, { t: 21.7, do: 'calm', dur: 2.8 }, { t: 23.0, do: 'lookAt', who: 'pink' },
    { t: 26.5, do: 'lookAt', who: 'pink' },
    { t: 39.7, do: 'slam', hand: 'both', then: 'lean', reach: 0.5 }, { t: 40.3, do: 'lookAt', who: 'red' }, { t: 41.6, do: 'lookAt', who: 'pink' }, { t: 43.4, do: 'lookAt', who: 'yellow' },
    // order restored: he takes his glass, drinks, and sits down with it
    { t: 43.9, do: 'pick', what: 'glassGreen', hand: 'left', bend: 0.75 }, { t: 44.7, do: 'drink', hand: 'left', dur: 1.1 }, { t: 46.2, do: 'sit', face: SEATS.blue, at: SEATS.green },
    { t: 50.4, do: 'drink', hand: 'left', dur: 1.2 }, { t: 62.6, do: 'drink', hand: 'left', dur: 1.2 }, { t: 70.0, do: 'drink', hand: 'left', dur: 1.2 },
    { t: 58.2, do: 'lookAt', who: 'yellow' },
    ...glances([[59.8, 'orange'], [61.4, 'blue'], [64.4, 'pink'], [66.8, 'blue'], [69.4, 'red'], [71.8, 'orange'], [74.2, 'blue']]), { t: 61.6, do: 'nod', dur: 1.4 },
  ],
};
// The story, for the director: what happens, what they would be saying, and where the camera should be.
const L = (t, text, cam) => ({ t, text: `${text}  ▸ ${cam}`, line: text, cam });
const SCRIPT = [
  L(0, 'BLUE on her feet. She sets her glass down, hands on the table. The far end is still chatting.', '24 mm · standing at her end, blue alone in frame'),
  L(3, 'BLUE: “Somebody at this table talked to the police.” Every head turns.', '24 mm · hold on blue, let her sit (6 s)'),
  L(7.5, 'Silence. YELLOW shakes his head. RED shoves his plate away.', 'pan right down the table to the four, zoom to 35 mm'),
  L(10, 'RED is up, hand flat on the table: “Don’t look at me.”', '35 mm · red, over the empty chairs'),
  L(13.5, 'RED points across the table: “Ask HER where she was on Thursday.”', '35 mm · whip from red’s finger to pink'),
  L(17, 'PINK stands and leans over the table: “Say that again.” RED leans in to meet her.', '50 mm · the two of them nose to nose across the table'),
  L(21, 'GREEN rises, palms out: “Enough. Both of you.”', '35 mm · widen to hold green between them'),
  L(24.5, 'PINK shoves off and walks to the far wall, back to the room. RED, after her: “See that? You all see that?”', '35 mm · follow pink out, then back to red’s arm'),
  L(28, 'RED paces behind his chair: “Twenty years I’ve carried this family.”', '50 mm · stay on red, walk with him (he is on your side of the table)'),
  L(33, 'YELLOW stands and points: “It wasn’t her. I saw your car, Rocco.” PINK turns around.', '50 mm · yellow’s arm, then rack to red’s face'),
  L(36, 'RED strides back and slams the table: “You saw NOTHING.”', '35 mm · red and yellow, low angle from mid-table'),
  L(39.7, 'GREEN, both hands down on the table: “SIT. DOWN.”', '50 mm · green at the far head'),
  L(42.5, 'They sit, one by one. PINK walks back to her chair. GREEN drinks, and is the last one down.', '24 mm · back off toward blue’s end: you must be clear of the near side by 49 s'),
  L(45, 'BLUE and ORANGE share a look. ORANGE finishes her drink.', '35 mm · two-shot, blue and orange at the near end'),
  L(49, 'ORANGE stands, quietly: “You’re all asking the wrong question.” She walks down the table.', '35 mm · from behind blue’s chair, follow orange'),
  L(52.5, 'ORANGE, hands on the empty chair: “Who knew about Thursday? Who called this dinner?”', '35 mm · orange, the four soft behind her'),
  L(55.5, 'ORANGE points back up the table. At blue.', 'pan back to blue, alone again, then press ▶ Take blue’s seat'),
  L(58, 'Nobody speaks. The four trade looks.', '18 mm POV from blue’s chair, then press ▶ Push in on the four: they turn into the lens, red and pink rise'),
];

export const DEMOS = {
  takeSeat: {
    label: 'POV · who talked?',
    note: "A 60 s argument at a long dinner table, on the clock (the script runs under the picture). Open on blue at 24 mm from her end; at 7 s pan right to the four and cover the fight handheld, zooming for reactions (red, pink, green, yellow). Be back at blue's end by 49 s, when orange gets up and walks down the table. When orange points at blue (56 s), frame blue and press ▶ Take blue's seat: she vanishes and you are in her chair, 18 mm. Then press ▶ Push in on the four: the camera glides down the table, they turn into the lens, red and pink rise.",
    script: SCRIPT,
    build: () => {
      const T = { x: 1.9, z: -3.5, len: 5 };                 // the table: x -0.6 .. 4.4, z -4 .. -3
      const head = SEATS.blue;                                 // blue's seat at the near head
      const cols = { blue: PAL.blue, orange: PAL.orange, red: PAL.red, yellow: PAL.yellow, green: PAL.green, pink: PAL.pink };
      // a chair turned to face a point, with a named person in it who follows their beats
      const seat = (name, face, o = {}) => {
        const [x, z] = SEATS[name], rot = towards(x, z, face);
        return [prop('chair', x, z, rot), stand(x, z, face, cols[name], { name, seated: true, sitFace: rot, beats: BEATS[name], ...o })];
      };
      return {
        ...base('smoky', 1.1),
        // after the seat is taken: ▶ Push in on the four (camera glides down the table, the four turn into the lens)
        pushLabel: 'Push in on the four', pushStop: 2.6, pushZoom: 1.35, pushTime: 1.6,
        items: [
          // plates (table-local): blue, companion, two empty places, then the four
          prop('longtable', T.x, T.z, 0, {
            len: T.len, plates: [[-2.15, 0], [-1.3, 0.3], [0.2, 0.3], [0.2, -0.3], [2.25, 0.28], [2.25, -0.28], [1.8, -0.3]],
            // loose things people handle (red's plate is one of them), plus a little dressing
            things: [
              ...['glassBlue', 'glassOrange', 'glassPink', 'glassGreen'].map((name) => ({ name, kind: 'glass', at: SPOT[name] })),
              { name: 'plateRed', kind: 'plate', at: SPOT.plateRed },
              { name: 'glassRed', kind: 'glass', at: [3.97, -3.12] }, { name: 'glassYellow', kind: 'glass', at: [3.95, -3.3] }, { name: 'bottle', kind: 'bottle', at: [2.75, -3.8] },
            ],
          }),
          // near end: blue at the head, on her feet between her chair and the table for her line (sits at 6 s); her seat is the POV cue
          prop('chair', ...head, 90),
          stand(head[0] + RISE, head[1], [6, -3.5], cols.blue, { name: 'blue', beats: BEATS.blue, sitFace: 90, takeSeat: true, label: "Take blue's seat", povFocal: 18, povPitch: -0.12 }),
          // her companion on the camera side of the table
          ...seat('orange', [4.4, -3.5]),
          // two empty places mid-table (orange ends up standing behind the near one)
          prop('chair', 2.1, -2.7, 180), prop('chair', 2.1, -4.3, 0),
          // far end: four with their chairs turned to look down the table at blue; they turn into the lens on the push-in
          ...['red', 'yellow', 'green', 'pink'].flatMap((n, i) => seat(n, head, { looker: true, lookDelay: [0.25, 0, 0.12, 0.4][i] })),
          // the room
          prop('lamp', -2.2, -5.4, 0, { scale: 0.9 }), prop('lamp', 5.9, -1.5, 0, { scale: 0.9, color: '#ffd9a8' }), prop('lamp', 5.9, -5.5, 0, { scale: 0.6, color: '#9fc3ff' }),
          prop('wall', 2, -7, 0, { scale: 3 }), prop('wall', -3.4, -3.5, 90, { scale: 2 }), prop('wall', 7.4, -3.5, -90, { scale: 2 }),
          prop('pillar', -2.6, -1.2, 0, { scale: 0.8 }), prop('pillar', 6.7, -6.4, 0, { scale: 0.8 }),
        ],
      };
    },
    // standing on the near side, just off blue's end: blue alone in frame at 24 mm; the companion is beside the lens, the four are a pan right
    wide: camAt([-0.5, 1.45, -1.5], [-0.95, 1.1, -3.5], 24),
    cam: camAt([-0.5, 1.45, -1.5], [-0.95, 1.1, -3.5], 24),
    center: [1.9, -3.5],
  },
};
