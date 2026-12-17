import Foundation
import MotuRaster
#if canImport(MotuSkia)
import MotuSkia
#endif

/// What draws a settled frame's pixels. `MOTU_RENDER_BACKEND` picks it: `skia` (Skia, when the build
/// has it: MOTU_SKIA, see Package.swift) or `raster` (MotuRaster's own canvas). Skia by default when
/// built in. Both draw the same items through `Surface`.
enum Backend: String {
    case raster
    case skia

    static let current: Backend = {
        let asked = ProcessInfo.processInfo.environment["MOTU_RENDER_BACKEND"].flatMap(Backend.init(rawValue:))
        if asked == .skia, !hasSkia { Log.say("motu-linux: MOTU_RENDER_BACKEND=skia but this build has no Skia: drawing with MotuRaster") }
        return asked.map { $0 == .skia && !hasSkia ? .raster : $0 } ?? (hasSkia ? .skia : .raster)
    }()

    static var hasSkia: Bool {
        #if canImport(MotuSkia)
        true
        #else
        false
        #endif
    }

    #if canImport(MotuSkia)
    private static let typefaces = Typefaces()
    #endif

    /// A white surface of `width` × `height` device pixels, `scale` of them to a point.
    func surface(width: Int, height: Int, scale: Double) -> any Surface {
        #if canImport(MotuSkia)
        if self == .skia, let s = SkiaSurface(width: width, height: height, scale: scale, typefaces: Self.typefaces) { return s }
        #endif
        return Canvas(width: width, height: height, scale: scale)
    }
}
