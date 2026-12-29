// vDSP by its public documentation: each function's own sum, written out. Correct and plain: no vector unit is asked for.
// (Written by a script for Float and Double alike: change both.)
import Foundation

public typealias vDSP_Length = UInt
public typealias vDSP_Stride = Int
public typealias FFTDirection = Int32
public typealias FFTRadix = Int32
public let FFT_FORWARD = 1, FFT_INVERSE = -1, kFFTDirection_Forward = 1, kFFTDirection_Inverse = -1, FFT_RADIX2 = 0, FFT_RADIX3 = 1, FFT_RADIX5 = 2, kFFTRadix2 = 0, kFFTRadix3 = 1, kFFTRadix5 = 2
public let vDSP_HANN_DENORM = 0, vDSP_HALF_WINDOW = 1, vDSP_HANN_NORM = 2
public enum vDSP_DFT_Direction: Int32, Sendable { case FORWARD = 1, INVERSE = -1 }
public typealias FFTSetup = OpaquePointer
public typealias FFTSetupD = OpaquePointer
public typealias vDSP_DFT_Setup = OpaquePointer
public typealias vDSP_DFT_SetupD = OpaquePointer
public struct DSPComplex: Sendable { public var real: Float, imag: Float; public init() { real = 0; imag = 0 }; public init(real: Float, imag: Float) { self.real = real; self.imag = imag } }
public struct DSPDoubleComplex: Sendable { public var real: Double, imag: Double; public init() { real = 0; imag = 0 }; public init(real: Double, imag: Double) { self.real = real; self.imag = imag } }
public struct DSPSplitComplex { public var realp: UnsafeMutablePointer<Float>, imagp: UnsafeMutablePointer<Float>; public init(realp: UnsafeMutablePointer<Float>, imagp: UnsafeMutablePointer<Float>) { self.realp = realp; self.imagp = imagp } }
public struct DSPDoubleSplitComplex { public var realp: UnsafeMutablePointer<Double>, imagp: UnsafeMutablePointer<Double>; public init(realp: UnsafeMutablePointer<Double>, imagp: UnsafeMutablePointer<Double>) { self.realp = realp; self.imagp = imagp } }

public func vDSP_vspdp(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Double(a[i * ia]) } }
public func vDSP_vdpsp(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Float(a[i * ia]) } }

// A cascade of second-order sections: five coefficients each (b0, b1, b2, a1, a2), and two samples kept between them.
public typealias vDSP_biquad_Setup = OpaquePointer
private final class Biquad { let c: [Double]; init(_ c: [Double]) { self.c = c } }
public func vDSP_biquad_CreateSetup(_ coefficients: UnsafePointer<Double>, _ sections: vDSP_Length) -> vDSP_biquad_Setup? { vDSP_biquad_Setup(Unmanaged.passRetained(Biquad((0..<Int(sections) * 5).map { coefficients[$0] })).toOpaque()) }
public func vDSP_biquad_DestroySetup(_ setup: vDSP_biquad_Setup?) { if let setup { Unmanaged<Biquad>.fromOpaque(UnsafeRawPointer(setup)).release() } }
public func vDSP_biquad(_ setup: vDSP_biquad_Setup, _ delay: UnsafeMutablePointer<Float>, _ x: UnsafePointer<Float>, _ ix: vDSP_Stride, _ y: UnsafeMutablePointer<Float>, _ iy: vDSP_Stride, _ n: vDSP_Length) {
    let c = Unmanaged<Biquad>.fromOpaque(UnsafeRawPointer(setup)).takeUnretainedValue().c, count = Int(n); var line = (0..<count).map { x[$0 * ix] }
    for s in 0..<(c.count / 5) {
        let b0 = Float(c[5 * s]), b1 = Float(c[5 * s + 1]), b2 = Float(c[5 * s + 2]), a1 = Float(c[5 * s + 3]), a2 = Float(c[5 * s + 4])
        var x1 = delay[2 * s + 1], x2 = delay[2 * s], y1 = delay[2 * s + 3], y2 = delay[2 * s + 2]
        let kept = (x1, x2)
        for i in 0..<count { let v = line[i], w = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = v; y2 = y1; y1 = w; line[i] = w }
        _ = kept; delay[2 * s + 1] = x1; delay[2 * s] = x2
        if s == c.count / 5 - 1 { delay[2 * s + 3] = y1; delay[2 * s + 2] = y2 }
    }
    for i in 0..<count { y[i * iy] = line[i] }
}

// Whole arrays, a value at a time.
public func vvsqrtf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = a[i].squareRoot() } }
public func vvsqrt(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = a[i].squareRoot() } }
public func vvexpf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = exp(a[i]) } }
public func vvexp(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = exp(a[i]) } }
public func vvlogf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = log(a[i]) } }
public func vvlog(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = log(a[i]) } }
public func vvlog10f(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = log10(a[i]) } }
public func vvlog10(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = log10(a[i]) } }
public func vvsinf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = sin(a[i]) } }
public func vvsin(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = sin(a[i]) } }
public func vvcosf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = cos(a[i]) } }
public func vvcos(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = cos(a[i]) } }
public func vvtanhf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = tanh(a[i]) } }
public func vvtanh(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = tanh(a[i]) } }
public func vvfabsf(_ c: UnsafeMutablePointer<Float>, _ a: UnsafePointer<Float>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = Swift.abs(a[i]) } }
public func vvfabs(_ c: UnsafeMutablePointer<Double>, _ a: UnsafePointer<Double>, _ n: UnsafePointer<Int32>) { for i in 0..<Int(n.pointee) { c[i] = Swift.abs(a[i]) } }

/// The functions over Swift's own collections.
public enum vDSP {
    public enum WindowSequence: Sendable { case hanningNormalized, hanningDenormalized, hamming, blackman }
    public enum Radix: Int32, Sendable { case radix2, radix3, radix5 }
    public static func sum(_ v: some Collection<Float>) -> Float { v.reduce(0, +) }
    public static func sumOfSquares(_ v: some Collection<Float>) -> Float { v.reduce(0) { $0 + $1 * $1 } }
    public static func sumOfMagnitudes(_ v: some Collection<Float>) -> Float { v.reduce(0) { $0 + Swift.abs($1) } }
    public static func mean(_ v: some Collection<Float>) -> Float { v.reduce(0, +) / Float(v.count) }
    public static func meanSquare(_ v: some Collection<Float>) -> Float { v.reduce(0) { $0 + $1 * $1 } / Float(v.count) }
    public static func meanMagnitude(_ v: some Collection<Float>) -> Float { v.reduce(0) { $0 + Swift.abs($1) } / Float(v.count) }
    public static func rootMeanSquare(_ v: some Collection<Float>) -> Float { (v.reduce(0) { $0 + $1 * $1 } / Float(v.count)).squareRoot() }
    public static func maximum(_ v: some Collection<Float>) -> Float { v.max() ?? -.infinity }
    public static func minimum(_ v: some Collection<Float>) -> Float { v.min() ?? .infinity }
    public static func maximumMagnitude(_ v: some Collection<Float>) -> Float { v.reduce(0) { Swift.max($0, Swift.abs($1)) } }
    public static func dot(_ a: some Collection<Float>, _ b: some Collection<Float>) -> Float { zip(a, b).reduce(0) { $0 + $1.0 * $1.1 } }
    public static func distanceSquared(_ a: some Collection<Float>, _ b: some Collection<Float>) -> Float { zip(a, b).reduce(0) { $0 + ($1.0 - $1.1) * ($1.0 - $1.1) } }
    public static func add(_ a: some Collection<Float>, _ b: some Collection<Float>) -> [Float] { zip(a, b).map { $0 + $1 } }
    public static func add(_ a: Float, _ b: some Collection<Float>) -> [Float] { b.map { a + $0 } }
    public static func subtract(_ a: some Collection<Float>, _ b: some Collection<Float>) -> [Float] { zip(a, b).map { $0 - $1 } }
    public static func multiply(_ a: some Collection<Float>, _ b: some Collection<Float>) -> [Float] { zip(a, b).map { $0 * $1 } }
    public static func multiply(_ a: Float, _ b: some Collection<Float>) -> [Float] { b.map { a * $0 } }
    public static func divide(_ a: some Collection<Float>, _ b: some Collection<Float>) -> [Float] { zip(a, b).map { $0 / $1 } }
    public static func divide(_ a: some Collection<Float>, _ b: Float) -> [Float] { a.map { $0 / b } }
    public static func absolute(_ v: some Collection<Float>) -> [Float] { v.map { Swift.abs($0) } }
    public static func square(_ v: some Collection<Float>) -> [Float] { v.map { $0 * $0 } }
    public static func clip(_ v: some Collection<Float>, to bounds: ClosedRange<Float>) -> [Float] { v.map { Swift.min(Swift.max($0, bounds.lowerBound), bounds.upperBound) } }
    public static func amplitudeToDecibels(_ v: some Collection<Float>, zeroReference zero: Float) -> [Float] { v.map { 20 * log10($0 / zero) } }
    public static func powerToDecibels(_ v: some Collection<Float>, zeroReference zero: Float) -> [Float] { v.map { 10 * log10($0 / zero) } }
    public static func window(ofType: Float.Type, usingSequence sequence: WindowSequence, count: Int, isHalfWindow half: Bool) -> [Float] {
        var out = [Float](repeating: 0, count: count); let flag: Int32 = half ? 1 : 0
        switch sequence {
        case .hanningNormalized: vDSP_hann_window(&out, vDSP_Length(count), flag | 2)
        case .hanningDenormalized: vDSP_hann_window(&out, vDSP_Length(count), flag)
        case .hamming: vDSP_hamm_window(&out, vDSP_Length(count), flag)
        case .blackman: vDSP_blkman_window(&out, vDSP_Length(count), flag)
        }
        return out
    }
    public static func sum(_ v: some Collection<Double>) -> Double { v.reduce(0, +) }
    public static func sumOfSquares(_ v: some Collection<Double>) -> Double { v.reduce(0) { $0 + $1 * $1 } }
    public static func sumOfMagnitudes(_ v: some Collection<Double>) -> Double { v.reduce(0) { $0 + Swift.abs($1) } }
    public static func mean(_ v: some Collection<Double>) -> Double { v.reduce(0, +) / Double(v.count) }
    public static func meanSquare(_ v: some Collection<Double>) -> Double { v.reduce(0) { $0 + $1 * $1 } / Double(v.count) }
    public static func meanMagnitude(_ v: some Collection<Double>) -> Double { v.reduce(0) { $0 + Swift.abs($1) } / Double(v.count) }
    public static func rootMeanSquare(_ v: some Collection<Double>) -> Double { (v.reduce(0) { $0 + $1 * $1 } / Double(v.count)).squareRoot() }
    public static func maximum(_ v: some Collection<Double>) -> Double { v.max() ?? -.infinity }
    public static func minimum(_ v: some Collection<Double>) -> Double { v.min() ?? .infinity }
    public static func maximumMagnitude(_ v: some Collection<Double>) -> Double { v.reduce(0) { Swift.max($0, Swift.abs($1)) } }
    public static func dot(_ a: some Collection<Double>, _ b: some Collection<Double>) -> Double { zip(a, b).reduce(0) { $0 + $1.0 * $1.1 } }
    public static func distanceSquared(_ a: some Collection<Double>, _ b: some Collection<Double>) -> Double { zip(a, b).reduce(0) { $0 + ($1.0 - $1.1) * ($1.0 - $1.1) } }
    public static func add(_ a: some Collection<Double>, _ b: some Collection<Double>) -> [Double] { zip(a, b).map { $0 + $1 } }
    public static func add(_ a: Double, _ b: some Collection<Double>) -> [Double] { b.map { a + $0 } }
    public static func subtract(_ a: some Collection<Double>, _ b: some Collection<Double>) -> [Double] { zip(a, b).map { $0 - $1 } }
    public static func multiply(_ a: some Collection<Double>, _ b: some Collection<Double>) -> [Double] { zip(a, b).map { $0 * $1 } }
    public static func multiply(_ a: Double, _ b: some Collection<Double>) -> [Double] { b.map { a * $0 } }
    public static func divide(_ a: some Collection<Double>, _ b: some Collection<Double>) -> [Double] { zip(a, b).map { $0 / $1 } }
    public static func divide(_ a: some Collection<Double>, _ b: Double) -> [Double] { a.map { $0 / b } }
    public static func absolute(_ v: some Collection<Double>) -> [Double] { v.map { Swift.abs($0) } }
    public static func square(_ v: some Collection<Double>) -> [Double] { v.map { $0 * $0 } }
    public static func clip(_ v: some Collection<Double>, to bounds: ClosedRange<Double>) -> [Double] { v.map { Swift.min(Swift.max($0, bounds.lowerBound), bounds.upperBound) } }
    public static func amplitudeToDecibels(_ v: some Collection<Double>, zeroReference zero: Double) -> [Double] { v.map { 20 * log10($0 / zero) } }
    public static func powerToDecibels(_ v: some Collection<Double>, zeroReference zero: Double) -> [Double] { v.map { 10 * log10($0 / zero) } }
    public static func window(ofType: Double.Type, usingSequence sequence: WindowSequence, count: Int, isHalfWindow half: Bool) -> [Double] {
        var out = [Double](repeating: 0, count: count); let flag: Int32 = half ? 1 : 0
        switch sequence {
        case .hanningNormalized: vDSP_hann_windowD(&out, vDSP_Length(count), flag | 2)
        case .hanningDenormalized: vDSP_hann_windowD(&out, vDSP_Length(count), flag)
        case .hamming: vDSP_hamm_windowD(&out, vDSP_Length(count), flag)
        case .blackman: vDSP_blkman_windowD(&out, vDSP_Length(count), flag)
        }
        return out
    }
    /// The transform of a real signal, packed as `vDSP_fft_zrip` packs it.
    public final class FFT<T> {
        let log2n: vDSP_Length, setup = FFTSetup(bitPattern: 1)!
        public init?(log2n: vDSP_Length, radix: Radix, ofType: T.Type) { self.log2n = log2n }
    }
}
extension vDSP.FFT where T == DSPSplitComplex {
    public func forward(input: DSPSplitComplex, output: inout DSPSplitComplex) { withUnsafePointer(to: input) { a in withUnsafePointer(to: output) { vDSP_fft_zrop(setup, a, 1, $0, 1, log2n, 1) } } }
    public func inverse(input: DSPSplitComplex, output: inout DSPSplitComplex) { withUnsafePointer(to: input) { a in withUnsafePointer(to: output) { vDSP_fft_zrop(setup, a, 1, $0, 1, log2n, -1) } } }
}
extension vDSP.FFT where T == DSPDoubleSplitComplex {
    public func forward(input: DSPDoubleSplitComplex, output: inout DSPDoubleSplitComplex) { withUnsafePointer(to: input) { a in withUnsafePointer(to: output) { vDSP_fft_zropD(setup, a, 1, $0, 1, log2n, 1) } } }
    public func inverse(input: DSPDoubleSplitComplex, output: inout DSPDoubleSplitComplex) { withUnsafePointer(to: input) { a in withUnsafePointer(to: output) { vDSP_fft_zropD(setup, a, 1, $0, 1, log2n, -1) } } }
}

// MARK: - Float

public func vDSP_vadd(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] + b[i * ib] } }
/// (C is A less B: B comes first.)
public func vDSP_vsub(_ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] - b[i * ib] } }
public func vDSP_vmul(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] * b[i * ib] } }
/// (C is A by B: B comes first.)
public func vDSP_vdiv(_ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] / b[i * ib] } }
public func vDSP_vma(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafePointer<Float>, _ ic: vDSP_Stride, _ d: UnsafeMutablePointer<Float>, _ id: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { d[i * id] = a[i * ia] * b[i * ib] + c[i * ic] } }
public func vDSP_vsmul(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] * by } }
public func vDSP_vsdiv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] / by } }
public func vDSP_vsadd(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] + by } }
public func vDSP_vsma(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ c: UnsafePointer<Float>, _ ic: vDSP_Stride, _ d: UnsafeMutablePointer<Float>, _ id: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { d[i * id] = a[i * ia] * by + c[i * ic] } }
public func vDSP_vsmsa(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ c: UnsafePointer<Float>, _ d: UnsafeMutablePointer<Float>, _ id: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee, more = c.pointee; for i in 0..<Int(n) { d[i * id] = a[i * ia] * by + more } }
public func vDSP_vabs(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.abs(a[i * ia]) } }
public func vDSP_vneg(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = -a[i * ia] } }
public func vDSP_vsq(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] * a[i * ia] } }
public func vDSP_vmax(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.max(a[i * ia], b[i * ib]) } }
public func vDSP_vmin(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.min(a[i * ia], b[i * ib]) } }
public func vDSP_vclip(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ low: UnsafePointer<Float>, _ high: UnsafePointer<Float>, _ d: UnsafeMutablePointer<Float>, _ id: vDSP_Stride, _ n: vDSP_Length) { let l = low.pointee, h = high.pointee; for i in 0..<Int(n) { d[i * id] = Swift.min(Swift.max(a[i * ia], l), h) } }
public func vDSP_vclr(_ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = 0 } }
public func vDSP_vfill(_ a: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a.pointee } }
public func vDSP_vramp(_ a: UnsafePointer<Float>, _ b: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a.pointee + Float(i) * b.pointee } }
public func vDSP_vrvrs(_ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let n = Int(n); for i in 0..<(n / 2) { let t = c[i * ic]; c[i * ic] = c[(n - 1 - i) * ic]; c[(n - 1 - i) * ic] = t } }
/// Decibels: 20 (`flag` 1, an amplitude) or 10 (0, a power) times the logarithm of each by the zero reference.
public func vDSP_vdbcon(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ zero: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ flag: UInt32) { let z = zero.pointee; for i in 0..<Int(n) { c[i * ic] = (flag == 1 ? 20 : 10) * log10(a[i * ia] / z) } }
public func vDSP_vgenp(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ m: vDSP_Length) {
    var k = 0; let m = Int(m)
    for i in 0..<Int(n) {
        let x = Float(i); while k < m - 1, x > b[(k + 1) * ib] { k += 1 }
        if x <= b[0] { c[i * ic] = a[0] } else if k >= m - 1 { c[i * ic] = a[(m - 1) * ia] } else { let from = b[k * ib], to = b[(k + 1) * ib]; c[i * ic] = a[k * ia] + (a[(k + 1) * ia] - a[k * ia]) * (x - from) / (to - from) }
    }
}
public func vDSP_vlint(_ a: UnsafePointer<Float>, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ m: vDSP_Length) { for i in 0..<Int(n) { let at = b[i * ib], k = Int(at), f = at - Float(k); c[i * ic] = a[k] + (f == 0 ? 0 : f * (a[k + 1] - a[k])) } }
public func vDSP_mtrans(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ m: vDSP_Length, _ n: vDSP_Length) { let m = Int(m), n = Int(n); for i in 0..<m { for j in 0..<n { c[(i * n + j) * ic] = a[(j * m + i) * ia] } } }
/// M by P, and P by N.
public func vDSP_mmul(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ m: vDSP_Length, _ n: vDSP_Length, _ p: vDSP_Length) {
    let m = Int(m), n = Int(n), p = Int(p)
    for i in 0..<m { for j in 0..<n { var s: Float = 0; for k in 0..<p { s += a[(i * p + k) * ia] * b[(k * n + j) * ib] }; c[(i * n + j) * ic] = s } }
}
public func vDSP_dotpr(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ b: UnsafePointer<Float>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s: Float = 0; for i in 0..<Int(n) { s += a[i * ia] * b[i * ib] }; c.pointee = s }
/// The filter's stride is 1 for a correlation, and -1, from its last, for a convolution.
public func vDSP_conv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ f: UnsafePointer<Float>, _ jf: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ p: vDSP_Length) { for i in 0..<Int(n) { var s: Float = 0; for k in 0..<Int(p) { s += a[(i + k) * ia] * f[k * jf] }; c[i * ic] = s } }
public func vDSP_desamp(_ a: UnsafePointer<Float>, _ by: vDSP_Stride, _ f: UnsafePointer<Float>, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length, _ p: vDSP_Length) { for i in 0..<Int(n) { var s: Float = 0; for k in 0..<Int(p) { s += a[i * by + k] * f[k] }; c[i] = s } }
public func vDSP_sve(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s: Float = 0; for i in 0..<Int(n) { s += a[i * ia] }; c.pointee = s }
public func vDSP_svesq(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s: Float = 0; for i in 0..<Int(n) { s += a[i * ia] * a[i * ia] }; c.pointee = s }
public func vDSP_svemg(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s: Float = 0; for i in 0..<Int(n) { s += Swift.abs(a[i * ia]) }; c.pointee = s }
public func vDSP_meanv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { vDSP_sve(a, ia, c, n); c.pointee /= Float(n) }
public func vDSP_meamgv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { vDSP_svemg(a, ia, c, n); c.pointee /= Float(n) }
public func vDSP_measqv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { vDSP_svesq(a, ia, c, n); c.pointee /= Float(n) }
public func vDSP_rmsqv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { vDSP_measqv(a, ia, c, n); c.pointee = c.pointee.squareRoot() }
public func vDSP_maxv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s = -Float.infinity; for i in 0..<Int(n) { s = Swift.max(s, a[i * ia]) }; c.pointee = s }
public func vDSP_minv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s = Float.infinity; for i in 0..<Int(n) { s = Swift.min(s, a[i * ia]) }; c.pointee = s }
public func vDSP_maxmgv(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length) { var s: Float = 0; for i in 0..<Int(n) { s = Swift.max(s, Swift.abs(a[i * ia])) }; c.pointee = s }
public func vDSP_maxvi(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ at: UnsafeMutablePointer<vDSP_Length>, _ n: vDSP_Length) { var s = -Float.infinity, k = 0; for i in 0..<Int(n) where a[i * ia] > s { s = a[i * ia]; k = i * ia }; c.pointee = s; at.pointee = vDSP_Length(k) }
public func vDSP_minvi(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ at: UnsafeMutablePointer<vDSP_Length>, _ n: vDSP_Length) { var s = Float.infinity, k = 0; for i in 0..<Int(n) where a[i * ia] < s { s = a[i * ia]; k = i * ia }; c.pointee = s; at.pointee = vDSP_Length(k) }
public func vDSP_normalize(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>?, _ ic: vDSP_Stride, _ mean: UnsafeMutablePointer<Float>, _ deviation: UnsafeMutablePointer<Float>, _ n: vDSP_Length) {
    var m: Float = 0, q: Float = 0; vDSP_meanv(a, ia, &m, n); vDSP_measqv(a, ia, &q, n); let d = Swift.max(0, q - m * m).squareRoot()
    mean.pointee = m; deviation.pointee = d; if let c { for i in 0..<Int(n) { c[i * ic] = (a[i * ia] - m) / d } }
}

// Windows: of N, periodic, or its first half alone.
private func window(_ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length, _ flag: Int32, _ of: (Float) -> Float) { let n = Int(n), scale = 2 * Float.pi / Float(n); for i in 0..<(flag & 1 != 0 ? (n + 1) / 2 : n) { c[i] = of(Float(i) * scale) } }
/// (Normalised so that a sine's power stays what it was.)
public func vDSP_hann_window(_ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length, _ flag: Int32) { let by: Float = flag & 2 != 0 ? 0.8165 : 0.5; window(c, n, flag) { by * (1 - cos($0)) } }
public func vDSP_hamm_window(_ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length, _ flag: Int32) { window(c, n, flag) { 0.54 - 0.46 * cos($0) } }
public func vDSP_blkman_window(_ c: UnsafeMutablePointer<Float>, _ n: vDSP_Length, _ flag: Int32) { window(c, n, flag) { 0.42 - 0.5 * cos($0) + 0.08 * cos(2 * $0) } }

// Whole numbers.
public func vDSP_vflt8(_ a: UnsafePointer<Int8>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Float(a[i * ia]) } }
public func vDSP_vfltu8(_ a: UnsafePointer<UInt8>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Float(a[i * ia]) } }
public func vDSP_vflt16(_ a: UnsafePointer<Int16>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Float(a[i * ia]) } }
public func vDSP_vflt32(_ a: UnsafePointer<Int32>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Float(a[i * ia]) } }
public func vDSP_vfix16(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Int16>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Int16(Swift.max(-32768, Swift.min(32767, a[i * ia]))) } }
public func vDSP_vfix32(_ a: UnsafePointer<Float>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Int32>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Int32(clamping: Int64(a[i * ia])) } }

// DSPComplex numbers, their parts apart. (The interleaved ones' stride counts parts, two to a number.)
public func vDSP_ctoz(_ c: UnsafePointer<DSPComplex>, _ ic: vDSP_Stride, _ z: UnsafePointer<DSPSplitComplex>, _ iz: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { z.pointee.realp[i * iz] = c[i * ic / 2].real; z.pointee.imagp[i * iz] = c[i * ic / 2].imag } }
public func vDSP_ztoc(_ z: UnsafePointer<DSPSplitComplex>, _ iz: vDSP_Stride, _ c: UnsafeMutablePointer<DSPComplex>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic / 2] = DSPComplex(real: z.pointee.realp[i * iz], imag: z.pointee.imagp[i * iz]) } }
public func vDSP_zvmags(_ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let r = a.pointee.realp, m = a.pointee.imagp; for i in 0..<Int(n) { c[i * ic] = r[i * ia] * r[i * ia] + m[i * ia] * m[i * ia] } }
public func vDSP_zvabs(_ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { vDSP_zvmags(a, ia, c, ic, n); for i in 0..<Int(n) { c[i * ic] = c[i * ic].squareRoot() } }
public func vDSP_zvphas(_ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Float>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = atan2(a.pointee.imagp[i * ia], a.pointee.realp[i * ia]) } }
/// The second by the first, or by its conjugate (-1).
public func vDSP_zvmul(_ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ b: UnsafePointer<DSPSplitComplex>, _ ib: vDSP_Stride, _ c: UnsafePointer<DSPSplitComplex>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ conjugate: Int32) {
    for i in 0..<Int(n) { let ar = a.pointee.realp[i * ia], ai = Float(conjugate) * a.pointee.imagp[i * ia], br = b.pointee.realp[i * ib], bi = b.pointee.imagp[i * ib]; c.pointee.realp[i * ic] = ar * br - ai * bi; c.pointee.imagp[i * ic] = ar * bi + ai * br }
}

/// The transform of any length, unscaled: by halves while they are whole, and by the sum for what is left.
private func transform(_ re: [Float], _ im: [Float], inverse: Bool) -> ([Float], [Float]) {
    let n = re.count, turn: Float = (inverse ? 2 : -2) * Float.pi / Float(n); if n <= 1 { return (re, im) }
    var r = [Float](repeating: 0, count: n), m = r
    if n % 2 == 1 {
        for k in 0..<n { for j in 0..<n { let c = cos(turn * Float(j * k % n)), s = sin(turn * Float(j * k % n)); r[k] += re[j] * c - im[j] * s; m[k] += re[j] * s + im[j] * c } }
        return (r, m)
    }
    let h = n / 2, even = transform((0..<h).map { re[2 * $0] }, (0..<h).map { im[2 * $0] }, inverse: inverse), odd = transform((0..<h).map { re[2 * $0 + 1] }, (0..<h).map { im[2 * $0 + 1] }, inverse: inverse)
    for k in 0..<h {
        let c = cos(turn * Float(k)), s = sin(turn * Float(k)), x = odd.0[k] * c - odd.1[k] * s, y = odd.0[k] * s + odd.1[k] * c
        r[k] = even.0[k] + x; m[k] = even.1[k] + y; r[k + h] = even.0[k] - x; m[k + h] = even.1[k] - y
    }
    return (r, m)
}
public func vDSP_create_fftsetup(_ log2n: vDSP_Length, _ radix: FFTRadix) -> FFTSetup? { FFTSetup(bitPattern: 1 + Int(log2n)) }
public func vDSP_destroy_fftsetup(_ setup: FFTSetup?) {}
public func vDSP_fft_zop(_ setup: FFTSetup, _ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafePointer<DSPSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) {
    let n = 1 << Int(log2n), out = transform((0..<n).map { a.pointee.realp[$0 * ia] }, (0..<n).map { a.pointee.imagp[$0 * ia] }, inverse: direction < 0)
    for i in 0..<n { c.pointee.realp[i * ic] = out.0[i]; c.pointee.imagp[i * ic] = out.1[i] }
}
public func vDSP_fft_zip(_ setup: FFTSetup, _ c: UnsafePointer<DSPSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) { vDSP_fft_zop(setup, c, ic, c, ic, log2n, direction) }
/// A real signal, its even samples in the real parts and its odd ones in the others: twice its transform, the last
/// value's real part in the first's imaginary one; and back from that, unscaled.
public func vDSP_fft_zrop(_ setup: FFTSetup, _ a: UnsafePointer<DSPSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafePointer<DSPSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) {
    let n = 1 << Int(log2n), h = n / 2, r = a.pointee.realp, m = a.pointee.imagp, toR = c.pointee.realp, toM = c.pointee.imagp
    if direction > 0 {
        let out = transform((0..<n).map { $0 % 2 == 0 ? r[$0 / 2 * ia] : m[$0 / 2 * ia] }, [Float](repeating: 0, count: n), inverse: false)
        for i in 0..<h { toR[i * ic] = 2 * out.0[i]; toM[i * ic] = 2 * out.1[i] }
        toM[0] = 2 * out.0[h]
    } else {
        var re = [Float](repeating: 0, count: n), im = re
        re[0] = r[0]; re[h] = m[0]
        for i in 1..<Swift.max(1, h) { re[i] = r[i * ia]; im[i] = m[i * ia]; re[n - i] = re[i]; im[n - i] = -im[i] }
        let out = transform(re, im, inverse: true).0
        for i in 0..<h { toR[i * ic] = out[2 * i]; toM[i * ic] = out[2 * i + 1] }
    }
}
public func vDSP_fft_zrip(_ setup: FFTSetup, _ c: UnsafePointer<DSPSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) { vDSP_fft_zrop(setup, c, ic, c, ic, log2n, direction) }

private final class DFTPlan { let n: Int, inverse: Bool, real: Bool; init(_ n: Int, _ inverse: Bool, _ real: Bool) { self.n = n; self.inverse = inverse; self.real = real } }
public func vDSP_DFT_zop_CreateSetup(_ previous: vDSP_DFT_Setup?, _ n: vDSP_Length, _ direction: vDSP_DFT_Direction) -> vDSP_DFT_Setup? { vDSP_DFT_Setup(Unmanaged.passRetained(DFTPlan(Int(n), direction == .INVERSE, false)).toOpaque()) }
public func vDSP_DFT_zrop_CreateSetup(_ previous: vDSP_DFT_Setup?, _ n: vDSP_Length, _ direction: vDSP_DFT_Direction) -> vDSP_DFT_Setup? { vDSP_DFT_Setup(Unmanaged.passRetained(DFTPlan(Int(n), direction == .INVERSE, true)).toOpaque()) }
public func vDSP_DFT_DestroySetup(_ setup: vDSP_DFT_Setup?) { if let setup { Unmanaged<DFTPlan>.fromOpaque(UnsafeRawPointer(setup)).release() } }
public func vDSP_DFT_Execute(_ setup: vDSP_DFT_Setup, _ ir: UnsafePointer<Float>, _ ii: UnsafePointer<Float>, _ or: UnsafeMutablePointer<Float>, _ oi: UnsafeMutablePointer<Float>) {
    let plan = Unmanaged<DFTPlan>.fromOpaque(UnsafeRawPointer(setup)).takeUnretainedValue(), n = plan.n
    if plan.real {
        let h = n / 2
        if plan.inverse {
            var re = [Float](repeating: 0, count: n), im = re; re[0] = ir[0]; re[h] = ii[0]
            for i in 1..<Swift.max(1, h) { re[i] = ir[i]; im[i] = ii[i]; re[n - i] = re[i]; im[n - i] = -im[i] }
            let out = transform(re, im, inverse: true).0; for i in 0..<h { or[i] = out[2 * i]; oi[i] = out[2 * i + 1] }
        } else {
            let out = transform((0..<n).map { $0 % 2 == 0 ? ir[$0 / 2] : ii[$0 / 2] }, [Float](repeating: 0, count: n), inverse: false)
            for i in 0..<h { or[i] = 2 * out.0[i]; oi[i] = 2 * out.1[i] }; oi[0] = 2 * out.0[h]
        }
        return
    }
    let out = transform((0..<n).map { ir[$0] }, (0..<n).map { ii[$0] }, inverse: plan.inverse)
    for i in 0..<n { or[i] = out.0[i]; oi[i] = out.1[i] }
}

// MARK: - Double

public func vDSP_vaddD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] + b[i * ib] } }
/// (C is A less B: B comes first.)
public func vDSP_vsubD(_ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] - b[i * ib] } }
public func vDSP_vmulD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] * b[i * ib] } }
/// (C is A by B: B comes first.)
public func vDSP_vdivD(_ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] / b[i * ib] } }
public func vDSP_vmaD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafePointer<Double>, _ ic: vDSP_Stride, _ d: UnsafeMutablePointer<Double>, _ id: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { d[i * id] = a[i * ia] * b[i * ib] + c[i * ic] } }
public func vDSP_vsmulD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] * by } }
public func vDSP_vsdivD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] / by } }
public func vDSP_vsaddD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { c[i * ic] = a[i * ia] + by } }
public func vDSP_vsmaD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ c: UnsafePointer<Double>, _ ic: vDSP_Stride, _ d: UnsafeMutablePointer<Double>, _ id: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee; for i in 0..<Int(n) { d[i * id] = a[i * ia] * by + c[i * ic] } }
public func vDSP_vsmsaD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ c: UnsafePointer<Double>, _ d: UnsafeMutablePointer<Double>, _ id: vDSP_Stride, _ n: vDSP_Length) { let by = b.pointee, more = c.pointee; for i in 0..<Int(n) { d[i * id] = a[i * ia] * by + more } }
public func vDSP_vabsD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.abs(a[i * ia]) } }
public func vDSP_vnegD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = -a[i * ia] } }
public func vDSP_vsqD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a[i * ia] * a[i * ia] } }
public func vDSP_vmaxD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.max(a[i * ia], b[i * ib]) } }
public func vDSP_vminD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Swift.min(a[i * ia], b[i * ib]) } }
public func vDSP_vclipD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ low: UnsafePointer<Double>, _ high: UnsafePointer<Double>, _ d: UnsafeMutablePointer<Double>, _ id: vDSP_Stride, _ n: vDSP_Length) { let l = low.pointee, h = high.pointee; for i in 0..<Int(n) { d[i * id] = Swift.min(Swift.max(a[i * ia], l), h) } }
public func vDSP_vclrD(_ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = 0 } }
public func vDSP_vfillD(_ a: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a.pointee } }
public func vDSP_vrampD(_ a: UnsafePointer<Double>, _ b: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = a.pointee + Double(i) * b.pointee } }
public func vDSP_vrvrsD(_ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let n = Int(n); for i in 0..<(n / 2) { let t = c[i * ic]; c[i * ic] = c[(n - 1 - i) * ic]; c[(n - 1 - i) * ic] = t } }
/// Decibels: 20 (`flag` 1, an amplitude) or 10 (0, a power) times the logarithm of each by the zero reference.
public func vDSP_vdbconD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ zero: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ flag: UInt32) { let z = zero.pointee; for i in 0..<Int(n) { c[i * ic] = (flag == 1 ? 20 : 10) * log10(a[i * ia] / z) } }
public func vDSP_vgenpD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ m: vDSP_Length) {
    var k = 0; let m = Int(m)
    for i in 0..<Int(n) {
        let x = Double(i); while k < m - 1, x > b[(k + 1) * ib] { k += 1 }
        if x <= b[0] { c[i * ic] = a[0] } else if k >= m - 1 { c[i * ic] = a[(m - 1) * ia] } else { let from = b[k * ib], to = b[(k + 1) * ib]; c[i * ic] = a[k * ia] + (a[(k + 1) * ia] - a[k * ia]) * (x - from) / (to - from) }
    }
}
public func vDSP_vlintD(_ a: UnsafePointer<Double>, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ m: vDSP_Length) { for i in 0..<Int(n) { let at = b[i * ib], k = Int(at), f = at - Double(k); c[i * ic] = a[k] + (f == 0 ? 0 : f * (a[k + 1] - a[k])) } }
public func vDSP_mtransD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ m: vDSP_Length, _ n: vDSP_Length) { let m = Int(m), n = Int(n); for i in 0..<m { for j in 0..<n { c[(i * n + j) * ic] = a[(j * m + i) * ia] } } }
/// M by P, and P by N.
public func vDSP_mmulD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ m: vDSP_Length, _ n: vDSP_Length, _ p: vDSP_Length) {
    let m = Int(m), n = Int(n), p = Int(p)
    for i in 0..<m { for j in 0..<n { var s: Double = 0; for k in 0..<p { s += a[(i * p + k) * ia] * b[(k * n + j) * ib] }; c[(i * n + j) * ic] = s } }
}
public func vDSP_dotprD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ b: UnsafePointer<Double>, _ ib: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s: Double = 0; for i in 0..<Int(n) { s += a[i * ia] * b[i * ib] }; c.pointee = s }
/// The filter's stride is 1 for a correlation, and -1, from its last, for a convolution.
public func vDSP_convD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ f: UnsafePointer<Double>, _ jf: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ p: vDSP_Length) { for i in 0..<Int(n) { var s: Double = 0; for k in 0..<Int(p) { s += a[(i + k) * ia] * f[k * jf] }; c[i * ic] = s } }
public func vDSP_desampD(_ a: UnsafePointer<Double>, _ by: vDSP_Stride, _ f: UnsafePointer<Double>, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length, _ p: vDSP_Length) { for i in 0..<Int(n) { var s: Double = 0; for k in 0..<Int(p) { s += a[i * by + k] * f[k] }; c[i] = s } }
public func vDSP_sveD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s: Double = 0; for i in 0..<Int(n) { s += a[i * ia] }; c.pointee = s }
public func vDSP_svesqD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s: Double = 0; for i in 0..<Int(n) { s += a[i * ia] * a[i * ia] }; c.pointee = s }
public func vDSP_svemgD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s: Double = 0; for i in 0..<Int(n) { s += Swift.abs(a[i * ia]) }; c.pointee = s }
public func vDSP_meanvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { vDSP_sveD(a, ia, c, n); c.pointee /= Double(n) }
public func vDSP_meamgvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { vDSP_svemgD(a, ia, c, n); c.pointee /= Double(n) }
public func vDSP_measqvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { vDSP_svesqD(a, ia, c, n); c.pointee /= Double(n) }
public func vDSP_rmsqvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { vDSP_measqvD(a, ia, c, n); c.pointee = c.pointee.squareRoot() }
public func vDSP_maxvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s = -Double.infinity; for i in 0..<Int(n) { s = Swift.max(s, a[i * ia]) }; c.pointee = s }
public func vDSP_minvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s = Double.infinity; for i in 0..<Int(n) { s = Swift.min(s, a[i * ia]) }; c.pointee = s }
public func vDSP_maxmgvD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length) { var s: Double = 0; for i in 0..<Int(n) { s = Swift.max(s, Swift.abs(a[i * ia])) }; c.pointee = s }
public func vDSP_maxviD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ at: UnsafeMutablePointer<vDSP_Length>, _ n: vDSP_Length) { var s = -Double.infinity, k = 0; for i in 0..<Int(n) where a[i * ia] > s { s = a[i * ia]; k = i * ia }; c.pointee = s; at.pointee = vDSP_Length(k) }
public func vDSP_minviD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ at: UnsafeMutablePointer<vDSP_Length>, _ n: vDSP_Length) { var s = Double.infinity, k = 0; for i in 0..<Int(n) where a[i * ia] < s { s = a[i * ia]; k = i * ia }; c.pointee = s; at.pointee = vDSP_Length(k) }
public func vDSP_normalizeD(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>?, _ ic: vDSP_Stride, _ mean: UnsafeMutablePointer<Double>, _ deviation: UnsafeMutablePointer<Double>, _ n: vDSP_Length) {
    var m: Double = 0, q: Double = 0; vDSP_meanvD(a, ia, &m, n); vDSP_measqvD(a, ia, &q, n); let d = Swift.max(0, q - m * m).squareRoot()
    mean.pointee = m; deviation.pointee = d; if let c { for i in 0..<Int(n) { c[i * ic] = (a[i * ia] - m) / d } }
}

// Windows: of N, periodic, or its first half alone.
private func window(_ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length, _ flag: Int32, _ of: (Double) -> Double) { let n = Int(n), scale = 2 * Double.pi / Double(n); for i in 0..<(flag & 1 != 0 ? (n + 1) / 2 : n) { c[i] = of(Double(i) * scale) } }
/// (Normalised so that a sine's power stays what it was.)
public func vDSP_hann_windowD(_ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length, _ flag: Int32) { let by: Double = flag & 2 != 0 ? 0.8165 : 0.5; window(c, n, flag) { by * (1 - cos($0)) } }
public func vDSP_hamm_windowD(_ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length, _ flag: Int32) { window(c, n, flag) { 0.54 - 0.46 * cos($0) } }
public func vDSP_blkman_windowD(_ c: UnsafeMutablePointer<Double>, _ n: vDSP_Length, _ flag: Int32) { window(c, n, flag) { 0.42 - 0.5 * cos($0) + 0.08 * cos(2 * $0) } }

// Whole numbers.
public func vDSP_vflt8D(_ a: UnsafePointer<Int8>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Double(a[i * ia]) } }
public func vDSP_vfltu8D(_ a: UnsafePointer<UInt8>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Double(a[i * ia]) } }
public func vDSP_vflt16D(_ a: UnsafePointer<Int16>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Double(a[i * ia]) } }
public func vDSP_vflt32D(_ a: UnsafePointer<Int32>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Double(a[i * ia]) } }
public func vDSP_vfix16D(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Int16>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Int16(Swift.max(-32768, Swift.min(32767, a[i * ia]))) } }
public func vDSP_vfix32D(_ a: UnsafePointer<Double>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Int32>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = Int32(clamping: Int64(a[i * ia])) } }

// DSPDoubleComplex numbers, their parts apart. (The interleaved ones' stride counts parts, two to a number.)
public func vDSP_ctozD(_ c: UnsafePointer<DSPDoubleComplex>, _ ic: vDSP_Stride, _ z: UnsafePointer<DSPDoubleSplitComplex>, _ iz: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { z.pointee.realp[i * iz] = c[i * ic / 2].real; z.pointee.imagp[i * iz] = c[i * ic / 2].imag } }
public func vDSP_ztocD(_ z: UnsafePointer<DSPDoubleSplitComplex>, _ iz: vDSP_Stride, _ c: UnsafeMutablePointer<DSPDoubleComplex>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic / 2] = DSPDoubleComplex(real: z.pointee.realp[i * iz], imag: z.pointee.imagp[i * iz]) } }
public func vDSP_zvmagsD(_ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { let r = a.pointee.realp, m = a.pointee.imagp; for i in 0..<Int(n) { c[i * ic] = r[i * ia] * r[i * ia] + m[i * ia] * m[i * ia] } }
public func vDSP_zvabsD(_ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { vDSP_zvmagsD(a, ia, c, ic, n); for i in 0..<Int(n) { c[i * ic] = c[i * ic].squareRoot() } }
public func vDSP_zvphasD(_ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafeMutablePointer<Double>, _ ic: vDSP_Stride, _ n: vDSP_Length) { for i in 0..<Int(n) { c[i * ic] = atan2(a.pointee.imagp[i * ia], a.pointee.realp[i * ia]) } }
/// The second by the first, or by its conjugate (-1).
public func vDSP_zvmulD(_ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ b: UnsafePointer<DSPDoubleSplitComplex>, _ ib: vDSP_Stride, _ c: UnsafePointer<DSPDoubleSplitComplex>, _ ic: vDSP_Stride, _ n: vDSP_Length, _ conjugate: Int32) {
    for i in 0..<Int(n) { let ar = a.pointee.realp[i * ia], ai = Double(conjugate) * a.pointee.imagp[i * ia], br = b.pointee.realp[i * ib], bi = b.pointee.imagp[i * ib]; c.pointee.realp[i * ic] = ar * br - ai * bi; c.pointee.imagp[i * ic] = ar * bi + ai * br }
}

/// The transform of any length, unscaled: by halves while they are whole, and by the sum for what is left.
private func transform(_ re: [Double], _ im: [Double], inverse: Bool) -> ([Double], [Double]) {
    let n = re.count, turn: Double = (inverse ? 2 : -2) * Double.pi / Double(n); if n <= 1 { return (re, im) }
    var r = [Double](repeating: 0, count: n), m = r
    if n % 2 == 1 {
        for k in 0..<n { for j in 0..<n { let c = cos(turn * Double(j * k % n)), s = sin(turn * Double(j * k % n)); r[k] += re[j] * c - im[j] * s; m[k] += re[j] * s + im[j] * c } }
        return (r, m)
    }
    let h = n / 2, even = transform((0..<h).map { re[2 * $0] }, (0..<h).map { im[2 * $0] }, inverse: inverse), odd = transform((0..<h).map { re[2 * $0 + 1] }, (0..<h).map { im[2 * $0 + 1] }, inverse: inverse)
    for k in 0..<h {
        let c = cos(turn * Double(k)), s = sin(turn * Double(k)), x = odd.0[k] * c - odd.1[k] * s, y = odd.0[k] * s + odd.1[k] * c
        r[k] = even.0[k] + x; m[k] = even.1[k] + y; r[k + h] = even.0[k] - x; m[k + h] = even.1[k] - y
    }
    return (r, m)
}
public func vDSP_create_fftsetupD(_ log2n: vDSP_Length, _ radix: FFTRadix) -> FFTSetupD? { FFTSetupD(bitPattern: 1 + Int(log2n)) }
public func vDSP_destroy_fftsetupD(_ setup: FFTSetupD?) {}
public func vDSP_fft_zopD(_ setup: FFTSetupD, _ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafePointer<DSPDoubleSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) {
    let n = 1 << Int(log2n), out = transform((0..<n).map { a.pointee.realp[$0 * ia] }, (0..<n).map { a.pointee.imagp[$0 * ia] }, inverse: direction < 0)
    for i in 0..<n { c.pointee.realp[i * ic] = out.0[i]; c.pointee.imagp[i * ic] = out.1[i] }
}
public func vDSP_fft_zipD(_ setup: FFTSetupD, _ c: UnsafePointer<DSPDoubleSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) { vDSP_fft_zopD(setup, c, ic, c, ic, log2n, direction) }
/// A real signal, its even samples in the real parts and its odd ones in the others: twice its transform, the last
/// value's real part in the first's imaginary one; and back from that, unscaled.
public func vDSP_fft_zropD(_ setup: FFTSetupD, _ a: UnsafePointer<DSPDoubleSplitComplex>, _ ia: vDSP_Stride, _ c: UnsafePointer<DSPDoubleSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) {
    let n = 1 << Int(log2n), h = n / 2, r = a.pointee.realp, m = a.pointee.imagp, toR = c.pointee.realp, toM = c.pointee.imagp
    if direction > 0 {
        let out = transform((0..<n).map { $0 % 2 == 0 ? r[$0 / 2 * ia] : m[$0 / 2 * ia] }, [Double](repeating: 0, count: n), inverse: false)
        for i in 0..<h { toR[i * ic] = 2 * out.0[i]; toM[i * ic] = 2 * out.1[i] }
        toM[0] = 2 * out.0[h]
    } else {
        var re = [Double](repeating: 0, count: n), im = re
        re[0] = r[0]; re[h] = m[0]
        for i in 1..<Swift.max(1, h) { re[i] = r[i * ia]; im[i] = m[i * ia]; re[n - i] = re[i]; im[n - i] = -im[i] }
        let out = transform(re, im, inverse: true).0
        for i in 0..<h { toR[i * ic] = out[2 * i]; toM[i * ic] = out[2 * i + 1] }
    }
}
public func vDSP_fft_zripD(_ setup: FFTSetupD, _ c: UnsafePointer<DSPDoubleSplitComplex>, _ ic: vDSP_Stride, _ log2n: vDSP_Length, _ direction: FFTDirection) { vDSP_fft_zropD(setup, c, ic, c, ic, log2n, direction) }

private final class DFTDPlan { let n: Int, inverse: Bool, real: Bool; init(_ n: Int, _ inverse: Bool, _ real: Bool) { self.n = n; self.inverse = inverse; self.real = real } }
public func vDSP_DFT_zop_CreateSetupD(_ previous: vDSP_DFT_SetupD?, _ n: vDSP_Length, _ direction: vDSP_DFT_Direction) -> vDSP_DFT_SetupD? { vDSP_DFT_SetupD(Unmanaged.passRetained(DFTDPlan(Int(n), direction == .INVERSE, false)).toOpaque()) }
public func vDSP_DFT_zrop_CreateSetupD(_ previous: vDSP_DFT_SetupD?, _ n: vDSP_Length, _ direction: vDSP_DFT_Direction) -> vDSP_DFT_SetupD? { vDSP_DFT_SetupD(Unmanaged.passRetained(DFTDPlan(Int(n), direction == .INVERSE, true)).toOpaque()) }
public func vDSP_DFT_DestroySetupD(_ setup: vDSP_DFT_SetupD?) { if let setup { Unmanaged<DFTDPlan>.fromOpaque(UnsafeRawPointer(setup)).release() } }
public func vDSP_DFT_ExecuteD(_ setup: vDSP_DFT_SetupD, _ ir: UnsafePointer<Double>, _ ii: UnsafePointer<Double>, _ or: UnsafeMutablePointer<Double>, _ oi: UnsafeMutablePointer<Double>) {
    let plan = Unmanaged<DFTDPlan>.fromOpaque(UnsafeRawPointer(setup)).takeUnretainedValue(), n = plan.n
    if plan.real {
        let h = n / 2
        if plan.inverse {
            var re = [Double](repeating: 0, count: n), im = re; re[0] = ir[0]; re[h] = ii[0]
            for i in 1..<Swift.max(1, h) { re[i] = ir[i]; im[i] = ii[i]; re[n - i] = re[i]; im[n - i] = -im[i] }
            let out = transform(re, im, inverse: true).0; for i in 0..<h { or[i] = out[2 * i]; oi[i] = out[2 * i + 1] }
        } else {
            let out = transform((0..<n).map { $0 % 2 == 0 ? ir[$0 / 2] : ii[$0 / 2] }, [Double](repeating: 0, count: n), inverse: false)
            for i in 0..<h { or[i] = 2 * out.0[i]; oi[i] = 2 * out.1[i] }; oi[0] = 2 * out.0[h]
        }
        return
    }
    let out = transform((0..<n).map { ir[$0] }, (0..<n).map { ii[$0] }, inverse: plan.inverse)
    for i in 0..<n { or[i] = out.0[i]; oi[i] = out.1[i] }
}
