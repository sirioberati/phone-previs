# Phone Previs

Use your phone as a virtual camera on a three.js set with mannequins and props. The laptop records the shot.

## Run
```
npm install
npm start
```
- Laptop: http://localhost:8080
- Phone (same Wi‑Fi): scan the QR code on the laptop page. Accept the certificate warning once (Show Details → visit this website), then tap **Start camera**.

## Phone controls
- **Aim:** turn and tilt the phone. **⟲ Center** points the camera back at the set.
- **Move:** left stick. **Height:** middle stick. **Zoom:** yellow rocker (push up to zoom in), pinch, or the lens buttons.
- **Stab:** off / light / med / heavy smoothing. **Speed:** slow / walk / run.
- **REC:** records on the laptop.

## Laptop
- **Top-view map:** drag to move things, shift-drag to rotate, double-click to drop a person, drag the camera triangle to reposition the phone.
- **People:** idle / walk / run, path length, height, color.
- **Environment presets:** plus haze, aspect ratios, and lens presets.
- **Each take:** saves a video (mp4 in Chrome) and a `-camera.json` with the per-frame camera path.
- **No phone:** drag to look, WASD to move, Q/E for down/up, scroll to zoom.
- **Demo scenes:** *POV · take her seat*: blue sits down alone in frame; pan right to four people seated at a long table; pan back and press **▶ Take blue's seat** (laptop or phone): blue vanishes and the camera glides into her chair, seated. It opens on a wide master (the **Wide** button returns to it). After the seat is taken, **▶ Push in on the four** glides the camera down the table (fast, easing to a stop, the lens tightening a little) while the four turn their heads into the lens one after another.
- **Cues and acting:** select a person for **Nod / Shake head**, **Starts seated** (stands up on the cue), **At the mark: sit** (+ **Sit facing**), **Starts at** (seconds), **Waits for Go** and **▶ Go now**. Waiting cues show as orange buttons on the laptop *and* the phone (web page and iOS app). **Sit (POV)** on the laptop, and **🪑 Sit** on the phone, sit the camera itself in the nearest chair at seated eye height. People move on cues: select one to set **Starts at** (seconds into the take) and **Path: once, then stop** (walk to a mark and stay). Record restarts the action, so every take plays the same. Scenes live in `public/demos.js`.
- **Pills:** the **Pills** button (or the `P` key) draws every person as a bright striped capsule with a white dot on the side they face. It's faster to read for blocking. It shows on the phone preview too and records into takes.
- **Room scan:** a scan from the iOS app appears live (see below). **Import** also accepts a scan `.json` (the app's **Save** button, or `public/samples/sample-room-scan.json`). It builds walls with real door and window holes, a floor and furniture boxes, and draws them on the top-view map. Use **Move X / Move Z / Turn** to place the room, **Ceiling** to close it, and **Camera to room** to jump inside it.
- **Live people:** people the iOS app sees show up as orange dots on the map and as pills in the set. They face the way they walk (or the camera when they stand still). Their positions are saved per frame in the take's `-camera.json` (`people`).

## iOS app (ARKit + RoomPlan): `ios/`
A small native app that does what a web page can't:
- **Scan room:** Apple RoomPlan with the LiDAR. Walk around, tap **Done**, and the room appears on the laptop. **Save** exports it as `.usdz` + `.json`.
- **Track in this room:** keeps the same AR session, so the camera on the laptop lines up with the scanned walls. Real 6DoF: walk to move. No yaw drift.
- **Track camera:** ARKit tracking without a scan, placed in the set like the web page (**Center** points it back at the set; dragging the camera on the laptop map moves it).
- **People:** finds people in the camera image (Apple Vision) and places their feet on the floor (ARKit raycast, or the scanned floor). On the laptop they become live pills.
- Lens buttons, zoom slider and **REC** work like the web page. The laptop needs no extra setup.

### Put it on your iPhone (once)
1. Install **Xcode** from the Mac App Store (free). Open it once and let it install its components.
2. Open `ios/PhonePrevis.xcodeproj`.
3. Click the **PhonePrevis** target → **Signing & Capabilities** → **Team**: pick your Apple ID (*Add an Account…* if none). Change **Bundle Identifier** to something unique, e.g. `com.yourname.phoneprevis`.
4. Plug in the iPhone and unlock it. Pick it at the top of Xcode and press **Run (⌘R)**.
   - First time: on the iPhone, turn on **Settings → Privacy & Security → Developer Mode** (it restarts), then **Settings → General → VPN & Device Management** → trust your developer profile.
   - With a free Apple ID the app works for 7 days; press Run again to renew it.
5. In the app, type the laptop address shown on the laptop page under the QR code (`iOS app: enter 192.168.x.x:8080`), tap **Connect**, allow Local Network and Camera.

Needs iOS 17+. **Scan room** needs a LiDAR iPhone/iPad (Pro models). Tracking and People work on any ARKit iPhone.

### What hasn't been tested
This Mac has no Xcode, so the app hasn't been compiled or run yet. The Swift parses cleanly, but it hasn't been type-checked against the iOS SDK. RoomPlan, LiDAR and ARKit only run on a real device. If Xcode shows an error, paste it to Claude. The laptop side was tested with simulated messages (scan, ARKit poses, people).

### Scan format (`previs-scan` v1)
```json
{ "format": "previs-scan", "version": 1, "name": "…",
  "walls":   [{ "category": "wall",   "dimensions": [w, h, 0], "transform": [16 floats, column-major] }],
  "doors": […], "windows": […], "openings": […],
  "objects": [{ "category": "table", "dimensions": [w, h, d], "transform": […] }],
  "floors":  [{ "category": "floor", "dimensions": […], "transform": […], "polygonCorners": [[x, y, z], …] }] }
```
Meters in ARKit world space, y up, transforms at each part's centre. `node scripts/make-sample-scan.mjs` regenerates the sample.

### Messages (phone → laptop over `/ws`)
`{t:'pose', p:[x,y,z], q:[x,y,z,w], f, src:'arkit', space:'set'|'scan'}` · `{t:'scan', scan:{…}}` · `{t:'people', space, people:[{id, p:[x,y,z]}]}`. With `space:'scan'`, the laptop places poses and people with the room's Move/Turn.
