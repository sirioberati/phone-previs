import RoomPlan
import SwiftUI

/// Apple's RoomPlan scanner. Walk around the room; tap Done; the result goes to the laptop.
struct RoomScanView: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        ZStack(alignment: .top) {
            RoomCaptureContainer(model: model).ignoresSafeArea()
            HStack(spacing: 10) {
                Button("Cancel") { model.stopTracking() }
                    .buttonStyle(.bordered)
                Spacer()
                switch model.scanPhase {
                case .scanning:
                    Button("Done") { model.finishScan() }.buttonStyle(.borderedProminent)
                case .processing:
                    ProgressView().padding(.horizontal)
                case .done:
                    if !model.exportURLs.isEmpty {
                        ShareLink(items: model.exportURLs) { Label("Save", systemImage: "square.and.arrow.up") }
                            .buttonStyle(.bordered)
                    }
                    Button("Send again") { model.sendScan() }.buttonStyle(.bordered)
                    Button("Track in this room") { model.trackInScannedRoom() }.buttonStyle(.borderedProminent)
                case .failed(let message):
                    Text(message).font(.footnote).foregroundStyle(.red)
                }
            }
            .padding()
            .background(.ultraThinMaterial)
        }
    }
}

private struct RoomCaptureContainer: UIViewRepresentable {
    let model: AppModel

    func makeUIView(context: Context) -> RoomCaptureView {
        let view = RoomCaptureView(frame: .zero)
        view.delegate = context.coordinator
        view.captureSession.run(configuration: RoomCaptureSession.Configuration())
        model.captureView = view
        return view
    }

    func updateUIView(_ uiView: RoomCaptureView, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    @objc(PPRoomCaptureCoordinator)
    final class Coordinator: NSObject, RoomCaptureViewDelegate {
        let model: AppModel
        init(model: AppModel) { self.model = model; super.init() }

        // RoomCaptureViewDelegate inherits NSCoding; the coordinator is never archived.
        required init?(coder: NSCoder) { fatalError("not used") }
        func encode(with coder: NSCoder) {}

        func captureView(shouldPresent roomDataForProcessing: CapturedRoomData, error: Error?) -> Bool { true }

        func captureView(didPresent processedResult: CapturedRoom, error: Error?) {
            let model = model
            Task { @MainActor in model.scanFinished(processedResult, error: error) }
        }
    }
}
