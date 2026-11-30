import ARKit
import SceneKit
import SwiftUI

/// Camera operator screen: live camera feed, lens / zoom, REC. Poses stream to the laptop at 60 Hz.
struct TrackView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        ZStack {
            CameraFeed(session: model.session).ignoresSafeArea()
            VStack {
                HStack(spacing: 8) {
                    Button { model.stopTracking() } label: { Image(systemName: "chevron.left") }
                        .buttonStyle(.bordered)
                    Circle().fill(model.link.connected ? .green : .gray).frame(width: 9, height: 9)
                    Text(model.space == "scan" ? "ARKit · in scanned room" : "ARKit")
                        .font(.caption.monospaced())
                    if model.space == "set" {
                        Button("Center") { model.center() }.buttonStyle(.bordered)
                    }
                    Button(model.seated ? "Stand" : "Sit") { model.toggleSit() }
                        .buttonStyle(.bordered).tint(model.seated ? .teal : .gray)
                    Toggle(isOn: $model.trackPeople) { Text("People \(model.trackPeople ? "\(model.peopleCount)" : "")") }
                        .toggleStyle(.button)
                    Spacer()
                    ForEach(AppModel.lenses, id: \.self) { f in
                        Button("\(Int(f))") { model.focal = f }
                            .buttonStyle(.bordered)
                            .tint(abs(model.focal - f) < 0.5 ? .teal : .gray)
                    }
                }
                if !model.trackingNote.isEmpty {
                    Text(model.trackingNote).font(.footnote).padding(6).background(.black.opacity(0.5), in: .rect(cornerRadius: 6))
                }
                Spacer()
                if !model.cues.isEmpty {
                    HStack(spacing: 10) {
                        ForEach(model.cues) { cue in
                            Button { model.go(cue) } label: { Label(cue.label, systemImage: "play.fill").font(.headline) }
                                .buttonStyle(.borderedProminent).tint(.orange)
                        }
                    }
                }
                HStack(spacing: 16) {
                    Text("\(Int(model.focal))mm").font(.headline.monospaced()).frame(width: 70)
                    Slider(value: Binding(get: { log(model.focal) }, set: { model.focal = exp($0) }), in: log(12)...log(200))
                    Button(action: model.toggleRecord) {
                        Circle().fill(.red).frame(width: 58, height: 58)
                            .overlay { if model.recording { RoundedRectangle(cornerRadius: 4).fill(.white).frame(width: 20, height: 20) } }
                            .overlay(Circle().stroke(.white, lineWidth: 3))
                    }
                }
            }
            .padding()
        }
        .persistentSystemOverlays(.hidden)
        .statusBarHidden()
    }
}

/// Shows the camera image of whichever ARSession is driving the camera (ours, or RoomPlan's).
private struct CameraFeed: UIViewRepresentable {
    let session: ARSession?
    func makeUIView(context: Context) -> ARSCNView {
        let view = ARSCNView(frame: .zero)
        view.automaticallyUpdatesLighting = false
        view.scene = SCNScene()
        if let session { view.session = session }
        return view
    }
    func updateUIView(_ view: ARSCNView, context: Context) {
        if let session, view.session !== session { view.session = session }
    }
}
