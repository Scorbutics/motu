// CommonCrypto's digests, computed (FIPS 180-4, RFC 1321). Its MACs, keys and ciphers: Ciphers.swift.
import Foundation

public typealias CC_LONG = UInt32
public let CC_MD5_DIGEST_LENGTH: Int32 = 16, CC_SHA1_DIGEST_LENGTH: Int32 = 20, CC_SHA256_DIGEST_LENGTH: Int32 = 32
public let CC_SHA224_DIGEST_LENGTH: Int32 = 28, CC_SHA384_DIGEST_LENGTH: Int32 = 48, CC_SHA512_DIGEST_LENGTH: Int32 = 64, CC_SHA256_BLOCK_BYTES: Int32 = 64, CC_SHA512_BLOCK_BYTES: Int32 = 128

private func give(_ digest: [UInt8], _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? { digest.enumerated().forEach { md?[$0.offset] = $0.element }; return md }
private func padded(_ data: UnsafeRawPointer?, _ len: CC_LONG, bigEndian: Bool) -> [UInt8] {
    var m = data.map { Array(UnsafeRawBufferPointer(start: $0, count: Int(len))) } ?? []
    m.append(0x80); while m.count % 64 != 56 { m.append(0) }
    let bits = UInt64(len) * 8
    m += (0..<8).map { UInt8(truncatingIfNeeded: bits >> UInt64(8 * (bigEndian ? 7 - $0 : $0))) }
    return m
}
private func word(_ m: [UInt8], _ i: Int) -> UInt32 { UInt32(m[i]) << 24 | UInt32(m[i + 1]) << 16 | UInt32(m[i + 2]) << 8 | UInt32(m[i + 3]) }
private func left(_ x: UInt32, _ n: UInt32) -> UInt32 { x << n | x >> (32 - n) }
private func right(_ x: UInt32, _ n: UInt32) -> UInt32 { x >> n | x << (32 - n) }

private let primes: [UInt32] = { var p: [UInt32] = []; var n: UInt32 = 2; while p.count < 64 { if !p.contains(where: { n % $0 == 0 }) { p.append(n) }; n += 1 }; return p }()
/// The first 32 bits of the fraction of a prime's cube root, exactly (integers: no rounding).
private let k256: [UInt32] = primes.map { p in
    // The largest r with r³ ≤ p·2⁹⁶, of which the low 32 bits are the fraction's.
    var low: UInt64 = 0, high: UInt64 = 1 << 36
    while high - low > 1 { let r = (low + high) / 2; let s = r.multipliedFullWidth(by: r); // r² = s
        // r³ against p·2⁹⁶, by 2⁶⁴ parts.
        let a = s.low.multipliedFullWidth(by: r), b = s.high * r + a.high
        if b < UInt64(p) << 32 { low = r } else { high = r } }
    return UInt32(truncatingIfNeeded: low)
}

@discardableResult public func CC_SHA256(_ data: UnsafeRawPointer?, _ len: CC_LONG, _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? {
    var h: [UInt32] = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]
    let m = padded(data, len, bigEndian: true)
    for block in stride(from: 0, to: m.count, by: 64) {
        var w = (0..<16).map { word(m, block + $0 * 4) }
        for i in 16..<64 {
            let a = w[i - 15], b = w[i - 2]
            w.append(w[i - 16] &+ (right(a, 7) ^ right(a, 18) ^ a >> 3) &+ w[i - 7] &+ (right(b, 17) ^ right(b, 19) ^ b >> 10))
        }
        var v = h
        for i in 0..<64 {
            let t1 = v[7] &+ (right(v[4], 6) ^ right(v[4], 11) ^ right(v[4], 25)) &+ (v[4] & v[5] ^ ~v[4] & v[6]) &+ k256[i] &+ w[i]
            let t2 = (right(v[0], 2) ^ right(v[0], 13) ^ right(v[0], 22)) &+ (v[0] & v[1] ^ v[0] & v[2] ^ v[1] & v[2])
            v = [t1 &+ t2, v[0], v[1], v[2], v[3] &+ t1, v[4], v[5], v[6]]
        }
        for i in 0..<8 { h[i] &+= v[i] }
    }
    return give(h.flatMap { x in (0..<4).map { UInt8(truncatingIfNeeded: x >> UInt32(24 - 8 * $0)) } }, md)
}

@discardableResult public func CC_SHA1(_ data: UnsafeRawPointer?, _ len: CC_LONG, _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? {
    var h: [UInt32] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]
    let m = padded(data, len, bigEndian: true)
    for block in stride(from: 0, to: m.count, by: 64) {
        var w = (0..<16).map { word(m, block + $0 * 4) }
        for i in 16..<80 { w.append(left(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1)) }
        var (a, b, c, d, e) = (h[0], h[1], h[2], h[3], h[4])
        for i in 0..<80 {
            let (f, k): (UInt32, UInt32) = i < 20 ? (b & c | ~b & d, 0x5a827999) : i < 40 ? (b ^ c ^ d, 0x6ed9eba1) : i < 60 ? (b & c | b & d | c & d, 0x8f1bbcdc) : (b ^ c ^ d, 0xca62c1d6)
            let t = left(a, 5) &+ f &+ e &+ k &+ w[i]
            (e, d, c, b, a) = (d, c, left(b, 30), a, t)
        }
        for (i, x) in [a, b, c, d, e].enumerated() { h[i] &+= x }
    }
    return give(h.flatMap { x in (0..<4).map { UInt8(truncatingIfNeeded: x >> UInt32(24 - 8 * $0)) } }, md)
}

@discardableResult public func CC_MD5(_ data: UnsafeRawPointer?, _ len: CC_LONG, _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? {
    let shifts: [[UInt32]] = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]]
    var h: [UInt32] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476]
    let m = padded(data, len, bigEndian: false)
    for block in stride(from: 0, to: m.count, by: 64) {
        let w = (0..<16).map { word(m, block + $0 * 4).byteSwapped }
        var (a, b, c, d) = (h[0], h[1], h[2], h[3])
        for i in 0..<64 {
            let (f, g): (UInt32, Int) = i < 16 ? (b & c | ~b & d, i) : i < 32 ? (d & b | ~d & c, (5 * i + 1) % 16) : i < 48 ? (b ^ c ^ d, (3 * i + 5) % 16) : (c ^ (b | ~d), 7 * i % 16)
            let t = a &+ f &+ UInt32(abs(sin(Double(i + 1))) * 4_294_967_296) &+ w[g]
            (a, d, c, b) = (d, c, b, b &+ left(t, shifts[i / 16][i % 4]))
        }
        for (i, x) in [a, b, c, d].enumerated() { h[i] &+= x }
    }
    return give(h.flatMap { x in (0..<4).map { UInt8(truncatingIfNeeded: x >> UInt32(8 * $0)) } }, md)
}
