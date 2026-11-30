import Foundation
import RoomPlan
import simd

/// The scan format the laptop reads (`normalizeScan` in public/scene.js).
/// Units are meters, in ARKit world space (y up). Transforms are 4x4, column-major, centre of the part.
struct ScanFile: Encodable {
    struct Part: Encodable {
        var category: String
        var dimensions: [Float]        // width, height, depth (depth is 0 for walls / doors / windows)
        var transform: [Float]         // 16 floats, column-major
        var polygonCorners: [[Float]]? // floors: outline in the part's local space
    }

    var format = "previs-scan"
    var version = 1
    var name: String
    var source = "roomplan"
    var walls: [Part]
    var doors: [Part]
    var windows: [Part]
    var openings: [Part]
    var objects: [Part]
    var floors: [Part]
}

extension ScanFile {
    init(room: CapturedRoom, name: String) {
        func flat(_ m: simd_float4x4) -> [Float] {
            [m.columns.0, m.columns.1, m.columns.2, m.columns.3].flatMap { [$0.x, $0.y, $0.z, $0.w] }
        }
        func surface(_ s: CapturedRoom.Surface, _ category: String) -> Part {
            Part(category: category,
                 dimensions: [s.dimensions.x, s.dimensions.y, s.dimensions.z],
                 transform: flat(s.transform),
                 polygonCorners: s.polygonCorners.isEmpty ? nil : s.polygonCorners.map { [$0.x, $0.y, $0.z] })
        }
        self.init(
            name: name,
            walls: room.walls.map { surface($0, "wall") },
            doors: room.doors.map { surface($0, "door") },
            windows: room.windows.map { surface($0, "window") },
            openings: room.openings.map { surface($0, "opening") },
            objects: room.objects.map {
                Part(category: String(describing: $0.category),
                     dimensions: [$0.dimensions.x, $0.dimensions.y, $0.dimensions.z],
                     transform: flat($0.transform),
                     polygonCorners: nil)
            },
            floors: room.floors.map { surface($0, "floor") }
        )
    }

    /// The scan as a JSON object, ready to embed in a WebSocket message.
    func jsonObject() throws -> [String: Any] {
        let data = try JSONEncoder().encode(self)
        guard let object = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw CocoaError(.coderInvalidValue)
        }
        return object
    }
}
