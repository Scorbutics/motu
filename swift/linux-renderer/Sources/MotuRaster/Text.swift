@_implementationOnly import CMotuText
import Foundation

/// The font files text is drawn from: the ones the engine measured with, found the same way
/// (OpenSwiftUI's PlatformFontFace): `OPENSWIFTUI_FONT` (`OPENSWIFTUI_FONT_ITALIC` for italics), else
/// the first of the engine's search paths that exists. A variable font is set to each run's weight.
public final class FontSource {
    public static let searchPaths = [
        "/usr/share/fonts/truetype/inter/InterVariable.ttf",
        "/usr/share/fonts/opentype/inter/InterVariable.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ]

    private var library: FT_Library?
    private var faces: [String: Face] = [:]
    private let environment: [String: String]

    public init(environment: [String: String] = ProcessInfo.processInfo.environment) {
        self.environment = environment
        FT_Init_FreeType(&library)
    }

    deinit {
        faces.removeAll()
        if let library { FT_Done_FreeType(library) }
    }

    /// The file regular (or italic) text is drawn from, or nil when there is none.
    public func path(italic: Bool) -> String? {
        if italic, let p = environment["OPENSWIFTUI_FONT_ITALIC"], !p.isEmpty { return p }
        if let p = environment["OPENSWIFTUI_FONT"], !p.isEmpty { return p }
        return Self.searchPaths.first { FileManager.default.fileExists(atPath: $0) }
    }

    func face(weight: Double, italic: Bool, file: String? = nil) -> Face? {
        guard let library, let path = file ?? path(italic: italic) else { return nil }
        let css = Self.cssWeight(weight)
        let key = "\(path)#\(css)"
        if let face = faces[key] { return face }
        guard let face = Face(library: library, path: path, cssWeight: css) else { return nil }
        faces[key] = face
        return face
    }

    /// A run shaped where `Canvas.text` draws it: the font file and weight, the size in device pixels
    /// and each glyph's origin in device pixels. Nil when there is no font to draw it from.
    public func shape(_ run: TextRun, scale: Double) -> (path: String, cssWeight: Double, size: Double, glyphs: [(id: UInt32, x: Int, y: Int)])? {
        guard !run.text.isEmpty, let path = run.file ?? path(italic: run.italic),
              let face = face(weight: run.weight, italic: run.italic, file: run.file) else { return nil }
        let size = run.pointSize * scale
        return (path, Self.cssWeight(run.weight), size, face.shape(run.text, size: size, x: run.x * scale, baseline: run.baseline * scale))
    }

    /// CSS weight (100…900) for a `Font.Weight` value: the engine's own mapping, so text is drawn at
    /// the weight it was measured at.
    public static func cssWeight(_ weight: Double) -> Double {
        let stops: [(Double, Double)] = [
            (-0.8, 100), (-0.6, 200), (-0.4, 300), (0, 400), (0.23, 500),
            (0.3, 600), (0.4, 700), (0.56, 800), (0.62, 900),
        ]
        if weight <= stops[0].0 { return stops[0].1 }
        for (lower, upper) in zip(stops, stops.dropFirst()) where weight <= upper.0 {
            let t = (weight - lower.0) / (upper.0 - lower.0)
            return lower.1 + t * (upper.1 - lower.1)
        }
        return stops[stops.count - 1].1
    }
}

/// One font file at one weight: HarfBuzz shapes with the font's own (unhinted) advances, as the
/// engine measured; FreeType draws each glyph's outline on the device-pixel grid.
final class Face {
    private let face: FT_Face
    private let font: OpaquePointer

    init?(library: FT_Library, path: String, cssWeight: Double) {
        var face: FT_Face?
        guard FT_New_Face(library, path, 0, &face) == 0, let face else { return nil }
        self.face = face
        // The weight axis, when the font is variable; a static font keeps its one weight.
        var master: UnsafeMutablePointer<FT_MM_Var>?
        if FT_Get_MM_Var(face, &master) == 0, let master {
            let count = Int(master.pointee.num_axis)
            var coords = [FT_Fixed](repeating: 0, count: count)
            for i in 0..<count {
                let axis = master.pointee.axis[i]
                coords[i] = axis.tag == 0x7767_6874 ? FT_Fixed(cssWeight * 65536) : axis.def
            }
            FT_Set_Var_Design_Coordinates(face, FT_UInt(count), &coords)
            FT_Done_MM_Var(library, master)
        }
        guard let blob = hb_blob_create_from_file_or_fail(path) else { return nil }
        let hbFace = hb_face_create(blob, 0)
        hb_blob_destroy(blob)
        font = hb_font_create(hbFace)
        hb_face_destroy(hbFace)
        var variation = hb_variation_t(tag: 0x7767_6874, value: Float(cssWeight))
        hb_font_set_variations(font, &variation, 1)
    }

    deinit {
        hb_font_destroy(font)
        FT_Done_Face(face)
    }

    /// Shapes `text` at `size` pixels from (x, baseline), in pixels: each glyph and its origin on the
    /// device-pixel grid, as the oracle draws text (CoreText without subpixel positioning in the layer
    /// it draws text into): across, its exact position rounded down; down, its baseline rounded to the
    /// nearest pixel, a half one down.
    func shape(_ text: String, size: Double, x: Double, baseline: Double) -> [(id: UInt32, x: Int, y: Int)] {
        let scale = Int32((size * 64).rounded())
        hb_font_set_scale(font, scale, scale)
        let buffer = hb_buffer_create()
        defer { hb_buffer_destroy(buffer) }
        text.withCString { hb_buffer_add_utf8(buffer, $0, -1, 0, -1) }
        hb_buffer_guess_segment_properties(buffer)
        hb_shape(font, buffer, nil, 0)
        var count: UInt32 = 0
        guard let infos = hb_buffer_get_glyph_infos(buffer, &count),
              let positions = hb_buffer_get_glyph_positions(buffer, &count) else { return [] }
        // Pen in 26.6 fixed point: HarfBuzz's positions are in 1/64 pixel at this scale.
        var penX = Int((x * 64).rounded())
        var penY = Int((baseline * 64).rounded())
        var glyphs: [(id: UInt32, x: Int, y: Int)] = []
        glyphs.reserveCapacity(Int(count))
        for i in 0..<Int(count) {
            let gx = (penX + Int(positions[i].x_offset)) & ~63
            let gy = (penY - Int(positions[i].y_offset) + 32) & ~63
            penX += Int(positions[i].x_advance)
            penY -= Int(positions[i].y_advance)
            glyphs.append((infos[i].codepoint, gx >> 6, gy >> 6))
        }
        return glyphs
    }

    /// Shapes `text` at `size` pixels and hands every covered pixel to `plot` (x, y, coverage 0…1).
    /// The run starts at (x, baseline), in pixels.
    func draw(_ text: String, size: Double, x: Double, baseline: Double, plot: (Int, Int, Double) -> Void) {
        let glyphs = shape(text, size: size, x: x, baseline: baseline)
        FT_Set_Char_Size(face, 0, FT_F26Dot6((size * 64).rounded()), 72, 72)
        for glyph in glyphs {
            // No hinting (the engine measured unhinted advances); no embedded bitmaps.
            guard FT_Load_Glyph(face, glyph.id, Int32(1 << 1 | 1 << 3)) == 0 else { continue }
            let slot = face.pointee.glyph!
            guard slot.pointee.format == FT_GLYPH_FORMAT_OUTLINE else { continue }
            guard FT_Render_Glyph(slot, FT_RENDER_MODE_NORMAL) == 0 else { continue }
            let bitmap = slot.pointee.bitmap
            guard let buffer = bitmap.buffer else { continue }
            let left = glyph.x + Int(slot.pointee.bitmap_left)
            let top = glyph.y - Int(slot.pointee.bitmap_top)
            let pitch = Int(bitmap.pitch)
            for row in 0..<Int(bitmap.rows) {
                for col in 0..<Int(bitmap.width) {
                    let v = buffer[row * pitch + col]
                    if v > 0 { plot(left + col, top + row, Double(v) / 255) }
                }
            }
        }
    }
}
