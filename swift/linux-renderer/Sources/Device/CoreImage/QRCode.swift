// A QR code's modules, by ISO/IEC 18004: the text as bytes, the smallest version that holds them at the level asked
// for, the mask the standard's penalties prefer.
struct QRCode {
    enum Level: Int { case low = 0, medium, quartile, high
        /// The two bits the format information says it with.
        var format: Int { [1, 0, 3, 2][rawValue] }
    }
    let size: Int
    /// True where dark; row by row from the top.
    private(set) var modules: [[Bool]]
    /// Finders, timing, alignment, format and version: not masked, nor given to data.
    private var fixed: [[Bool]]

    private static let correction: [[Int]] = [
        [7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
        [13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
        [17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    ]
    private static let blocks: [[Int]] = [
        [1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
        [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
        [1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
        [1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81],
    ]

    /// Codewords, data and correction together, that a version has room for.
    private static func room(_ version: Int) -> Int {
        var bits = (16 * version + 128) * version + 64
        if version >= 2 {
            let lines = version / 7 + 2
            bits -= (25 * lines - 10) * lines - 55
            if version >= 7 { bits -= 36 }
        }
        return bits / 8
    }

    /// Nil when no version holds so many bytes.
    init?(_ bytes: [UInt8], level: Level) {
        func capacity(_ version: Int) -> Int { Self.room(version) - Self.correction[level.rawValue][version - 1] * Self.blocks[level.rawValue][version - 1] }
        func countBits(_ version: Int) -> Int { version < 10 ? 8 : 16 }
        guard let version = (1 ... 40).first(where: { 4 + countBits($0) + 8 * bytes.count <= 8 * capacity($0) }) else { return nil }
        size = 17 + 4 * version
        modules = Array(repeating: Array(repeating: false, count: size), count: size)
        fixed = modules

        // The bits: the byte mode, how many, the bytes, the end, then what the standard pads with.
        var bits: [Bool] = []
        func put(_ value: Int, _ count: Int) { for bit in stride(from: count - 1, through: 0, by: -1) { bits.append(value >> bit & 1 == 1) } }
        put(4, 4); put(bytes.count, countBits(version)); for byte in bytes { put(Int(byte), 8) }
        put(0, min(4, 8 * capacity(version) - bits.count)); put(0, (8 - bits.count % 8) % 8)
        var data = stride(from: 0, to: bits.count, by: 8).map { at in bits[at ..< at + 8].reduce(UInt8(0)) { $0 << 1 | ($1 ? 1 : 0) } }
        for pad in 0 ..< capacity(version) - data.count { data.append(pad % 2 == 0 ? 0xEC : 0x11) }

        // Cut into blocks, the last ones a byte longer; each corrected; taken a byte of each in turn.
        let count = Self.blocks[level.rawValue][version - 1], extra = Self.correction[level.rawValue][version - 1]
        let short = data.count / count, long = data.count % count
        var parts: [[UInt8]] = [], from = 0
        for index in 0 ..< count { let length = short + (index >= count - long ? 1 : 0); parts.append(Array(data[from ..< from + length])); from += length }
        let divisor = Self.divisor(extra), corrections = parts.map { Self.remainder($0, divisor) }
        var words: [UInt8] = []
        for at in 0 ... short { for part in parts where at < part.count { words.append(part[at]) } }
        for at in 0 ..< extra { for part in corrections { words.append(part[at]) } }

        patterns(version)
        place(words)
        // The mask that leaves the least of what misleads a reader.
        var best = 0, least = Int.max
        for candidate in 0 ..< 8 {
            mask(candidate); format(level, candidate)
            let penalty = penalty()
            if penalty < least { least = penalty; best = candidate }
            mask(candidate)
        }
        mask(best); format(level, best)
    }

    // MARK: Reed-Solomon, over GF(256) by x^8 + x^4 + x^3 + x^2 + 1

    private static func times(_ a: UInt8, _ b: UInt8) -> UInt8 {
        var product = 0
        for bit in stride(from: 7, through: 0, by: -1) {
            product = product << 1 ^ (product >> 7) * 0x11D
            product ^= Int(b >> UInt8(bit) & 1) * Int(a)
        }
        return UInt8(product)
    }
    private static func divisor(_ degree: Int) -> [UInt8] {
        var result = [UInt8](repeating: 0, count: degree); result[degree - 1] = 1
        var root: UInt8 = 1
        for _ in 0 ..< degree {
            for at in 0 ..< degree { result[at] = times(result[at], root) ^ (at + 1 < degree ? result[at + 1] : 0) }
            root = times(root, 2)
        }
        return result
    }
    private static func remainder(_ data: [UInt8], _ divisor: [UInt8]) -> [UInt8] {
        var result = [UInt8](repeating: 0, count: divisor.count)
        for byte in data {
            let factor = byte ^ result.removeFirst(); result.append(0)
            for at in divisor.indices { result[at] ^= times(divisor[at], factor) }
        }
        return result
    }

    // MARK: What every code has

    private mutating func fix(_ row: Int, _ column: Int, _ dark: Bool) {
        guard (0 ..< size).contains(row), (0 ..< size).contains(column) else { return }
        modules[row][column] = dark; fixed[row][column] = true
    }
    private mutating func patterns(_ version: Int) {
        for at in 0 ..< size { fix(6, at, at % 2 == 0); fix(at, 6, at % 2 == 0) }
        for (row, column) in [(3, 3), (3, size - 4), (size - 4, 3)] {
            for y in -4 ... 4 { for x in -4 ... 4 { let ring = max(abs(x), abs(y)); fix(row + y, column + x, ring != 2 && ring != 4) } }
        }
        if version >= 2 {
            let lines = version / 7 + 2, step = version == 32 ? 26 : (version * 4 + lines * 2 + 1) / (lines * 2 - 2) * 2
            let at = [6] + (0 ..< lines - 1).map { size - 7 - $0 * step }.reversed()
            for (i, row) in at.enumerated() { for (j, column) in at.enumerated() where !(i == 0 && j == 0 || i == 0 && j == lines - 1 || i == lines - 1 && j == 0) {
                for y in -2 ... 2 { for x in -2 ... 2 { fix(row + y, column + x, max(abs(x), abs(y)) != 1) } }
            } }
        }
        format(.low, 0) // its place kept: written once the mask is known
        if version >= 7 {
            var rest = version
            for _ in 0 ..< 12 { rest = rest << 1 ^ (rest >> 11) * 0x1F25 }
            let bits = version << 12 | rest
            for bit in 0 ..< 18 { let dark = bits >> bit & 1 == 1, a = size - 11 + bit % 3, b = bit / 3; fix(b, a, dark); fix(a, b, dark) }
        }
    }
    private mutating func format(_ level: Level, _ mask: Int) {
        let data = level.format << 3 | mask
        var rest = data
        for _ in 0 ..< 10 { rest = rest << 1 ^ (rest >> 9) * 0x537 }
        let bits = (data << 10 | rest) ^ 0x5412
        func dark(_ bit: Int) -> Bool { bits >> bit & 1 == 1 }
        for bit in 0 ... 5 { fix(bit, 8, dark(bit)) }
        fix(7, 8, dark(6)); fix(8, 8, dark(7)); fix(8, 7, dark(8))
        for bit in 9 ..< 15 { fix(8, 14 - bit, dark(bit)) }
        for bit in 0 ..< 8 { fix(8, size - 1 - bit, dark(bit)) }
        for bit in 8 ..< 15 { fix(size - 15 + bit, 8, dark(bit)) }
        fix(size - 8, 8, true)
    }

    // MARK: The data

    /// Two columns at a time from the right, up then down.
    private mutating func place(_ words: [UInt8]) {
        var at = 0, right = size - 1
        while right >= 1 {
            if right == 6 { right = 5 }
            for step in 0 ..< size { for column in [right, right - 1] {
                let row = (right + 1) & 2 == 0 ? size - 1 - step : step
                guard !fixed[row][column], at < words.count * 8 else { continue }
                modules[row][column] = words[at >> 3] >> UInt8(7 - at & 7) & 1 == 1; at += 1
            } }
            right -= 2
        }
    }
    private mutating func mask(_ mask: Int) {
        for y in 0 ..< size { for x in 0 ..< size where !fixed[y][x] {
            let inverts = switch mask {
            case 0: (x + y) % 2 == 0
            case 1: y % 2 == 0
            case 2: x % 3 == 0
            case 3: (x + y) % 3 == 0
            case 4: (x / 3 + y / 2) % 2 == 0
            case 5: x * y % 2 + x * y % 3 == 0
            case 6: (x * y % 2 + x * y % 3) % 2 == 0
            default: ((x + y) % 2 + x * y % 3) % 2 == 0
            }
            if inverts { modules[y][x].toggle() }
        } }
    }
    private func penalty() -> Int {
        var total = 0, dark = 0
        let finder: [Bool] = [true, false, true, true, true, false, true]
        for line in 0 ..< size { for down in [false, true] {
            let run = (0 ..< size).map { down ? modules[$0][line] : modules[line][$0] }
            var length = 0
            for at in run.indices {
                length = at > 0 && run[at] == run[at - 1] ? length + 1 : 1
                if length == 5 { total += 3 } else if length > 5 { total += 1 }
            }
            // A finder's own bars, with four light modules on a side.
            for at in 0 ... size - 7 where Array(run[at ..< at + 7]) == finder {
                func light(_ range: Range<Int>) -> Bool { range.allSatisfy { !run.indices.contains($0) || !run[$0] } }
                if light(at - 4 ..< at) { total += 40 }
                if light(at + 7 ..< at + 11) { total += 40 }
            }
            if !down { dark += run.lazy.filter { $0 }.count }
        } }
        for y in 0 ..< size - 1 { for x in 0 ..< size - 1 where modules[y][x] == modules[y][x + 1] && modules[y][x] == modules[y + 1][x] && modules[y][x] == modules[y + 1][x + 1] { total += 3 } }
        return total + 10 * (abs(dark * 20 - size * size * 10) / (size * size))
    }
}
