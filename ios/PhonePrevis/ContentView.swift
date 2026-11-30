import SwiftUI

struct ContentView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.screen {
        case .home: HomeView()
        case .scan: RoomScanView()
        case .track: TrackView()
        }
    }
}

private struct HomeView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text("Phone Previs").font(.largeTitle.bold())
                VStack(alignment: .leading, spacing: 6) {
                    Text("Laptop address").font(.caption).foregroundStyle(.secondary)
                    HStack {
                        TextField("192.168.0.12:8080", text: $model.host)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .textFieldStyle(.roundedBorder)
                            .onSubmit(model.connect)
                        Button("Connect", action: model.connect).buttonStyle(.bordered)
                    }
                    Label(model.link.connected ? (model.link.desktops > 0 ? "Connected to the laptop" : "Connected, open the laptop page") : "Not connected",
                          systemImage: model.link.connected ? "checkmark.circle.fill" : "circle")
                        .font(.footnote).foregroundStyle(model.link.connected ? .green : .secondary)
                    Text("Shown on the laptop page under the QR code (\"iOS app: enter …\") and in the server log. Same Wi‑Fi.")
                        .font(.footnote).foregroundStyle(.secondary)
                }

                Button { model.startScan() } label: {
                    Label("Scan room", systemImage: "cube.transparent").frame(maxWidth: .infinity).padding(8)
                }
                .buttonStyle(.borderedProminent).disabled(!model.canScan)
                Text(model.canScan ? "Walk slowly around the room, pointing at walls and furniture. Tap Done; the room appears on the laptop. Then Track in this room."
                                   : "Room scanning needs an iPhone or iPad with LiDAR (Pro models).")
                    .font(.footnote).foregroundStyle(.secondary)

                Button { model.trackFree() } label: {
                    Label("Track camera", systemImage: "camera.viewfinder").frame(maxWidth: .infinity).padding(8)
                }
                .buttonStyle(.bordered).disabled(!model.canTrack)
                Text("ARKit tracking without a scan: walk to move the camera, no drift. Center points it back at the set.")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .padding(24)
            .frame(maxWidth: 560)
            .frame(maxWidth: .infinity)
        }
    }
}
