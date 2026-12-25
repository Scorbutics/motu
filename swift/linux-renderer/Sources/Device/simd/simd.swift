// simd (`import simd`; by alias, MotuSimd): vectors, square matrices and quaternions, by the mathematics
// Apple's documentation names. The vectors are Swift's own SIMD types; matrices are column-major.
// Written for clarity, not speed: no instruction of the processor's is asked for by name.
import Foundation

// MARK: - Vectors

public typealias simd_double2 = SIMD2<Double>
public typealias simd_double3 = SIMD3<Double>
public typealias simd_double4 = SIMD4<Double>
public typealias simd_double8 = SIMD8<Double>
public typealias simd_float2 = SIMD2<Float>
public typealias simd_float3 = SIMD3<Float>
public typealias simd_float4 = SIMD4<Float>
public typealias simd_float8 = SIMD8<Float>
public typealias simd_float16 = SIMD16<Float>
public typealias simd_int2 = SIMD2<Int32>
public typealias simd_int3 = SIMD3<Int32>
public typealias simd_int4 = SIMD4<Int32>
public typealias simd_uint2 = SIMD2<UInt32>
public typealias simd_uint3 = SIMD3<UInt32>
public typealias simd_uint4 = SIMD4<UInt32>
public typealias vector_double2 = simd_double2
public typealias vector_double3 = simd_double3
public typealias vector_double4 = simd_double4
public typealias vector_float2 = simd_float2
public typealias vector_float3 = simd_float3
public typealias vector_float4 = simd_float4

@inlinable func perScalar<V: SIMD>(_ v: V, _ f: (V.Scalar) -> V.Scalar) -> V { var r = V(); for i in v.indices { r[i] = f(v[i]) }; return r }
@inlinable func perScalar<V: SIMD>(_ a: V, _ b: V, _ f: (V.Scalar, V.Scalar) -> V.Scalar) -> V { var r = V(); for i in a.indices { r[i] = f(a[i], b[i]) }; return r }

public func dot<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { (a * b).sum() }
public func length_squared<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { dot(v, v) }
public func length<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { dot(v, v).squareRoot() }
public func normalize<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v / length(v) }
public func distance<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { length(a - b) }
public func distance_squared<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { length_squared(a - b) }
public func project<V: SIMD>(_ a: V, _ b: V) -> V where V.Scalar: FloatingPoint { b * (dot(a, b) / dot(b, b)) }
public func reflect<V: SIMD>(_ v: V, n: V) -> V where V.Scalar: FloatingPoint { v - n * (dot(v, n) * 2) }
public func cross<T: FloatingPoint & SIMDScalar>(_ a: SIMD3<T>, _ b: SIMD3<T>) -> SIMD3<T> {
    let x = a.y * b.z - a.z * b.y, y = a.z * b.x - a.x * b.z, z = a.x * b.y - a.y * b.x
    return SIMD3(x, y, z)
}
public func mix<V: SIMD>(_ a: V, _ b: V, t: V.Scalar) -> V where V.Scalar: FloatingPoint { a + (b - a) * t }
public func mix<V: SIMD>(_ a: V, _ b: V, t: V) -> V where V.Scalar: FloatingPoint { a + (b - a) * t }
public func clamp<V: SIMD>(_ v: V, min low: V.Scalar, max high: V.Scalar) -> V where V.Scalar: Comparable { perScalar(v) { Swift.min(Swift.max($0, low), high) } }
public func step<V: SIMD>(_ v: V, edge: V) -> V where V.Scalar: FloatingPoint { perScalar(v, edge) { $0 < $1 ? 0 : 1 } }
public func smoothstep<V: SIMD>(_ v: V, edge0: V, edge1: V) -> V where V.Scalar: FloatingPoint {
    let t = perScalar((v - edge0) / (edge1 - edge0)) { Swift.min(Swift.max($0, 0), 1) }
    return t * t * (3 - 2 * t)
}
public func abs<V: SIMD>(_ v: V) -> V where V.Scalar: Comparable & SignedNumeric { perScalar(v) { Swift.abs($0) } }
public func min<V: SIMD>(_ a: V, _ b: V) -> V where V.Scalar: Comparable { perScalar(a, b) { Swift.min($0, $1) } }
public func max<V: SIMD>(_ a: V, _ b: V) -> V where V.Scalar: Comparable { perScalar(a, b) { Swift.max($0, $1) } }
public func reduce_add<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { v.sum() }
public func reduce_min<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: Comparable { v.min() }
public func reduce_max<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: Comparable { v.max() }
public func sign<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { perScalar(v) { $0 < 0 ? -1 : $0 > 0 ? 1 : 0 } }
public func floor<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v.rounded(.down) }
public func ceil<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v.rounded(.up) }
public func trunc<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v.rounded(.towardZero) }
public func fract<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v - v.rounded(.down) }
public func sqrt<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { v.squareRoot() }
public func sin<V: SIMD>(_ v: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v) { V.Scalar(Foundation.sin(Double($0))) } }
public func cos<V: SIMD>(_ v: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v) { V.Scalar(Foundation.cos(Double($0))) } }
public func tan<V: SIMD>(_ v: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v) { V.Scalar(Foundation.tan(Double($0))) } }
public func exp<V: SIMD>(_ v: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v) { V.Scalar(Foundation.exp(Double($0))) } }
public func log<V: SIMD>(_ v: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v) { V.Scalar(Foundation.log(Double($0))) } }
public func pow<V: SIMD>(_ v: V, _ e: V) -> V where V.Scalar: BinaryFloatingPoint { perScalar(v, e) { V.Scalar(Foundation.pow(Double($0), Double($1))) } }

public func simd_dot<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { dot(a, b) }
public func simd_length<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { length(v) }
public func simd_length_squared<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { length_squared(v) }
public func simd_normalize<V: SIMD>(_ v: V) -> V where V.Scalar: FloatingPoint { normalize(v) }
public func simd_distance<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { distance(a, b) }
public func simd_distance_squared<V: SIMD>(_ a: V, _ b: V) -> V.Scalar where V.Scalar: FloatingPoint { distance_squared(a, b) }
public func simd_cross<T: FloatingPoint & SIMDScalar>(_ a: SIMD3<T>, _ b: SIMD3<T>) -> SIMD3<T> { cross(a, b) }
public func simd_mix<V: SIMD>(_ a: V, _ b: V, _ t: V) -> V where V.Scalar: FloatingPoint { mix(a, b, t: t) }
public func simd_abs<V: SIMD>(_ v: V) -> V where V.Scalar: Comparable & SignedNumeric { perScalar(v) { Swift.abs($0) } }
public func simd_min<V: SIMD>(_ a: V, _ b: V) -> V where V.Scalar: Comparable { perScalar(a, b) { Swift.min($0, $1) } }
public func simd_max<V: SIMD>(_ a: V, _ b: V) -> V where V.Scalar: Comparable { perScalar(a, b) { Swift.max($0, $1) } }
public func simd_clamp<V: SIMD>(_ v: V, _ low: V, _ high: V) -> V where V.Scalar: Comparable { simd_min(simd_max(v, low), high) }
public func simd_reduce_add<V: SIMD>(_ v: V) -> V.Scalar where V.Scalar: FloatingPoint { v.sum() }

// MARK: - Matrices

/// A square matrix, by its columns.
public protocol SquareMatrix: Equatable, Sendable {
    associatedtype Column: SIMD where Column.Scalar: BinaryFloatingPoint
    associatedtype Columns
    init()
    var columns: Columns { get set }
    subscript(_ column: Int) -> Column { get set }
}
extension SquareMatrix {
    public typealias Scalar = Column.Scalar
    static var size: Int { Column.scalarCount }
    public init(_ columns: [Column]) { self.init(); for i in 0 ..< Self.size { self[i] = columns[i] } }
    public init(rows: [Column]) { self.init(); for c in 0 ..< Self.size { for r in 0 ..< Self.size { self[c][r] = rows[r][c] } } }
    public init(diagonal: Column) { self.init(); for i in 0 ..< Self.size { self[i][i] = diagonal[i] } }
    public init(_ scalar: Scalar) { self.init(diagonal: Column(repeating: scalar)) }
    public subscript(_ column: Int, _ row: Int) -> Scalar { get { self[column][row] } set { self[column][row] = newValue } }

    public var transpose: Self { var m = Self(); for c in 0 ..< Self.size { for r in 0 ..< Self.size { m[c][r] = self[r][c] } }; return m }

    /// Gauss–Jordan with partial pivoting: the determinant, and the inverse if there is one.
    private var solved: (determinant: Scalar, inverse: Self?) {
        var a = self, b = Self(1), determinant: Scalar = 1
        for c in 0 ..< Self.size {
            let pivot = (c ..< Self.size).max { Swift.abs(a[$0][c]) < Swift.abs(a[$1][c]) }!
            if a[pivot][c] == 0 { return (0, nil) }
            if pivot != c { let x = a[c], y = b[c]; a[c] = a[pivot]; b[c] = b[pivot]; a[pivot] = x; b[pivot] = y; determinant = -determinant }
            let p = a[c][c]
            determinant *= p; a[c] = a[c] / p; b[c] = b[c] / p
            for o in 0 ..< Self.size where o != c { let f = a[o][c]; a[o] = a[o] - a[c] * f; b[o] = b[o] - b[c] * f }
        }
        return (determinant, b)
    }
    public var determinant: Scalar { solved.determinant }
    /// A singular matrix has none: every element is NaN.
    public var inverse: Self { solved.inverse ?? Self((0 ..< Self.size).map { _ in Column(repeating: .nan) }) }

    public static func == (a: Self, b: Self) -> Bool { (0 ..< size).allSatisfy { a[$0] == b[$0] } }
    public static func + (a: Self, b: Self) -> Self { var m = a; for i in 0 ..< size { m[i] = a[i] + b[i] }; return m }
    public static func - (a: Self, b: Self) -> Self { var m = a; for i in 0 ..< size { m[i] = a[i] - b[i] }; return m }
    public static prefix func - (a: Self) -> Self { var m = a; for i in 0 ..< size { m[i] = -a[i] }; return m }
    public static func * (a: Self, s: Scalar) -> Self { var m = a; for i in 0 ..< size { m[i] = a[i] * s }; return m }
    public static func * (s: Scalar, a: Self) -> Self { a * s }
    public static func * (a: Self, v: Column) -> Column { var r = Column(); for i in 0 ..< size { r += a[i] * v[i] }; return r }
    public static func * (v: Column, a: Self) -> Column { var r = Column(); for i in 0 ..< size { r[i] = (v * a[i]).sum() }; return r }
    public static func * (a: Self, b: Self) -> Self { var m = a; for i in 0 ..< size { m[i] = a * b[i] }; return m }
    public static func += (a: inout Self, b: Self) { a = a + b }
    public static func -= (a: inout Self, b: Self) { a = a - b }
    public static func *= (a: inout Self, b: Self) { a = a * b }
    public static func *= (a: inout Self, s: Scalar) { a = a * s }
}

public struct Matrix2<T: BinaryFloatingPoint & SIMDScalar & Sendable>: SquareMatrix {
    public var columns: (SIMD2<T>, SIMD2<T>)
    public init() { columns = (.zero, .zero) }
    public init(columns: (SIMD2<T>, SIMD2<T>)) { self.columns = columns }
    public init(_ a: SIMD2<T>, _ b: SIMD2<T>) { columns = (a, b) }
    public subscript(_ i: Int) -> SIMD2<T> {
        get { switch i { case 0: columns.0; case 1: columns.1; default: preconditionFailure("column \(i) of 2") } }
        set { switch i { case 0: columns.0 = newValue; case 1: columns.1 = newValue; default: preconditionFailure("column \(i) of 2") } }
    }
}
public struct Matrix3<T: BinaryFloatingPoint & SIMDScalar & Sendable>: SquareMatrix {
    public var columns: (SIMD3<T>, SIMD3<T>, SIMD3<T>)
    public init() { columns = (.zero, .zero, .zero) }
    public init(columns: (SIMD3<T>, SIMD3<T>, SIMD3<T>)) { self.columns = columns }
    public init(_ a: SIMD3<T>, _ b: SIMD3<T>, _ c: SIMD3<T>) { columns = (a, b, c) }
    public subscript(_ i: Int) -> SIMD3<T> {
        get { switch i { case 0: columns.0; case 1: columns.1; case 2: columns.2; default: preconditionFailure("column \(i) of 3") } }
        set { switch i { case 0: columns.0 = newValue; case 1: columns.1 = newValue; case 2: columns.2 = newValue; default: preconditionFailure("column \(i) of 3") } }
    }
}
public struct Matrix4<T: BinaryFloatingPoint & SIMDScalar & Sendable>: SquareMatrix {
    public var columns: (SIMD4<T>, SIMD4<T>, SIMD4<T>, SIMD4<T>)
    public init() { columns = (.zero, .zero, .zero, .zero) }
    public init(columns: (SIMD4<T>, SIMD4<T>, SIMD4<T>, SIMD4<T>)) { self.columns = columns }
    public init(_ a: SIMD4<T>, _ b: SIMD4<T>, _ c: SIMD4<T>, _ d: SIMD4<T>) { columns = (a, b, c, d) }
    public subscript(_ i: Int) -> SIMD4<T> {
        get { switch i { case 0: columns.0; case 1: columns.1; case 2: columns.2; case 3: columns.3; default: preconditionFailure("column \(i) of 4") } }
        set { switch i { case 0: columns.0 = newValue; case 1: columns.1 = newValue; case 2: columns.2 = newValue; case 3: columns.3 = newValue; default: preconditionFailure("column \(i) of 4") } }
    }
}
public typealias simd_double2x2 = Matrix2<Double>
public typealias simd_double3x3 = Matrix3<Double>
public typealias simd_double4x4 = Matrix4<Double>
public typealias simd_float2x2 = Matrix2<Float>
public typealias simd_float3x3 = Matrix3<Float>
public typealias simd_float4x4 = Matrix4<Float>
public typealias double2x2 = simd_double2x2
public typealias double3x3 = simd_double3x3
public typealias double4x4 = simd_double4x4
public typealias float2x2 = simd_float2x2
public typealias float3x3 = simd_float3x3
public typealias float4x4 = simd_float4x4
public typealias matrix_double3x3 = simd_double3x3
public typealias matrix_double4x4 = simd_double4x4
public typealias matrix_float3x3 = simd_float3x3
public typealias matrix_float4x4 = simd_float4x4
public let matrix_identity_double3x3 = simd_double3x3(1), matrix_identity_double4x4 = simd_double4x4(1)
public let matrix_identity_float3x3 = simd_float3x3(1), matrix_identity_float4x4 = simd_float4x4(1)

public func simd_mul<M: SquareMatrix>(_ a: M, _ b: M) -> M { a * b }
public func simd_mul<M: SquareMatrix>(_ a: M, _ v: M.Column) -> M.Column { a * v }
public func matrix_multiply<M: SquareMatrix>(_ a: M, _ b: M) -> M { a * b }
public func matrix_multiply<M: SquareMatrix>(_ a: M, _ v: M.Column) -> M.Column { a * v }
public func simd_inverse<M: SquareMatrix>(_ m: M) -> M { m.inverse }
public func simd_transpose<M: SquareMatrix>(_ m: M) -> M { m.transpose }
public func simd_determinant<M: SquareMatrix>(_ m: M) -> M.Column.Scalar { m.determinant }

// MARK: - Quaternions

/// `vector` holds the imaginary part, then the real one.
public struct Quaternion<T: BinaryFloatingPoint & SIMDScalar & Sendable>: Equatable, Sendable {
    public var vector: SIMD4<T>
    public init() { vector = .zero }
    public init(vector: SIMD4<T>) { self.vector = vector }
    public init(ix: T, iy: T, iz: T, r: T) { vector = SIMD4(ix, iy, iz, r) }
    public init(real: T, imag: SIMD3<T>) { vector = SIMD4(imag, real) }
    /// A turn of `angle` radians about `axis`, a unit vector.
    public init(angle: T, axis: SIMD3<T>) { self.init(real: T(Foundation.cos(Double(angle) / 2)), imag: axis * T(Foundation.sin(Double(angle) / 2))) }
    /// The shortest turn that takes one unit vector to another.
    public init(from: SIMD3<T>, to: SIMD3<T>) {
        let d = dot(from, to)
        if d < -0.999_999 {
            // Opposite: half a turn about any axis across it.
            let across = cross(Swift.abs(from.x) < 0.9 ? SIMD3(1, 0, 0) : SIMD3(0, 1, 0), from)
            self.init(real: 0, imag: normalize(across))
        } else { self = Quaternion(real: 1 + d, imag: cross(from, to)).normalized }
    }
    public init(_ m: Matrix3<T>) {
        let t = m[0][0] + m[1][1] + m[2][2]
        func half(_ x: T) -> T { Swift.max(x, 0).squareRoot() / 2 }
        if t > 0 {
            let w = half(1 + t), s = 1 / (4 * w)
            self.init(ix: (m[1][2] - m[2][1]) * s, iy: (m[2][0] - m[0][2]) * s, iz: (m[0][1] - m[1][0]) * s, r: w)
        } else if m[0][0] >= m[1][1], m[0][0] >= m[2][2] {
            let x = half(1 + m[0][0] - m[1][1] - m[2][2]), s = 1 / (4 * x)
            self.init(ix: x, iy: (m[0][1] + m[1][0]) * s, iz: (m[2][0] + m[0][2]) * s, r: (m[1][2] - m[2][1]) * s)
        } else if m[1][1] >= m[2][2] {
            let y = half(1 - m[0][0] + m[1][1] - m[2][2]), s = 1 / (4 * y)
            self.init(ix: (m[0][1] + m[1][0]) * s, iy: y, iz: (m[1][2] + m[2][1]) * s, r: (m[2][0] - m[0][2]) * s)
        } else {
            let z = half(1 - m[0][0] - m[1][1] + m[2][2]), s = 1 / (4 * z)
            self.init(ix: (m[2][0] + m[0][2]) * s, iy: (m[1][2] + m[2][1]) * s, iz: z, r: (m[0][1] - m[1][0]) * s)
        }
    }
    public init(_ m: Matrix4<T>) {
        self.init(Matrix3(SIMD3(m[0].x, m[0].y, m[0].z), SIMD3(m[1].x, m[1].y, m[1].z), SIMD3(m[2].x, m[2].y, m[2].z)))
    }

    public var real: T { get { vector.w } set { vector.w = newValue } }
    public var imag: SIMD3<T> { get { SIMD3(vector.x, vector.y, vector.z) } set { vector = SIMD4(newValue, vector.w) } }
    public var angle: T { T(2 * Foundation.atan2(Double(MotuSimd.length(imag)), Double(real))) }
    public var axis: SIMD3<T> { normalize(imag) }
    public var length: T { MotuSimd.length(vector) }
    public var normalized: Quaternion { Quaternion(vector: vector / length) }
    public var conjugate: Quaternion { Quaternion(real: real, imag: -imag) }
    public var inverse: Quaternion { Quaternion(vector: conjugate.vector / length_squared(vector)) }
    public func act(_ v: SIMD3<T>) -> SIMD3<T> { (self * Quaternion(real: 0, imag: v) * inverse).imag }

    public static func + (a: Self, b: Self) -> Self { Self(vector: a.vector + b.vector) }
    public static func - (a: Self, b: Self) -> Self { Self(vector: a.vector - b.vector) }
    public static prefix func - (a: Self) -> Self { Self(vector: -a.vector) }
    public static func * (a: Self, b: Self) -> Self {
        let imag = b.imag * a.real + a.imag * b.real + cross(a.imag, b.imag)
        return Self(real: a.real * b.real - dot(a.imag, b.imag), imag: imag)
    }
    public static func * (a: Self, s: T) -> Self { Self(vector: a.vector * s) }
    public static func * (s: T, a: Self) -> Self { a * s }
    public static func / (a: Self, b: Self) -> Self { a * b.inverse }
    public static func / (a: Self, s: T) -> Self { Self(vector: a.vector / s) }
    public static func += (a: inout Self, b: Self) { a = a + b }
    public static func -= (a: inout Self, b: Self) { a = a - b }
    public static func *= (a: inout Self, b: Self) { a = a * b }
    public static func *= (a: inout Self, s: T) { a = a * s }
    public static func /= (a: inout Self, s: T) { a = a / s }
}
public typealias simd_quatd = Quaternion<Double>
public typealias simd_quatf = Quaternion<Float>

extension Matrix3 {
    /// The rotation a unit quaternion is.
    public init(_ q: Quaternion<T>) {
        let v = q.vector, two: T = 2
        let xx = v.x * v.x, yy = v.y * v.y, zz = v.z * v.z, xy = v.x * v.y, xz = v.x * v.z, yz = v.y * v.z
        let wx = v.w * v.x, wy = v.w * v.y, wz = v.w * v.z
        self.init(SIMD3(1 - two * (yy + zz), two * (xy + wz), two * (xz - wy)),
                  SIMD3(two * (xy - wz), 1 - two * (xx + zz), two * (yz + wx)),
                  SIMD3(two * (xz + wy), two * (yz - wx), 1 - two * (xx + yy)))
    }
}
extension Matrix4 {
    /// The rotation a unit quaternion is.
    public init(_ q: Quaternion<T>) { let m = Matrix3(q); self.init(SIMD4(m[0], 0), SIMD4(m[1], 0), SIMD4(m[2], 0), SIMD4(0, 0, 0, 1)) }
}
public func simd_quaternion<T>(_ angle: T, _ axis: SIMD3<T>) -> Quaternion<T> { Quaternion(angle: angle, axis: axis) }
public func simd_quaternion<T>(_ from: SIMD3<T>, _ to: SIMD3<T>) -> Quaternion<T> { Quaternion(from: from, to: to) }
public func simd_mul<T>(_ a: Quaternion<T>, _ b: Quaternion<T>) -> Quaternion<T> { a * b }
public func simd_act<T>(_ q: Quaternion<T>, _ v: SIMD3<T>) -> SIMD3<T> { q.act(v) }
public func simd_normalize<T>(_ q: Quaternion<T>) -> Quaternion<T> { q.normalized }
public func simd_dot<T>(_ a: Quaternion<T>, _ b: Quaternion<T>) -> T { dot(a.vector, b.vector) }
/// Between two unit quaternions, along the shorter arc.
public func simd_slerp<T>(_ a: Quaternion<T>, _ b: Quaternion<T>, _ t: T) -> Quaternion<T> {
    let d = dot(a.vector, b.vector), to = d < 0 ? -b : b, cosine = Double(Swift.min(Swift.abs(d), 1))
    guard cosine < 0.9995 else { return (a + (to - a) * t).normalized }
    let angle = acos(cosine), s = Foundation.sin(angle)
    return a * T(Foundation.sin((1 - Double(t)) * angle) / s) + to * T(Foundation.sin(Double(t) * angle) / s)
}

/// 0 below the first edge, 1 above the second, and 3t² − 2t³ between, as documented.
public func simd_smoothstep(_ low: Float, _ high: Float, _ x: Float) -> Float { let t = Swift.min(Swift.max((x - low) / (high - low), 0), 1); return t * t * (3 - 2 * t) }
public func simd_smoothstep(_ low: Double, _ high: Double, _ x: Double) -> Double { let t = Swift.min(Swift.max((x - low) / (high - low), 0), 1); return t * t * (3 - 2 * t) }
