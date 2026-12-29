// CommonCrypto beyond its short digests, from the public standards: SHA-224, SHA-384 and SHA-512 (FIPS 180-4), HMAC
// (RFC 2104), PBKDF2 (RFC 8018), AES (FIPS 197) as blocks, chained or as a counter (SP 800-38A), padded as PKCS #7 says.
// The other ciphers answer kCCUnimplemented.
import Foundation

public typealias CCCryptorStatus = Int32; public typealias CCStatus = Int32; public typealias CCRNGStatus = Int32; public typealias CCOperation = UInt32; public typealias CCAlgorithm = UInt32; public typealias CCOptions = UInt32; public typealias CCMode = UInt32; public typealias CCPadding = UInt32; public typealias CCModeOptions = UInt32
public typealias CCHmacAlgorithm = UInt32; public typealias CCPBKDFAlgorithm = UInt32; public typealias CCPseudoRandomAlgorithm = UInt32
public let kCCSuccess = 0, kCCParamError = -4300, kCCBufferTooSmall = -4301, kCCMemoryFailure = -4302, kCCAlignmentError = -4303, kCCDecodeError = -4304, kCCUnimplemented = -4305, kCCOverflow = -4306, kCCRNGFailure = -4307, kCCUnspecifiedError = -4308, kCCCallSequenceError = -4309, kCCKeySizeError = -4310, kCCInvalidKey = -4311
public let kCCEncrypt = 0, kCCDecrypt = 1
public let kCCAlgorithmAES128 = 0, kCCAlgorithmAES = 0, kCCAlgorithmDES = 1, kCCAlgorithm3DES = 2, kCCAlgorithmCAST = 3, kCCAlgorithmRC4 = 4, kCCAlgorithmRC2 = 5, kCCAlgorithmBlowfish = 6
public let kCCOptionPKCS7Padding = 1, kCCOptionECBMode = 2
public let kCCKeySizeAES128 = 16, kCCKeySizeAES192 = 24, kCCKeySizeAES256 = 32, kCCKeySizeDES = 8, kCCKeySize3DES = 24
public let kCCBlockSizeAES128 = 16, kCCBlockSizeDES = 8, kCCBlockSize3DES = 8, kCCBlockSizeBlowfish = 8
public let kCCContextSizeAES128 = 404
public let kCCModeECB = 1, kCCModeCBC = 2, kCCModeCFB = 3, kCCModeCTR = 4, kCCModeOFB = 7, kCCModeRC4 = 9, kCCModeCFB8 = 10
public let ccNoPadding = 0, ccPKCS7Padding = 1
public let kCCModeOptionCTR_LE = 1, kCCModeOptionCTR_BE = 2
public let kCCHmacAlgSHA1 = 0, kCCHmacAlgMD5 = 1, kCCHmacAlgSHA256 = 2, kCCHmacAlgSHA384 = 3, kCCHmacAlgSHA512 = 4, kCCHmacAlgSHA224 = 5
public let kCCPBKDF2 = 2, kCCPRFHmacAlgSHA1 = 1, kCCPRFHmacAlgSHA224 = 2, kCCPRFHmacAlgSHA256 = 3, kCCPRFHmacAlgSHA384 = 4, kCCPRFHmacAlgSHA512 = 5

// MARK: - The longer digests

/// The first 64 bits of the fraction of a prime's root, exactly: the largest r with rⁿ ≤ p·2⁶⁴ⁿ, bit by bit, by long multiplication.
private func fraction(of p: UInt64, cube: Bool) -> UInt64 {
    func times(_ a: [UInt32], _ b: [UInt32]) -> [UInt32] {
        var out = [UInt32](repeating: 0, count: a.count + b.count)
        for i in a.indices { var carry: UInt64 = 0; for j in b.indices { let t = UInt64(a[i]) * UInt64(b[j]) + UInt64(out[i + j]) + carry; out[i + j] = UInt32(truncatingIfNeeded: t); carry = t >> 32 }; out[i + b.count] = UInt32(carry) }
        return out
    }
    var root: [UInt32] = [0, 0, 0]
    for bit in stride(from: 68, through: 0, by: -1) {
        var tried = root; tried[bit / 32] |= 1 << UInt32(bit % 32)
        let square = times(tried, tried), power = cube ? times(square, tried) : square, whole = cube ? 6 : 4
        let over = power[(whole + 1)...].contains { $0 != 0 } || UInt64(power[whole]) >= p
        if !over { root = tried }
    }
    return UInt64(root[1]) << 32 | UInt64(root[0])
}
private let primes80: [UInt64] = { var p: [UInt64] = [], n: UInt64 = 2; while p.count < 80 { if !p.contains(where: { n % $0 == 0 }) { p.append(n) }; n += 1 }; return p }()
private let k512 = primes80.map { fraction(of: $0, cube: true) }
private let start512 = primes80[..<8].map { fraction(of: $0, cube: false) }, start384 = primes80[8 ..< 16].map { fraction(of: $0, cube: false) }

private func long(_ data: [UInt8], _ start: [UInt64], _ length: Int) -> [UInt8] {
    var h = start, m = data
    m.append(0x80); while m.count % 128 != 120 { m.append(0) }
    let bits = UInt64(data.count) * 8
    m += (0 ..< 8).map { UInt8(truncatingIfNeeded: bits >> UInt64(56 - 8 * $0)) }
    func turn(_ x: UInt64, _ n: UInt64) -> UInt64 { x >> n | x << (64 - n) }
    var w = [UInt64](repeating: 0, count: 80)
    for block in stride(from: 0, to: m.count, by: 128) {
        for i in 0 ..< 16 { var x: UInt64 = 0; for j in 0 ..< 8 { x = x << 8 | UInt64(m[block + i * 8 + j]) }; w[i] = x }
        for i in 16 ..< 80 { let a = w[i - 15], b = w[i - 2]; w[i] = w[i - 16] &+ (turn(a, 1) ^ turn(a, 8) ^ a >> 7) &+ w[i - 7] &+ (turn(b, 19) ^ turn(b, 61) ^ b >> 6) }
        var (a, b, c, d, e, f, g, i7) = (h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7])
        for i in 0 ..< 80 {
            let t1 = i7 &+ (turn(e, 14) ^ turn(e, 18) ^ turn(e, 41)) &+ (e & f ^ ~e & g) &+ k512[i] &+ w[i]
            let t2 = (turn(a, 28) ^ turn(a, 34) ^ turn(a, 39)) &+ (a & b ^ a & c ^ b & c)
            (i7, g, f, e, d, c, b, a) = (g, f, e, d &+ t1, c, b, a, t1 &+ t2)
        }
        for (i, x) in [a, b, c, d, e, f, g, i7].enumerated() { h[i] &+= x }
    }
    return Array(h.flatMap { x in (0 ..< 8).map { UInt8(truncatingIfNeeded: x >> UInt64(56 - 8 * $0)) } }.prefix(length))
}
private func bytes(_ data: UnsafeRawPointer?, _ count: Int) -> [UInt8] { data.map { Array(UnsafeRawBufferPointer(start: $0, count: count)) } ?? [] }
private func give(_ all: [UInt8], _ to: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? { for (i, b) in all.enumerated() { to?[i] = b }; return to }
@discardableResult public func CC_SHA512(_ data: UnsafeRawPointer?, _ len: CC_LONG, _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? { give(long(bytes(data, Int(len)), start512, 64), md) }
@discardableResult public func CC_SHA384(_ data: UnsafeRawPointer?, _ len: CC_LONG, _ md: UnsafeMutablePointer<UInt8>?) -> UnsafeMutablePointer<UInt8>? { give(long(bytes(data, Int(len)), start384, 48), md) }

private func digest(_ algorithm: Int, _ data: [UInt8]) -> [UInt8] {
    if algorithm == kCCHmacAlgSHA512 { return long(data, start512, 64) }
    if algorithm == kCCHmacAlgSHA384 { return long(data, start384, 48) }
    var out = [UInt8](repeating: 0, count: algorithm == kCCHmacAlgSHA256 ? 32 : algorithm == kCCHmacAlgMD5 ? 16 : 20)
    let count = CC_LONG(data.count)
    switch algorithm { case kCCHmacAlgSHA256: CC_SHA256(data, count, &out); case kCCHmacAlgMD5: CC_MD5(data, count, &out); default: CC_SHA1(data, count, &out) }
    return out
}

/// A digest of what comes piece by piece: the pieces are kept until its end.
public struct CC_SHA256_CTX { var data: [UInt8] = []; public init() {} }
public typealias CC_SHA1_CTX = CC_SHA256_CTX; public typealias CC_MD5_CTX = CC_SHA256_CTX; public typealias CC_SHA512_CTX = CC_SHA256_CTX
private func begin(_ c: UnsafeMutablePointer<CC_SHA256_CTX>?) -> Int32 { c?.pointee.data = []; return 1 }
private func more(_ c: UnsafeMutablePointer<CC_SHA256_CTX>?, _ data: UnsafeRawPointer?, _ len: CC_LONG) -> Int32 { c?.pointee.data += bytes(data, Int(len)); return 1 }
private func end(_ algorithm: Int, _ md: UnsafeMutablePointer<UInt8>?, _ c: UnsafeMutablePointer<CC_SHA256_CTX>?) -> Int32 { _ = give(digest(algorithm, c?.pointee.data ?? []), md); return 1 }
@discardableResult public func CC_SHA256_Init(_ c: UnsafeMutablePointer<CC_SHA256_CTX>?) -> Int32 { begin(c) }
@discardableResult public func CC_SHA256_Update(_ c: UnsafeMutablePointer<CC_SHA256_CTX>?, _ data: UnsafeRawPointer?, _ len: CC_LONG) -> Int32 { more(c, data, len) }
@discardableResult public func CC_SHA256_Final(_ md: UnsafeMutablePointer<UInt8>?, _ c: UnsafeMutablePointer<CC_SHA256_CTX>?) -> Int32 { end(kCCHmacAlgSHA256, md, c) }
@discardableResult public func CC_SHA1_Init(_ c: UnsafeMutablePointer<CC_SHA1_CTX>?) -> Int32 { begin(c) }
@discardableResult public func CC_SHA1_Update(_ c: UnsafeMutablePointer<CC_SHA1_CTX>?, _ data: UnsafeRawPointer?, _ len: CC_LONG) -> Int32 { more(c, data, len) }
@discardableResult public func CC_SHA1_Final(_ md: UnsafeMutablePointer<UInt8>?, _ c: UnsafeMutablePointer<CC_SHA1_CTX>?) -> Int32 { end(kCCHmacAlgSHA1, md, c) }
@discardableResult public func CC_MD5_Init(_ c: UnsafeMutablePointer<CC_MD5_CTX>?) -> Int32 { begin(c) }
@discardableResult public func CC_MD5_Update(_ c: UnsafeMutablePointer<CC_MD5_CTX>?, _ data: UnsafeRawPointer?, _ len: CC_LONG) -> Int32 { more(c, data, len) }
@discardableResult public func CC_MD5_Final(_ md: UnsafeMutablePointer<UInt8>?, _ c: UnsafeMutablePointer<CC_MD5_CTX>?) -> Int32 { end(kCCHmacAlgMD5, md, c) }

// MARK: - HMAC and keys

private struct MAC {
    let algorithm: Int, inner: [UInt8], outer: [UInt8]
    init(_ algorithm: Int, _ key: [UInt8]) {
        let block = algorithm == kCCHmacAlgSHA512 || algorithm == kCCHmacAlgSHA384 ? 128 : 64
        var key = key.count > block ? digest(algorithm, key) : key
        key += [UInt8](repeating: 0, count: block - key.count)
        self.algorithm = algorithm; inner = key.map { $0 ^ 0x36 }; outer = key.map { $0 ^ 0x5c }
    }
    func callAsFunction(_ data: [UInt8]) -> [UInt8] { digest(algorithm, outer + digest(algorithm, inner + data)) }
}
public func CCHmac(_ algorithm: CCHmacAlgorithm, _ key: UnsafeRawPointer?, _ keyLength: Int, _ data: UnsafeRawPointer?, _ dataLength: Int, _ macOut: UnsafeMutableRawPointer?) {
    macOut?.copyMemory(from: MAC(Int(algorithm), bytes(key, keyLength))(bytes(data, dataLength)), byteCount: digest(Int(algorithm), []).count)
}
public struct CCHmacContext { fileprivate var mac: MAC?, data: [UInt8] = []; public init() {} }
public func CCHmacInit(_ ctx: UnsafeMutablePointer<CCHmacContext>?, _ algorithm: CCHmacAlgorithm, _ key: UnsafeRawPointer?, _ keyLength: Int) { ctx?.pointee.mac = MAC(Int(algorithm), bytes(key, keyLength)); ctx?.pointee.data = [] }
public func CCHmacUpdate(_ ctx: UnsafeMutablePointer<CCHmacContext>?, _ data: UnsafeRawPointer?, _ dataLength: Int) { ctx?.pointee.data += bytes(data, dataLength) }
public func CCHmacFinal(_ ctx: UnsafeMutablePointer<CCHmacContext>?, _ macOut: UnsafeMutableRawPointer?) { if let c = ctx?.pointee, let out = c.mac?(c.data) { macOut?.copyMemory(from: out, byteCount: out.count) } }

@discardableResult public func CCKeyDerivationPBKDF(_ algorithm: CCPBKDFAlgorithm, _ password: UnsafePointer<CChar>?, _ passwordLen: Int, _ salt: UnsafePointer<UInt8>?, _ saltLen: Int, _ prf: CCPseudoRandomAlgorithm, _ rounds: UInt32, _ derivedKey: UnsafeMutablePointer<UInt8>?, _ derivedKeyLen: Int) -> Int32 {
    let hashes = [kCCPRFHmacAlgSHA1: kCCHmacAlgSHA1, kCCPRFHmacAlgSHA256: kCCHmacAlgSHA256, kCCPRFHmacAlgSHA384: kCCHmacAlgSHA384, kCCPRFHmacAlgSHA512: kCCHmacAlgSHA512]
    guard Int(algorithm) == kCCPBKDF2, let hash = hashes[Int(prf)], rounds > 0, derivedKeyLen > 0, let derivedKey else { return Int32(kCCParamError) }
    let mac = MAC(hash, bytes(password, passwordLen)), salt = bytes(salt, saltLen)
    var at = 0, block: UInt32 = 1
    while at < derivedKeyLen {
        var u = mac(salt + (0 ..< 4).map { UInt8(truncatingIfNeeded: block >> UInt32(24 - 8 * $0)) }), out = u
        for _ in 1 ..< rounds { u = mac(u); for i in out.indices { out[i] ^= u[i] } }
        for b in out where at < derivedKeyLen { derivedKey[at] = b; at += 1 }
        block += 1
    }
    return Int32(kCCSuccess)
}
@discardableResult public func CCRandomGenerateBytes(_ out: UnsafeMutableRawPointer?, _ count: Int) -> CCRNGStatus { for i in 0 ..< count { out?.storeBytes(of: UInt8.random(in: 0 ... 255), toByteOffset: i, as: UInt8.self) }; return Int32(kCCSuccess) }

// MARK: - AES

private struct AES {
    /// The field's inverse, then the affine map; and back.
    static let boxes: ([UInt8], [UInt8]) = {
        var box = [UInt8](repeating: 0x63, count: 256), back = [UInt8](repeating: 0, count: 256), p: UInt8 = 1, q: UInt8 = 1
        repeat {
            p = p ^ (p << 1) ^ (p & 0x80 != 0 ? 0x1b : 0)
            q ^= q << 1; q ^= q << 2; q ^= q << 4; if q & 0x80 != 0 { q ^= 0x09 }
            func turn(_ n: UInt8) -> UInt8 { q << n | q >> (8 - n) }
            box[Int(p)] = q ^ turn(1) ^ turn(2) ^ turn(3) ^ turn(4) ^ 0x63
        } while p != 1
        for i in 0 ..< 256 { back[Int(box[i])] = UInt8(i) }
        return (box, back)
    }()
    static func twice(_ x: UInt8) -> UInt8 { x << 1 ^ (x & 0x80 != 0 ? 0x1b : 0) }
    let keys: [UInt8], rounds: Int
    init?(_ key: [UInt8]) {
        guard [16, 24, 32].contains(key.count) else { return nil }
        let words = key.count / 4; rounds = words + 6
        var k = key, more: UInt8 = 1
        for i in words ..< 4 * (rounds + 1) {
            var t = Array(k[(i * 4 - 4)...])
            if i % words == 0 { t = [t[1], t[2], t[3], t[0]].map { Self.boxes.0[Int($0)] }; t[0] ^= more; more = Self.twice(more) } else if words > 6, i % words == 4 { t = t.map { Self.boxes.0[Int($0)] } }
            for j in 0 ..< 4 { k.append(k[(i - words) * 4 + j] ^ t[j]) }
        }
        keys = k
    }
    func encrypt(_ s: inout [UInt8]) {
        let box = Self.boxes.0
        for i in 0 ..< 16 { s[i] ^= keys[i] }
        for round in 1 ... rounds {
            var t = s; for c in 0 ..< 4 { for r in 0 ..< 4 { t[c * 4 + r] = box[Int(s[(c + r) % 4 * 4 + r])] } }
            if round < rounds { for c in stride(from: 0, to: 16, by: 4) { let a = (t[c], t[c + 1], t[c + 2], t[c + 3]), all = a.0 ^ a.1 ^ a.2 ^ a.3
                t[c] ^= all ^ Self.twice(a.0 ^ a.1); t[c + 1] ^= all ^ Self.twice(a.1 ^ a.2); t[c + 2] ^= all ^ Self.twice(a.2 ^ a.3); t[c + 3] ^= all ^ Self.twice(a.3 ^ a.0) } }
            for i in 0 ..< 16 { s[i] = t[i] ^ keys[round * 16 + i] }
        }
    }
    func decrypt(_ s: inout [UInt8]) {
        let box = Self.boxes.1
        for i in 0 ..< 16 { s[i] ^= keys[rounds * 16 + i] }
        for round in stride(from: rounds - 1, through: 0, by: -1) {
            var t = s; for c in 0 ..< 4 { for r in 0 ..< 4 { t[(c + r) % 4 * 4 + r] = box[Int(s[c * 4 + r])] } }
            for i in 0 ..< 16 { s[i] = t[i] ^ keys[round * 16 + i] }
            if round > 0 { for c in stride(from: 0, to: 16, by: 4) {
                let u = Self.twice(Self.twice(s[c] ^ s[c + 2])), v = Self.twice(Self.twice(s[c + 1] ^ s[c + 3]))
                let a = (s[c] ^ u, s[c + 1] ^ v, s[c + 2] ^ u, s[c + 3] ^ v), all = a.0 ^ a.1 ^ a.2 ^ a.3
                s[c] = a.0 ^ all ^ Self.twice(a.0 ^ a.1); s[c + 1] = a.1 ^ all ^ Self.twice(a.1 ^ a.2); s[c + 2] = a.2 ^ all ^ Self.twice(a.2 ^ a.3); s[c + 3] = a.3 ^ all ^ Self.twice(a.3 ^ a.0) } }
        }
    }
}

final class Cryptor {
    private let aes: AES, encrypts: Bool, mode: Int, pads: Bool
    private var vector: [UInt8], first: [UInt8], waiting: [UInt8] = [], stream: [UInt8] = []
    init?(_ operation: CCOperation, _ mode: Int, pads: Bool, key: [UInt8], vector: [UInt8]) {
        guard let aes = AES(key) else { return nil }
        self.aes = aes; encrypts = Int(operation) == kCCEncrypt; self.mode = mode; self.pads = pads; self.vector = vector; first = vector
    }
    func reset(_ vector: [UInt8]?) { if let vector { first = vector }; self.vector = first; waiting = []; stream = [] }
    private func one(_ block: [UInt8]) -> [UInt8] {
        var s = block
        if encrypts { if mode == kCCModeCBC { for i in 0 ..< 16 { s[i] ^= vector[i] } }; aes.encrypt(&s); vector = s } else { aes.decrypt(&s); if mode == kCCModeCBC { for i in 0 ..< 16 { s[i] ^= vector[i] } }; vector = block }
        return s
    }
    func update(_ data: [UInt8]) -> [UInt8] {
        if mode == kCCModeCTR {
            return data.map { byte in
                if stream.isEmpty { var s = vector; aes.encrypt(&s); stream = s.reversed(); for i in stride(from: 15, through: 0, by: -1) { vector[i] &+= 1; if vector[i] != 0 { break } } }
                return byte ^ stream.removeLast()
            }
        }
        waiting += data
        // The last block of what is unpadded waits: it may be the end.
        let hold = pads && !encrypts ? 1 : 0, whole = max(0, (waiting.count - hold) / 16 * 16)
        var out: [UInt8] = []; out.reserveCapacity(whole)
        for at in stride(from: 0, to: whole, by: 16) { out += one(Array(waiting[at ..< at + 16])) }
        waiting.removeFirst(whole)
        return out
    }
    /// Nil where the data is not whole blocks, or its padding is none.
    func final() -> [UInt8]? {
        if mode == kCCModeCTR { return [] }
        if encrypts, pads { let n = 16 - waiting.count; return one(waiting + [UInt8](repeating: UInt8(n), count: n)) }
        guard pads else { return waiting.isEmpty ? [] : nil }
        guard waiting.count == 16 else { return waiting.isEmpty ? [] : nil }
        let last = one(waiting), n = Int(last[15])
        guard (1 ... 16).contains(n), last.suffix(n).allSatisfy({ $0 == UInt8(n) }) else { return nil }
        return Array(last.dropLast(n))
    }
}
private func vector(_ iv: UnsafeRawPointer?) -> [UInt8] { iv.map { bytes($0, 16) } ?? [UInt8](repeating: 0, count: 16) }

@discardableResult public func CCCrypt(_ op: CCOperation, _ alg: CCAlgorithm, _ options: CCOptions, _ key: UnsafeRawPointer?, _ keyLength: Int, _ iv: UnsafeRawPointer?, _ dataIn: UnsafeRawPointer?, _ dataInLength: Int, _ dataOut: UnsafeMutableRawPointer?, _ dataOutAvailable: Int, _ dataOutMoved: UnsafeMutablePointer<Int>?) -> CCCryptorStatus {
    guard Int(alg) == kCCAlgorithmAES else { return Int32(kCCUnimplemented) }
    let block = Int(options) & kCCOptionECBMode != 0
    guard let cryptor = Cryptor(op, block ? kCCModeECB : kCCModeCBC, pads: Int(options) & kCCOptionPKCS7Padding != 0, key: bytes(key, keyLength), vector: block ? vector(nil) : vector(iv)) else { return Int32(kCCKeySizeError) }
    let most = cryptor.update(bytes(dataIn, dataInLength))
    guard let rest = cryptor.final() else { dataOutMoved?.pointee = 0; return Int32(dataInLength % 16 == 0 ? kCCDecodeError : kCCAlignmentError) }
    let out = most + rest
    dataOutMoved?.pointee = out.count
    guard out.count <= dataOutAvailable else { return Int32(kCCBufferTooSmall) }
    if !out.isEmpty { dataOut?.copyMemory(from: out, byteCount: out.count) }
    return Int32(kCCSuccess)
}

public typealias CCCryptorRef = OpaquePointer
private func held(_ ref: CCCryptorRef?) -> Cryptor? { ref.map { Unmanaged<Cryptor>.fromOpaque(UnsafeRawPointer($0)).takeUnretainedValue() } }
@discardableResult public func CCCryptorCreateWithMode(_ op: CCOperation, _ mode: CCMode, _ alg: CCAlgorithm, _ padding: CCPadding, _ iv: UnsafeRawPointer?, _ key: UnsafeRawPointer?, _ keyLength: Int, _ tweak: UnsafeRawPointer?, _ tweakLength: Int, _ numRounds: Int32, _ options: CCModeOptions, _ cryptorRef: UnsafeMutablePointer<CCCryptorRef?>?) -> CCCryptorStatus {
    guard Int(alg) == kCCAlgorithmAES, [kCCModeECB, kCCModeCBC, kCCModeCTR].contains(Int(mode)) else { return Int32(kCCUnimplemented) }
    guard let cryptor = Cryptor(op, Int(mode), pads: Int(padding) == ccPKCS7Padding, key: bytes(key, keyLength), vector: vector(iv)) else { return Int32(kCCKeySizeError) }
    cryptorRef?.pointee = OpaquePointer(Unmanaged.passRetained(cryptor).toOpaque()); return Int32(kCCSuccess)
}
@discardableResult public func CCCryptorCreate(_ op: CCOperation, _ alg: CCAlgorithm, _ options: CCOptions, _ key: UnsafeRawPointer?, _ keyLength: Int, _ iv: UnsafeRawPointer?, _ cryptorRef: UnsafeMutablePointer<CCCryptorRef?>?) -> CCCryptorStatus {
    CCCryptorCreateWithMode(op, CCMode(Int(options) & kCCOptionECBMode != 0 ? kCCModeECB : kCCModeCBC), alg, CCPadding(Int(options) & kCCOptionPKCS7Padding), iv, key, keyLength, nil, 0, 0, 0, cryptorRef)
}
@discardableResult public func CCCryptorUpdate(_ ref: CCCryptorRef?, _ dataIn: UnsafeRawPointer?, _ dataInLength: Int, _ dataOut: UnsafeMutableRawPointer?, _ dataOutAvailable: Int, _ dataOutMoved: UnsafeMutablePointer<Int>?) -> CCCryptorStatus {
    guard let cryptor = held(ref) else { return Int32(kCCParamError) }
    let out = cryptor.update(bytes(dataIn, dataInLength))
    guard out.count <= dataOutAvailable else { return Int32(kCCBufferTooSmall) }
    if !out.isEmpty { dataOut?.copyMemory(from: out, byteCount: out.count) }
    dataOutMoved?.pointee = out.count; return Int32(kCCSuccess)
}
@discardableResult public func CCCryptorFinal(_ ref: CCCryptorRef?, _ dataOut: UnsafeMutableRawPointer?, _ dataOutAvailable: Int, _ dataOutMoved: UnsafeMutablePointer<Int>?) -> CCCryptorStatus {
    guard let cryptor = held(ref) else { return Int32(kCCParamError) }
    guard let out = cryptor.final() else { return Int32(kCCDecodeError) }
    guard out.count <= dataOutAvailable else { return Int32(kCCBufferTooSmall) }
    if !out.isEmpty { dataOut?.copyMemory(from: out, byteCount: out.count) }
    dataOutMoved?.pointee = out.count; return Int32(kCCSuccess)
}
@discardableResult public func CCCryptorReset(_ ref: CCCryptorRef?, _ iv: UnsafeRawPointer?) -> CCCryptorStatus { held(ref)?.reset(iv.map { bytes($0, 16) }); return Int32(kCCSuccess) }
@discardableResult public func CCCryptorRelease(_ ref: CCCryptorRef?) -> CCCryptorStatus { if let ref { Unmanaged<Cryptor>.fromOpaque(UnsafeRawPointer(ref)).release() }; return Int32(kCCSuccess) }
public func CCCryptorGetOutputLength(_ ref: CCCryptorRef?, _ inputLength: Int, _ final: Bool) -> Int { (inputLength / 16 + 2) * 16 }
