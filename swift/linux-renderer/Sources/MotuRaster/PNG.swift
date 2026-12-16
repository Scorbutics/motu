@_implementationOnly import CMotuText
import Foundation

/// PNG files, 8-bit RGB, compressed with zlib.
public enum PNG {
    public static func encode(rgb: [UInt8], width: Int, height: Int) -> Data {
        // Each row starts with its filter: 1 (Sub) stores every byte as the difference to the pixel on
        // its left, which flat areas, most of a UI, compress to almost nothing.
        let stride = width * 3
        var raw = [UInt8](repeating: 0, count: (stride + 1) * height)
        rgb.withUnsafeBufferPointer { src in
            for y in 0..<height {
                let row = y * (stride + 1)
                raw[row] = 1
                for i in 0..<stride {
                    let left = i >= 3 ? src[y * stride + i - 3] : 0
                    raw[row + 1 + i] = src[y * stride + i] &- left
                }
            }
        }
        var size = compressBound(uLong(raw.count))
        var deflated = [UInt8](repeating: 0, count: Int(size))
        _ = compress2(&deflated, &size, raw, uLong(raw.count), 6)
        deflated.removeSubrange(Int(size)...)

        var png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        var header = Data()
        header.append(be32(width))
        header.append(be32(height))
        header.append(contentsOf: [8, 2, 0, 0, 0]) // 8 bits, RGB, deflate, filters per row, no interlace
        chunk("IHDR", header, into: &png)
        chunk("IDAT", Data(deflated), into: &png)
        chunk("IEND", Data(), into: &png)
        return png
    }

    private static func chunk(_ type: String, _ body: Data, into png: inout Data) {
        png.append(be32(body.count))
        var typed = Data(type.utf8)
        typed.append(body)
        png.append(typed)
        let crc = typed.withUnsafeBytes { crc32(0, $0.bindMemory(to: Bytef.self).baseAddress, uInt($0.count)) }
        png.append(be32(Int(crc)))
    }

    private static func be32(_ v: Int) -> Data {
        Data([UInt8(truncatingIfNeeded: v >> 24), UInt8(truncatingIfNeeded: v >> 16), UInt8(truncatingIfNeeded: v >> 8), UInt8(truncatingIfNeeded: v)])
    }
}
