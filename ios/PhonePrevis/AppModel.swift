import ARKit
import Observation
import RoomPlan
import SwiftUI
import Vision

enum Screen { case home, scan, track }
enum ScanPhase { case scanning, processing, done, failed(String) }

/// A person on the laptop set who is waiting for "action" (e.g. walk over and sit). Tapping it starts them.
struct Cue: Identifiable, Equatable { var id: String; var label: String }

/// Everything the app does: the link to the laptop, the RoomPlan scan, ARKit camera tracking and live people.
@MainActor
@Observable
final class AppModel {
    // MARK: state shown in the UI
    var screen: Screen = .home
    var host: String = UserDefaults.standard.string(forKey: "host") ?? "" {
        didSet { UserDefaults.standard.set(host, forKey: "host") }
    }
    let link = Link()
    var focal: Double = 35
    var recording = false
    var trackPeople = true
    var peopleCount = 0
    var trackingNote = ""
    var scanPhase: ScanPhase = .scanning
    var lastRoom: CapturedRoom?
    var exportURLs: [URL] = []
    var cues: [Cue] = []
    var seated = false
    @ObservationIgnored private var chairs: [(x: Float, z: Float, rot: Float)] = []
    @ObservationIgnored private var sitDrop: Float = 0
    @ObservationIgnored private var seatCueID: String?   // a seat waiting to be taken (Take blue's seat)
    private struct Push { var from, to: SIMD3<Float>; var f0, f1: Double; var start: Date; var dur: Double }
    @ObservationIgnored private var push: Push?   // scan space: how far the POV is lowered while seated

    // MARK: tracking internals
    @ObservationIgnored weak var captureView: RoomCaptureView?
    @ObservationIgnored private(set) var session: ARSession?
    @ObservationIgnored private var ownSession: ARSession?
    @ObservationIgnored private var loop: Task<Void, Never>?
    /// "scan": poses are in the RoomPlan scan's own world space, so the laptop lines them up with the room.
    /// "set": free tracking; poses are offset to the set like the web phone page (base + Center).
    @ObservationIgnored private(set) var space = "set"
    @ObservationIgnored private var floorY: Float?
    @ObservationIgnored private var base = SIMD3<Float>(0, 1.6, 7)
    @ObservationIgnored private var anchor = SIMD3<Float>(0, 0, 0)
    @ObservationIgnored private var yawOffset: Float = 0
    @ObservationIgnored private var needsCenter = true
    @ObservationIgnored private var lastPos = SIMD3<Float>(0, 0, 0)
    @ObservationIgnored private var lastQuat = simd_quatf(ix: 0, iy: 0, iz: 0, r: 1)
    @ObservationIgnored private let people = PeopleTracker()
    @ObservationIgnored private var detecting = false
    @ObservationIgnored private var lastDetect = Date.distantPast

    init() {
        link.onMessage = { [weak self] m in self?.handle(m) }
        if !host.isEmpty { link.connect(to: host) }
    }

    static let lenses: [Double] = [18, 24, 35, 50, 85]
    var canScan: Bool { RoomCaptureSession.isSupported }
    var canTrack: Bool { ARWorldTrackingConfiguration.isSupported }

    func connect() { link.connect(to: host) }

    // MARK: messages from the laptop
    private func handle(_ m: [String: Any]) {
        switch m["t"] as? String {
        case "rec": recording = m["on"] as? Bool ?? false
        case "state":
            let items = (m["state"] as? [String: Any])?["items"] as? [[String: Any]] ?? []
            let next = items.compactMap { d -> Cue? in
                guard d["type"] as? String == "person", let id = d["id"] as? String else { return nil }
                let waiting = d["takeSeat"] as? Bool == true ? d["hideAt"] == nil : d["hold"] as? Bool == true
                guard waiting else { return nil }
                return Cue(id: id, label: d["label"] as? String ?? "Go")
            }
            seatCueID = items.first { $0["takeSeat"] as? Bool == true && $0["hideAt"] == nil }?["id"] as? String
            let lookers = items.contains { $0["looker"] as? Bool == true }
            let seatPending = items.contains { $0["takeSeat"] as? Bool == true && $0["hideAt"] == nil }
            var withPush = next
            if lookers && !seatPending {
                withPush.append(Cue(id: "__push", label: (m["state"] as? [String: Any])?["pushLabel"] as? String ?? "Push in"))
            }
            if withPush != cues { cues = withPush }
            chairs = items.compactMap { d in
                guard d["type"] as? String == "chair", let x = d["x"] as? Double, let z = d["z"] as? Double else { return nil }
                return (Float(x), Float(z), Float(d["rot"] as? Double ?? 0))
            }
        case "lens": if let f = m["f"] as? Double { focal = f }
        case "push":
            // glide toward the four, fast then easing to a stop (free tracking moves the view; in a scanned room only the lens changes)
            guard let to = m["to"] as? [Double], to.count == 3 else { return }
            push = Push(from: outPosition(lastPos), to: SIMD3(Float(to[0]), Float(to[1]), Float(to[2])),
                        f0: focal, f1: m["f"] as? Double ?? focal, start: .now, dur: m["dur"] as? Double ?? 1.6)
        case "teleport":
            guard space == "set", let p = m["p"] as? [Double], p.count == 3 else { return }
            let recenter = m["recenter"] as? Bool ?? false
            base = SIMD3(Float(p[0]), recenter ? Float(p[1]) : outPosition(lastPos).y, Float(p[2]))
            anchor = lastPos
            // aim the way the laptop camera looks (yaw in the laptop's convention == our heading)
            if recenter { yawOffset = Float(m["yaw"] as? Double ?? 0) - heading(lastQuat) }
        default: break
        }
    }

    /// POV sit / stand. Free tracking: glide onto the nearest chair (within 2.5 m) at seated eye height, facing the way it faces.
    /// In a scanned room you can simply sit down for real; the button lowers the view the same way if you stay standing.
    func toggleSit() {
        // Sit takes blue's place when her seat is waiting: the laptop hides her and moves us into her chair
        if !seated, let id = seatCueID {
            link.send(["t": "go", "id": id])
            seated = true
            return
        }
        seated.toggle()
        let seatedEye: Float = 1.18, standingEye: Float = 1.6
        if space == "scan" { sitDrop = seated ? 0.42 : 0; return }
        let here = outPosition(lastPos)
        anchor = lastPos
        if seated, let c = chairs.min(by: { hypot($0.x - here.x, $0.z - here.z) < hypot($1.x - here.x, $1.z - here.z) }),
           hypot(c.x - here.x, c.z - here.z) < 2.5 {
            let r = c.rot * .pi / 180, fx = sin(r), fz = cos(r)
            base = SIMD3(c.x - fx * 0.08, seatedEye, c.z - fz * 0.08)
            yawOffset = atan2(-fx, -fz) - heading(lastQuat)
        } else {
            base = SIMD3(here.x, seated ? seatedEye : standingEye, here.z)
        }
    }

    func go(_ cue: Cue) { link.send(["t": "go", "id": cue.id]) }

    func toggleRecord() { link.send(["t": "rec", "on": !recording]) }

    // MARK: scanning
    func startScan() {
        scanPhase = .scanning
        stopTracking()
        screen = .scan
    }

    func finishScan() {
        scanPhase = .processing
        // keep the AR session running so tracking can continue in the scan's coordinates
        captureView?.captureSession.stop(pauseARSession: false)
    }

    func scanFinished(_ room: CapturedRoom?, error: Error?) {
        guard let room else { scanPhase = .failed(error?.localizedDescription ?? "Scan failed"); return }
        lastRoom = room
        floorY = room.floors.first.map { $0.transform.columns.3.y }
            ?? room.walls.map { $0.transform.columns.3.y - $0.dimensions.y / 2 }.min()
        scanPhase = .done
        sendScan()
        exportFiles(room)
    }

    func sendScan() {
        guard let room = lastRoom else { return }
        do {
            let scan = try ScanFile(room: room, name: "Room \(Date.now.formatted(date: .omitted, time: .shortened))").jsonObject()
            link.send(["t": "scan", "scan": scan])
        } catch { trackingNote = "Could not encode the scan: \(error.localizedDescription)" }
    }

    private func exportFiles(_ room: CapturedRoom) {
        let dir = FileManager.default.temporaryDirectory
        let usdz = dir.appending(path: "room-scan.usdz"), json = dir.appending(path: "room-scan.json")
        var urls: [URL] = []
        if (try? room.export(to: usdz)) != nil { urls.append(usdz) }
        if let data = try? JSONEncoder().encode(ScanFile(room: room, name: "Room scan")), (try? data.write(to: json)) != nil { urls.append(json) }
        exportURLs = urls
    }

    // MARK: tracking
    /// Track inside the room just scanned (same ARSession as RoomPlan, so the camera lines up with the walls).
    func trackInScannedRoom() {
        guard let s = captureView?.captureSession.arSession else { return trackFree() }
        session = s
        space = "scan"
        startLoop()
        screen = .track
    }

    /// Free ARKit tracking with no scan: 6DoF, no drift, placed in the set like the web phone page.
    func trackFree() {
        let s = ownSession ?? ARSession()
        ownSession = s
        let config = ARWorldTrackingConfiguration()
        config.worldAlignment = .gravity
        config.planeDetection = [.horizontal]   // floor planes, used to place people
        s.run(config, options: [.resetTracking, .removeExistingAnchors])
        session = s
        space = "set"
        floorY = nil
        needsCenter = true
        base = SIMD3(0, 1.6, 7)
        startLoop()
        screen = .track
    }

    func center() { needsCenter = true }

    func stopTracking() {
        loop?.cancel(); loop = nil
        ownSession?.pause()
        UIApplication.shared.isIdleTimerDisabled = false
        screen = .home
    }

    private func startLoop() {
        loop?.cancel()
        UIApplication.shared.isIdleTimerDisabled = true
        loop = Task { [weak self] in
            while !Task.isCancelled {
                self?.tick()
                try? await Task.sleep(for: .milliseconds(16))
            }
        }
    }

    private func tick() {
        guard let session, let frame = session.currentFrame else { return }
        trackingNote = Self.describe(frame.camera.trackingState)
        let orientation = Self.interfaceOrientation
        let camToWorld = frame.camera.viewMatrix(for: orientation).inverse
        let c = camToWorld.columns
        let pos = SIMD3(c.3.x, c.3.y, c.3.z)
        let quat = simd_quatf(simd_float3x3(SIMD3(c.0.x, c.0.y, c.0.z), SIMD3(c.1.x, c.1.y, c.1.z), SIMD3(c.2.x, c.2.y, c.2.z))).normalized
        if space == "set" && needsCenter {
            let current = outPosition(lastPos)
            base = lastPos == .zero ? base : current
            anchor = pos
            yawOffset = -heading(quat)
            needsCenter = false
        }
        lastPos = pos; lastQuat = quat
        if let pu = push {
            let u = min(1, Date.now.timeIntervalSince(pu.start) / pu.dur), e = 1 - pow(1 - u, 4)
            focal = pu.f0 + (pu.f1 - pu.f0) * e
            if space == "set" { anchor = pos; base = pu.from + (pu.to - pu.from) * Float(e) }
            if u >= 1 { push = nil }
        }
        let p = space == "scan" ? pos - SIMD3(0, sitDrop, 0) : outPosition(pos)
        let q = space == "scan" ? quat : simd_quatf(angle: yawOffset, axis: SIMD3(0, 1, 0)) * quat
        link.send(["t": "pose", "src": "arkit", "space": space,
                   "p": [p.x, p.y, p.z].map { Double($0) },
                   "q": [q.vector.x, q.vector.y, q.vector.z, q.vector.w].map { Double($0) },
                   "f": focal], droppable: true)
        if trackPeople, !detecting, Date.now.timeIntervalSince(lastDetect) > 0.1 { detectPeople(frame, orientation) }
        if !trackPeople && peopleCount > 0 { peopleCount = 0 }
    }

    /// set-space position: base + yaw-rotated offset from where Center was pressed
    private func outPosition(_ pos: SIMD3<Float>) -> SIMD3<Float> {
        base + simd_quatf(angle: yawOffset, axis: SIMD3(0, 1, 0)).act(pos - anchor)
    }

    private func heading(_ q: simd_quatf) -> Float {
        let f = q.act(SIMD3<Float>(0, 0, -1))
        return atan2(-f.x, -f.z)
    }

    // MARK: live people -> pills on the laptop
    private func detectPeople(_ frame: ARFrame, _ orientation: UIInterfaceOrientation) {
        detecting = true
        lastDetect = .now
        let buffer = frame.capturedImage
        let exif = Self.exif(orientation)
        Task {
            let boxes = await PeopleTracker.detect(buffer, orientation: exif)
            self.placePeople(boxes, exif: exif)
            self.detecting = false
        }
    }

    private func placePeople(_ boxes: [CGRect], exif: CGImagePropertyOrientation) {
        guard let session, let frame = session.currentFrame else { return }
        var hits: [SIMD3<Float>] = []
        for box in boxes {
            // feet = bottom centre of the box (Vision: normalized, origin bottom-left, in the upright image)
            let raw = Self.rawImagePoint(u: box.midX, v: 1 - box.minY, exif: exif)
            let query = frame.raycastQuery(from: raw, allowing: .estimatedPlane, alignment: .horizontal)
            var hit: SIMD3<Float>?
            if let r = session.raycast(query).first {
                let t = r.worldTransform.columns.3
                hit = SIMD3(t.x, t.y, t.z)
            }
            // in a scanned room we know the floor height: intersect the ray with it (works even with no plane yet)
            if let fy = floorY, hit == nil || abs(hit!.y - fy) > 0.25 {
                let d = query.direction, o = query.origin
                if d.y < -0.05 { let s = (fy - o.y) / d.y; if s > 0, s < 25 { hit = o + d * s } }
            }
            // ignore table tops etc.: feet must be well below the camera
            if let h = hit, lastPos.y - h.y > 0.4 { hits.append(h) }
        }
        let tracked = people.update(hits)
        peopleCount = tracked.count
        guard !tracked.isEmpty || people.hadPeople else { return }
        let list: [[String: Any]] = tracked.map { id, p in
            let o = space == "scan" ? p : outPosition(p)
            return ["id": id, "p": [o.x, o.y, o.z].map { Double($0) }]
        }
        link.send(["t": "people", "space": space, "people": list], droppable: true)
    }

    // MARK: helpers
    static var interfaceOrientation: UIInterfaceOrientation {
        (UIApplication.shared.connectedScenes.first as? UIWindowScene)?.interfaceOrientation ?? .landscapeRight
    }

    /// Orientation that turns the camera buffer (always landscape-right) upright for Vision.
    static func exif(_ o: UIInterfaceOrientation) -> CGImagePropertyOrientation {
        switch o {
        case .portrait: .right
        case .portraitUpsideDown: .left
        case .landscapeLeft: .down
        default: .up
        }
    }

    /// Upright-image point (top-left origin, normalized) -> raw camera-buffer point (top-left origin, normalized).
    static func rawImagePoint(u: CGFloat, v: CGFloat, exif: CGImagePropertyOrientation) -> CGPoint {
        switch exif {
        case .right: CGPoint(x: v, y: 1 - u)
        case .left: CGPoint(x: 1 - v, y: u)
        case .down: CGPoint(x: 1 - u, y: 1 - v)
        default: CGPoint(x: u, y: v)
        }
    }

    static func describe(_ s: ARCamera.TrackingState) -> String {
        switch s {
        case .normal: ""
        case .notAvailable: "Tracking not available"
        case .limited(.initializing): "Starting tracking… move the phone a little"
        case .limited(.excessiveMotion): "Slow down"
        case .limited(.insufficientFeatures): "Too little detail: point at something textured"
        case .limited(.relocalizing): "Relocalizing…"
        case .limited: "Tracking limited"
        }
    }
}

/// Gives each person a stable id across frames (nearest neighbour within 0.9 m), forgets them after 1 s.
final class PeopleTracker {
    private struct Person { var id: String; var p: SIMD3<Float>; var seen: Date }
    private var list: [Person] = []
    private var next = 1
    private(set) var hadPeople = false

    func update(_ hits: [SIMD3<Float>]) -> [(String, SIMD3<Float>)] {
        let now = Date.now
        var free = Array(list.indices)
        for h in hits {
            if let best = free.min(by: { simd_distance(list[$0].p, h) < simd_distance(list[$1].p, h) }),
               simd_distance(list[best].p, h) < 0.9 {
                list[best].p = h; list[best].seen = now
                free.removeAll { $0 == best }
            } else {
                list.append(Person(id: "p\(next)", p: h, seen: now)); next += 1
            }
        }
        list.removeAll { now.timeIntervalSince($0.seen) > 1 }
        let out = list.filter { now.timeIntervalSince($0.seen) < 0.3 }.map { ($0.id, $0.p) }
        hadPeople = !out.isEmpty
        return out
    }

    /// Vision person boxes, run off the main thread.
    static func detect(_ buffer: CVPixelBuffer, orientation: CGImagePropertyOrientation) async -> [CGRect] {
        await withCheckedContinuation { cont in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNDetectHumanRectanglesRequest()
                request.upperBodyOnly = false
                let handler = VNImageRequestHandler(cvPixelBuffer: buffer, orientation: orientation)
                try? handler.perform([request])
                let boxes = (request.results ?? []).filter { $0.confidence > 0.5 }.map(\.boundingBox)
                cont.resume(returning: boxes)
            }
        }
    }
}
