<p align="center">
  <a href="https://tein.ai"><img src="docs/branding/tein-ai-banner.svg" alt="TEIN AI: Open-source AI workflows" width="960"></a>
</p>

<h1 align="center">Phone Previs</h1>
<p align="center"><strong>Your phone is the camera. Block the scene in 3D, shoot it handheld, and render it for real with Seedance 2.5 or MAGIC-2 on Tein.</strong></p>
<p align="center">A three.js set with mannequins on the laptop, your iPhone as a tracked virtual camera, and one button that sends the take to Tein as a blockout: same camera moves, same blocking, real people and place.<br><strong>Seedance 2.5 from $0.0719/s · official MAGIC-2 API from $0.00109/frame.</strong></p>
<p align="center"><a href="https://tein.ai"><strong>Get started on TEIN AI →</strong></a> · <a href="#run">Run it</a> · <a href="#render-with-tein-seedance-25--magic-2">Render with Tein</a> · <a href="#the-phone-camera">Phone layout</a> · <a href="#prices-on-tein-seedance-25--official-magic-2-api">Prices</a> · <a href="#use-tein-from-your-own-agent">Tein MCP</a> · <a href="LICENSE">MIT license</a></p>

<p align="center"><strong>Tein is live.</strong> Seedance 2.5, MAGIC-2 and more through one API key, plus more open-source AI filmmaking workflows.<br><a href="https://tein.ai"><strong>Sign up at tein.ai and get your API key →</strong></a><br><a href="https://www.skool.com/publicai"><strong>Join our free community →</strong></a></p>

**Left:** the previs blockout shot on the phone. **Right:** the same take rendered by Tein Seedance 2.5.

![Blockout next to the Seedance 2.5 render: the opening](docs/blockout-to-render-1.gif)
![Blockout next to the Seedance 2.5 render: the face-off](docs/blockout-to-render-2.gif)

<p align="center"><img src="docs/render.gif" alt="Seedance 2.5 render of the dinner-table scene as a Viking feast" width="560"></p>

The left side is a 28 s take shot on the phone in the built-in dinner-table demo; the right side is Tein Seedance 2.5 rendering that take as a Viking feast, with the dialogue written into the prompt.

![The laptop page with the Render with Tein panel](docs/director.jpg)

### The phone camera
Hold the phone sideways like a camera. The picture is the shot the laptop records.

![Phone camera layout](docs/phone.jpg)

- **Top left:** connection, lens and height, then the options: **Face the set**, **Sit down**, **Smoothing**, **Turn boost**, **Walk speed**, **Reset scene**.
- **Top middle:** lens buttons (18 wide → 85 tight). **?** (top right) explains every control.
- **Bottom left:** the WALK stick. **Bottom right:** UP / DOWN, the yellow ZOOM rocker and the red record button.
- **Bottom middle:** the script line for this moment and the orange cue buttons (here **▶ Take blue's seat**).

![The phone's built-in help](docs/phone-help.jpg)

## Run
```
npm install
npm start
```
- Laptop: http://localhost:8080
- Phone (same Wi‑Fi): scan the QR code on the laptop page. Accept the certificate warning once (Show Details → visit this website), then tap **Start camera**.
- Optional: `TEIN_API_KEY=… npm start` to use your Tein key without typing it in the page.

## Render with Tein (Seedance 2.5 · MAGIC-2)
1. Record a take (**● Record** on the laptop or the red button on the phone).
2. In **Render with Tein**, paste your Tein API key (tein.ai → Dashboard → API keys) and press **Save**. It stays in that browser's localStorage; or start the server with `TEIN_API_KEY`.
3. Pick the take and the model:
   - **Seedance 2.5**: the take goes in as a `blockout_fine` reference video, up to 30 s. **Draft 480p** is the cheapest and can be finalized to 1080p or 4K later on Tein; 720p and 1080p render the final straight away.
   - **MAGIC-2**: the take goes in as a reference video, up to 15 s at 720p or 30 s at 1080p.
4. Write the prompt, or press **Use scene script** for a template built from the loaded demo (cast by mannequin color, the script with timecodes). Say what the place is, who each mannequin is, what they say and how.
5. **Send to Tein**. The panel shows what Tein is holding for the job, polls it, and plays the result when it is done (with Download).

How it works: the page posts the take to the local server (`tein.js`), which uploads it to Tein and calls the model through the Tein MCP endpoint `https://mcp.tein.ai/mcp` with your key. WebM takes are converted to MP4 with `ffmpeg` if it is installed (Chrome and Safari record MP4 already). The `/api/tein/*` routes only answer requests from the computer the server runs on, so a phone on the Wi‑Fi can't spend your credits. Prices are on [tein.ai](https://tein.ai) (or ask the MCP's `get_pricing`).

## Prices on Tein (Seedance 2.5 · official MAGIC-2 API)
Tein's published prices, from the Tein price board (Sep 2026). **Starter** is what any account pays; **Scale** is the lowest tier. Check [tein.ai](https://tein.ai) or the MCP's `get_pricing` for today's numbers.

**Seedance 2.5**, per second of video

| Resolution | With your take as the reference video (this app) | Starter | Scale (lowest) | Text only, Starter → Scale |
|---|---|---|---|---|
| 480p draft | ✓ | **$0.0784** | **$0.0719** | $0.1304 → $0.1207 |
| 720p | ✓ | $0.1829 | $0.1619 | $0.3045 → $0.2612 |
| 1080p | ✓ | $0.4595 | $0.3905 | $0.7649 → $0.6501 |
| 4K | ✓ | $0.7505 | $0.6819 | $1.2159 → $1.0335 |

**MAGIC-2** (official API on Tein), per frame

| Resolution | Starter | Scale (lowest) |
|---|---|---|
| 720p · with reference video | **$0.00121** | **$0.00109** |
| 720p · text or image | $0.002 | $0.0018 |
| 1080p · text or image | $0.00547 | $0.00481 |
| 1080p · with reference video | $0.01094 | $0.00962 |

What a render costs: with a reference video, its seconds are billed as well as the output's. A 28 s Seedance 2.5 draft from a 28 s take was billed 56 s × $0.0719 = **$4.03** (the Viking feast above). Start with a 480p draft, then finalize only the take you keep to 1080p or 4K on Tein.

## Use Tein from your own agent
The same models are available to any MCP client (Claude, ChatGPT, Codex, Cursor):

```json
{
  "mcpServers": {
    "tein": {
      "type": "http",
      "url": "https://mcp.tein.ai/mcp",
      "headers": { "Authorization": "Bearer YOUR_TEIN_API_KEY" }
    }
  }
}
```

Tools used here: `upload_asset` (file → signed link), `seedance-2-5` and `magi-2` (generate), `get_generation_status` (poll), `get_balance`. The REST API lives at `https://api.tein.ai`; see the docs on [tein.ai](https://tein.ai).

## Phone controls
- **Aim:** turn and tilt the phone. **↔ Turn boost** (2×–5×, default 3×) pans the camera further than you turn, so you don't have to spin around. **🎯 Face the set** points the camera back at the set.
- **Move:** WALK stick. **Height:** UP / DOWN stick. **Zoom:** yellow rocker (push up to zoom in), pinch, or the lens buttons.
- **〰 Smoothing:** off / light / medium / strong. **🚶 Walk speed:** slow / normal / fast.
- **🪑 Sit down** sits the camera in the nearest chair (or takes a waiting seat cue). **↺ Reset scene** restarts the scene from the top on the laptop.
- **Orange buttons:** scene cues. **Red button:** records on the laptop. **?** explains everything on the phone.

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

## License
MIT, see [LICENSE](LICENSE). Tein, Seedance and MAGIC-2 are used through your own Tein account and its terms.
