import Foundation
import Observation

/// WebSocket link to the laptop's `server.js` (`ws://<host>/ws`).
/// Speaks the same JSON messages as `public/phone.js`, so the laptop page needs nothing new for poses.
@MainActor
@Observable
final class Link {
    private(set) var connected = false
    private(set) var desktops = 0
    @ObservationIgnored var onMessage: (([String: Any]) -> Void)?

    @ObservationIgnored private var task: URLSessionWebSocketTask?
    @ObservationIgnored private var host = ""
    @ObservationIgnored private var generation = 0
    @ObservationIgnored private var inFlight = 0

    func connect(to host: String) {
        let host = host.trimmingCharacters(in: .whitespaces)
        guard !host.isEmpty, let url = URL(string: "ws://\(host)/ws") else { return }
        self.host = host
        generation += 1
        task?.cancel(with: .goingAway, reason: nil)
        connected = false
        inFlight = 0
        let t = URLSession.shared.webSocketTask(with: url)
        task = t
        t.resume()
        send(["t": "hello", "role": "phone", "client": "ios"])
        send(["t": "need-state"])
        receive(t, generation)
    }

    /// `droppable` messages (poses, people) are skipped while the socket is backed up, so the stream never lags.
    func send(_ object: [String: Any], droppable: Bool = false) {
        guard let task else { return }
        if droppable && (inFlight > 3 || !connected) { return }
        guard let data = try? JSONSerialization.data(withJSONObject: object),
              let text = String(data: data, encoding: .utf8) else { return }
        inFlight += 1
        task.send(.string(text)) { [weak self] _ in
            Task { @MainActor in self?.inFlight = max(0, (self?.inFlight ?? 1) - 1) }
        }
    }

    private func receive(_ t: URLSessionWebSocketTask, _ gen: Int) {
        t.receive { [weak self] result in
            Task { @MainActor in
                guard let self, gen == self.generation else { return }
                switch result {
                case .success(let message):
                    self.connected = true
                    if case .string(let text) = message,
                       let data = text.data(using: .utf8),
                       let object = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
                        if object["t"] as? String == "peers" { self.desktops = object["desktops"] as? Int ?? 0 }
                        self.onMessage?(object)
                    }
                    self.receive(t, gen)
                case .failure:
                    self.connected = false
                    try? await Task.sleep(for: .seconds(1))
                    if gen == self.generation { self.connect(to: self.host) }
                }
            }
        }
    }
}
