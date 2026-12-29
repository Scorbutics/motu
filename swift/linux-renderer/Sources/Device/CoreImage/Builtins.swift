// CIFilterBuiltins: the filters by their own names (Core Image Filter Reference), over CIFilter's inputs by key. Which are
// run is Behaviour.swift's to say. (The QR code's and the false colour's: Values.swift.)
import AppleAdditions
import Foundation
public protocol CISepiaTone: CIFilterProtocol { var inputImage: CIImage? { get set }; var intensity: Float { get set } }
private final class CISepiaToneFilter: CIFilter, CISepiaTone {
    override init() { super.init(); name = "CISepiaTone" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var intensity: Float { get { number("inputIntensity", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIColorControls: CIFilterProtocol { var inputImage: CIImage? { get set }; var saturation: Float { get set }; var brightness: Float { get set }; var contrast: Float { get set } }
private final class CIColorControlsFilter: CIFilter, CIColorControls {
    override init() { super.init(); name = "CIColorControls" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var saturation: Float { get { number("inputSaturation", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputSaturation") } }
    var brightness: Float { get { number("inputBrightness", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputBrightness") } }
    var contrast: Float { get { number("inputContrast", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputContrast") } }
}
public protocol CIExposureAdjust: CIFilterProtocol { var inputImage: CIImage? { get set }; var EV: Float { get set } }
private final class CIExposureAdjustFilter: CIFilter, CIExposureAdjust {
    override init() { super.init(); name = "CIExposureAdjust" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var EV: Float { get { number("inputEV", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputEV") } }
}
public protocol CIHueAdjust: CIFilterProtocol { var inputImage: CIImage? { get set }; var angle: Float { get set } }
private final class CIHueAdjustFilter: CIFilter, CIHueAdjust {
    override init() { super.init(); name = "CIHueAdjust" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIGammaAdjust: CIFilterProtocol { var inputImage: CIImage? { get set }; var power: Float { get set } }
private final class CIGammaAdjustFilter: CIFilter, CIGammaAdjust {
    override init() { super.init(); name = "CIGammaAdjust" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var power: Float { get { number("inputPower", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputPower") } }
}
public protocol CIVibrance: CIFilterProtocol { var inputImage: CIImage? { get set }; var amount: Float { get set } }
private final class CIVibranceFilter: CIFilter, CIVibrance {
    override init() { super.init(); name = "CIVibrance" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var amount: Float { get { number("inputAmount", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAmount") } }
}
public protocol CIColorInvert: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIColorInvertFilter: CIFilter, CIColorInvert {
    override init() { super.init(); name = "CIColorInvert" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIColorMonochrome: CIFilterProtocol { var inputImage: CIImage? { get set }; var color: CIColor { get set }; var intensity: Float { get set } }
private final class CIColorMonochromeFilter: CIFilter, CIColorMonochrome {
    override init() { super.init(); name = "CIColorMonochrome" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var color: CIColor { get { value(forKey: "inputColor") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor") } }
    var intensity: Float { get { number("inputIntensity", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIColorPosterize: CIFilterProtocol { var inputImage: CIImage? { get set }; var levels: Float { get set } }
private final class CIColorPosterizeFilter: CIFilter, CIColorPosterize {
    override init() { super.init(); name = "CIColorPosterize" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var levels: Float { get { number("inputLevels", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputLevels") } }
}
public protocol CIColorMatrix: CIFilterProtocol { var inputImage: CIImage? { get set }; var RVector: CIVector { get set }; var GVector: CIVector { get set }; var BVector: CIVector { get set }; var AVector: CIVector { get set }; var biasVector: CIVector { get set } }
private final class CIColorMatrixFilter: CIFilter, CIColorMatrix {
    override init() { super.init(); name = "CIColorMatrix" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var RVector: CIVector { get { value(forKey: "inputRVector") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputRVector") } }
    var GVector: CIVector { get { value(forKey: "inputGVector") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputGVector") } }
    var BVector: CIVector { get { value(forKey: "inputBVector") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputBVector") } }
    var AVector: CIVector { get { value(forKey: "inputAVector") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputAVector") } }
    var biasVector: CIVector { get { value(forKey: "inputBiasVector") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputBiasVector") } }
}
public protocol CIColorClamp: CIFilterProtocol { var inputImage: CIImage? { get set }; var minComponents: CIVector { get set }; var maxComponents: CIVector { get set } }
private final class CIColorClampFilter: CIFilter, CIColorClamp {
    override init() { super.init(); name = "CIColorClamp" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var minComponents: CIVector { get { value(forKey: "inputMinComponents") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputMinComponents") } }
    var maxComponents: CIVector { get { value(forKey: "inputMaxComponents") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputMaxComponents") } }
}
public protocol CIColorCube: CIFilterProtocol { var inputImage: CIImage? { get set }; var cubeDimension: Float { get set }; var cubeData: Data { get set } }
private final class CIColorCubeFilter: CIFilter, CIColorCube {
    override init() { super.init(); name = "CIColorCube" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var cubeDimension: Float { get { number("inputCubeDimension", 2) } set { setValue(NSNumber(value: newValue), forKey: "inputCubeDimension") } }
    var cubeData: Data { get { value(forKey: "inputCubeData") as? Data ?? Data() } set { setValue(newValue, forKey: "inputCubeData") } }
}
public protocol CIColorCubeWithColorSpace: CIFilterProtocol { var inputImage: CIImage? { get set }; var cubeDimension: Float { get set }; var cubeData: Data { get set } }
private final class CIColorCubeWithColorSpaceFilter: CIFilter, CIColorCubeWithColorSpace {
    override init() { super.init(); name = "CIColorCubeWithColorSpace" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var cubeDimension: Float { get { number("inputCubeDimension", 2) } set { setValue(NSNumber(value: newValue), forKey: "inputCubeDimension") } }
    var cubeData: Data { get { value(forKey: "inputCubeData") as? Data ?? Data() } set { setValue(newValue, forKey: "inputCubeData") } }
}
public protocol CIColorMap: CIFilterProtocol { var inputImage: CIImage? { get set }; var gradientImage: CIImage? { get set } }
private final class CIColorMapFilter: CIFilter, CIColorMap {
    override init() { super.init(); name = "CIColorMap" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var gradientImage: CIImage? { get { value(forKey: "inputGradientImage") as? CIImage } set { setValue(newValue, forKey: "inputGradientImage") } }
}
public protocol CITemperatureAndTint: CIFilterProtocol { var inputImage: CIImage? { get set }; var neutral: CIVector { get set }; var targetNeutral: CIVector { get set } }
private final class CITemperatureAndTintFilter: CIFilter, CITemperatureAndTint {
    override init() { super.init(); name = "CITemperatureAndTint" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var neutral: CIVector { get { value(forKey: "inputNeutral") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputNeutral") } }
    var targetNeutral: CIVector { get { value(forKey: "inputTargetNeutral") as? CIVector ?? CIVector() } set { setValue(newValue, forKey: "inputTargetNeutral") } }
}
public protocol CIToneCurve: CIFilterProtocol { var inputImage: CIImage? { get set }; var point0: CGPoint { get set }; var point1: CGPoint { get set }; var point2: CGPoint { get set }; var point3: CGPoint { get set }; var point4: CGPoint { get set } }
private final class CIToneCurveFilter: CIFilter, CIToneCurve {
    override init() { super.init(); name = "CIToneCurve" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var point0: CGPoint { get { value(forKey: "inputPoint0") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint0") } }
    var point1: CGPoint { get { value(forKey: "inputPoint1") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint1") } }
    var point2: CGPoint { get { value(forKey: "inputPoint2") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint2") } }
    var point3: CGPoint { get { value(forKey: "inputPoint3") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint3") } }
    var point4: CGPoint { get { value(forKey: "inputPoint4") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint4") } }
}
public protocol CIWhitePointAdjust: CIFilterProtocol { var inputImage: CIImage? { get set }; var color: CIColor { get set } }
private final class CIWhitePointAdjustFilter: CIFilter, CIWhitePointAdjust {
    override init() { super.init(); name = "CIWhitePointAdjust" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var color: CIColor { get { value(forKey: "inputColor") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor") } }
}
public protocol CIHighlightShadowAdjust: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var shadowAmount: Float { get set }; var highlightAmount: Float { get set } }
private final class CIHighlightShadowAdjustFilter: CIFilter, CIHighlightShadowAdjust {
    override init() { super.init(); name = "CIHighlightShadowAdjust" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var shadowAmount: Float { get { number("inputShadowAmount", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputShadowAmount") } }
    var highlightAmount: Float { get { number("inputHighlightAmount", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputHighlightAmount") } }
}
public protocol CILinearToSRGBToneCurve: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CILinearToSRGBToneCurveFilter: CIFilter, CILinearToSRGBToneCurve {
    override init() { super.init(); name = "CILinearToSRGBToneCurve" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CISRGBToneCurveToLinear: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CISRGBToneCurveToLinearFilter: CIFilter, CISRGBToneCurveToLinear {
    override init() { super.init(); name = "CISRGBToneCurveToLinear" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIMaskToAlpha: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIMaskToAlphaFilter: CIFilter, CIMaskToAlpha {
    override init() { super.init(); name = "CIMaskToAlpha" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIMaximumComponent: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIMaximumComponentFilter: CIFilter, CIMaximumComponent {
    override init() { super.init(); name = "CIMaximumComponent" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIMinimumComponent: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIMinimumComponentFilter: CIFilter, CIMinimumComponent {
    override init() { super.init(); name = "CIMinimumComponent" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectChrome: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectChromeFilter: CIFilter, CIPhotoEffectChrome {
    override init() { super.init(); name = "CIPhotoEffectChrome" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectFade: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectFadeFilter: CIFilter, CIPhotoEffectFade {
    override init() { super.init(); name = "CIPhotoEffectFade" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectInstant: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectInstantFilter: CIFilter, CIPhotoEffectInstant {
    override init() { super.init(); name = "CIPhotoEffectInstant" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectMono: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectMonoFilter: CIFilter, CIPhotoEffectMono {
    override init() { super.init(); name = "CIPhotoEffectMono" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectNoir: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectNoirFilter: CIFilter, CIPhotoEffectNoir {
    override init() { super.init(); name = "CIPhotoEffectNoir" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectProcess: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectProcessFilter: CIFilter, CIPhotoEffectProcess {
    override init() { super.init(); name = "CIPhotoEffectProcess" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectTonal: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectTonalFilter: CIFilter, CIPhotoEffectTonal {
    override init() { super.init(); name = "CIPhotoEffectTonal" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIPhotoEffectTransfer: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIPhotoEffectTransferFilter: CIFilter, CIPhotoEffectTransfer {
    override init() { super.init(); name = "CIPhotoEffectTransfer" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIThermal: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIThermalFilter: CIFilter, CIThermal {
    override init() { super.init(); name = "CIThermal" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIXRay: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIXRayFilter: CIFilter, CIXRay {
    override init() { super.init(); name = "CIXRay" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIVignette: CIFilterProtocol { var inputImage: CIImage? { get set }; var intensity: Float { get set }; var radius: Float { get set } }
private final class CIVignetteFilter: CIFilter, CIVignette {
    override init() { super.init(); name = "CIVignette" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var intensity: Float { get { number("inputIntensity", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
    var radius: Float { get { number("inputRadius", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIVignetteEffect: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var intensity: Float { get set }; var falloff: Float { get set } }
private final class CIVignetteEffectFilter: CIFilter, CIVignetteEffect {
    override init() { super.init(); name = "CIVignetteEffect" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 150) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var intensity: Float { get { number("inputIntensity", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
    var falloff: Float { get { number("inputFalloff", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputFalloff") } }
}
public protocol CIDither: CIFilterProtocol { var inputImage: CIImage? { get set }; var intensity: Float { get set } }
private final class CIDitherFilter: CIFilter, CIDither {
    override init() { super.init(); name = "CIDither" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var intensity: Float { get { number("inputIntensity", 0.1) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIDocumentEnhancer: CIFilterProtocol { var inputImage: CIImage? { get set }; var amount: Float { get set } }
private final class CIDocumentEnhancerFilter: CIFilter, CIDocumentEnhancer {
    override init() { super.init(); name = "CIDocumentEnhancer" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var amount: Float { get { number("inputAmount", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputAmount") } }
}
public protocol CIGaussianBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIGaussianBlurFilter: CIFilter, CIGaussianBlur {
    override init() { super.init(); name = "CIGaussianBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIBoxBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIBoxBlurFilter: CIFilter, CIBoxBlur {
    override init() { super.init(); name = "CIBoxBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIDiscBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIDiscBlurFilter: CIFilter, CIDiscBlur {
    override init() { super.init(); name = "CIDiscBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 8) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIMedianFilter: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIMedianFilterFilter: CIFilter, CIMedianFilter {
    override init() { super.init(); name = "CIMedianFilter" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIMotionBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var angle: Float { get set } }
private final class CIMotionBlurFilter: CIFilter, CIMotionBlur {
    override init() { super.init(); name = "CIMotionBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 20) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIZoomBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var amount: Float { get set } }
private final class CIZoomBlurFilter: CIFilter, CIZoomBlur {
    override init() { super.init(); name = "CIZoomBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var amount: Float { get { number("inputAmount", 20) } set { setValue(NSNumber(value: newValue), forKey: "inputAmount") } }
}
public protocol CINoiseReduction: CIFilterProtocol { var inputImage: CIImage? { get set }; var noiseLevel: Float { get set }; var sharpness: Float { get set } }
private final class CINoiseReductionFilter: CIFilter, CINoiseReduction {
    override init() { super.init(); name = "CINoiseReduction" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var noiseLevel: Float { get { number("inputNoiseLevel", 0.02) } set { setValue(NSNumber(value: newValue), forKey: "inputNoiseLevel") } }
    var sharpness: Float { get { number("inputSharpness", 0.4) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CIMaskedVariableBlur: CIFilterProtocol { var inputImage: CIImage? { get set }; var mask: CIImage? { get set }; var radius: Float { get set } }
private final class CIMaskedVariableBlurFilter: CIFilter, CIMaskedVariableBlur {
    override init() { super.init(); name = "CIMaskedVariableBlur" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var mask: CIImage? { get { value(forKey: "inputMask") as? CIImage } set { setValue(newValue, forKey: "inputMask") } }
    var radius: Float { get { number("inputRadius", 5) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIMorphologyGradient: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIMorphologyGradientFilter: CIFilter, CIMorphologyGradient {
    override init() { super.init(); name = "CIMorphologyGradient" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 5) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIMorphologyMaximum: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIMorphologyMaximumFilter: CIFilter, CIMorphologyMaximum {
    override init() { super.init(); name = "CIMorphologyMaximum" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIMorphologyMinimum: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIMorphologyMinimumFilter: CIFilter, CIMorphologyMinimum {
    override init() { super.init(); name = "CIMorphologyMinimum" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CISharpenLuminance: CIFilterProtocol { var inputImage: CIImage? { get set }; var sharpness: Float { get set }; var radius: Float { get set } }
private final class CISharpenLuminanceFilter: CIFilter, CISharpenLuminance {
    override init() { super.init(); name = "CISharpenLuminance" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var sharpness: Float { get { number("inputSharpness", 0.4) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
    var radius: Float { get { number("inputRadius", 1.69) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIUnsharpMask: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var intensity: Float { get set } }
private final class CIUnsharpMaskFilter: CIFilter, CIUnsharpMask {
    override init() { super.init(); name = "CIUnsharpMask" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 2.5) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var intensity: Float { get { number("inputIntensity", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIBloom: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var intensity: Float { get set } }
private final class CIBloomFilter: CIFilter, CIBloom {
    override init() { super.init(); name = "CIBloom" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var intensity: Float { get { number("inputIntensity", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIGloom: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var intensity: Float { get set } }
private final class CIGloomFilter: CIFilter, CIGloom {
    override init() { super.init(); name = "CIGloom" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var intensity: Float { get { number("inputIntensity", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIComicEffect: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CIComicEffectFilter: CIFilter, CIComicEffect {
    override init() { super.init(); name = "CIComicEffect" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CICrystallize: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var center: CGPoint { get set } }
private final class CICrystallizeFilter: CIFilter, CICrystallize {
    override init() { super.init(); name = "CICrystallize" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 20) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
}
public protocol CIEdges: CIFilterProtocol { var inputImage: CIImage? { get set }; var intensity: Float { get set } }
private final class CIEdgesFilter: CIFilter, CIEdges {
    override init() { super.init(); name = "CIEdges" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var intensity: Float { get { number("inputIntensity", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputIntensity") } }
}
public protocol CIEdgeWork: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set } }
private final class CIEdgeWorkFilter: CIFilter, CIEdgeWork {
    override init() { super.init(); name = "CIEdgeWork" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 3) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CILineOverlay: CIFilterProtocol { var inputImage: CIImage? { get set }; var NRNoiseLevel: Float { get set }; var NRSharpness: Float { get set }; var edgeIntensity: Float { get set }; var threshold: Float { get set }; var contrast: Float { get set } }
private final class CILineOverlayFilter: CIFilter, CILineOverlay {
    override init() { super.init(); name = "CILineOverlay" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var NRNoiseLevel: Float { get { number("inputNRNoiseLevel", 0.07) } set { setValue(NSNumber(value: newValue), forKey: "inputNRNoiseLevel") } }
    var NRSharpness: Float { get { number("inputNRSharpness", 0.71) } set { setValue(NSNumber(value: newValue), forKey: "inputNRSharpness") } }
    var edgeIntensity: Float { get { number("inputEdgeIntensity", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputEdgeIntensity") } }
    var threshold: Float { get { number("inputThreshold", 0.1) } set { setValue(NSNumber(value: newValue), forKey: "inputThreshold") } }
    var contrast: Float { get { number("inputContrast", 50) } set { setValue(NSNumber(value: newValue), forKey: "inputContrast") } }
}
public protocol CIPixellate: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var scale: Float { get set } }
private final class CIPixellateFilter: CIFilter, CIPixellate {
    override init() { super.init(); name = "CIPixellate" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var scale: Float { get { number("inputScale", 8) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CIHexagonalPixellate: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var scale: Float { get set } }
private final class CIHexagonalPixellateFilter: CIFilter, CIHexagonalPixellate {
    override init() { super.init(); name = "CIHexagonalPixellate" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var scale: Float { get { number("inputScale", 8) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CIPointillize: CIFilterProtocol { var inputImage: CIImage? { get set }; var radius: Float { get set }; var center: CGPoint { get set } }
private final class CIPointillizeFilter: CIFilter, CIPointillize {
    override init() { super.init(); name = "CIPointillize" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var radius: Float { get { number("inputRadius", 20) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
}
public protocol CISpotColor: CIFilterProtocol { var inputImage: CIImage? { get set } }
private final class CISpotColorFilter: CIFilter, CISpotColor {
    override init() { super.init(); name = "CISpotColor" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
}
public protocol CIDotScreen: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var angle: Float { get set }; var width: Float { get set }; var sharpness: Float { get set } }
private final class CIDotScreenFilter: CIFilter, CIDotScreen {
    override init() { super.init(); name = "CIDotScreen" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var width: Float { get { number("inputWidth", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var sharpness: Float { get { number("inputSharpness", 0.7) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CILineScreen: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var angle: Float { get set }; var width: Float { get set }; var sharpness: Float { get set } }
private final class CILineScreenFilter: CIFilter, CILineScreen {
    override init() { super.init(); name = "CILineScreen" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var width: Float { get { number("inputWidth", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var sharpness: Float { get { number("inputSharpness", 0.7) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CICircularScreen: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var width: Float { get set }; var sharpness: Float { get set } }
private final class CICircularScreenFilter: CIFilter, CICircularScreen {
    override init() { super.init(); name = "CICircularScreen" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var width: Float { get { number("inputWidth", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var sharpness: Float { get { number("inputSharpness", 0.7) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CICMYKHalftone: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var width: Float { get set }; var angle: Float { get set }; var sharpness: Float { get set }; var grayComponentReplacement: Float { get set }; var underColorRemoval: Float { get set } }
private final class CICMYKHalftoneFilter: CIFilter, CICMYKHalftone {
    override init() { super.init(); name = "CICMYKHalftone" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var width: Float { get { number("inputWidth", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var sharpness: Float { get { number("inputSharpness", 0.7) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
    var grayComponentReplacement: Float { get { number("inputGrayComponentReplacement", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputGrayComponentReplacement") } }
    var underColorRemoval: Float { get { number("inputUnderColorRemoval", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputUnderColorRemoval") } }
}
public protocol CIBumpDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var scale: Float { get set } }
private final class CIBumpDistortionFilter: CIFilter, CIBumpDistortion {
    override init() { super.init(); name = "CIBumpDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var scale: Float { get { number("inputScale", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CIBumpDistortionLinear: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var angle: Float { get set }; var scale: Float { get set } }
private final class CIBumpDistortionLinearFilter: CIFilter, CIBumpDistortionLinear {
    override init() { super.init(); name = "CIBumpDistortionLinear" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var scale: Float { get { number("inputScale", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CICircleSplashDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set } }
private final class CICircleSplashDistortionFilter: CIFilter, CICircleSplashDistortion {
    override init() { super.init(); name = "CICircleSplashDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 150) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIHoleDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set } }
private final class CIHoleDistortionFilter: CIFilter, CIHoleDistortion {
    override init() { super.init(); name = "CIHoleDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 150) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIPinchDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var scale: Float { get set } }
private final class CIPinchDistortionFilter: CIFilter, CIPinchDistortion {
    override init() { super.init(); name = "CIPinchDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var scale: Float { get { number("inputScale", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CITwirlDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var angle: Float { get set } }
private final class CITwirlDistortionFilter: CIFilter, CITwirlDistortion {
    override init() { super.init(); name = "CITwirlDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var angle: Float { get { number("inputAngle", 3.14159) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIVortexDistortion: CIFilterProtocol { var inputImage: CIImage? { get set }; var center: CGPoint { get set }; var radius: Float { get set }; var angle: Float { get set } }
private final class CIVortexDistortionFilter: CIFilter, CIVortexDistortion {
    override init() { super.init(); name = "CIVortexDistortion" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var angle: Float { get { number("inputAngle", 56.5487) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIKaleidoscope: CIFilterProtocol { var inputImage: CIImage? { get set }; var count: Float { get set }; var center: CGPoint { get set }; var angle: Float { get set } }
private final class CIKaleidoscopeFilter: CIFilter, CIKaleidoscope {
    override init() { super.init(); name = "CIKaleidoscope" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var count: Float { get { number("inputCount", 6) } set { setValue(NSNumber(value: newValue), forKey: "inputCount") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIAffineTile: CIFilterProtocol { var inputImage: CIImage? { get set }; var transform: CGAffineTransform { get set } }
private final class CIAffineTileFilter: CIFilter, CIAffineTile {
    override init() { super.init(); name = "CIAffineTile" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var transform: CGAffineTransform { get { value(forKey: "inputTransform") as? CGAffineTransform ?? .identity } set { setValue(newValue, forKey: "inputTransform") } }
}
public protocol CIAffineClamp: CIFilterProtocol { var inputImage: CIImage? { get set }; var transform: CGAffineTransform { get set } }
private final class CIAffineClampFilter: CIFilter, CIAffineClamp {
    override init() { super.init(); name = "CIAffineClamp" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var transform: CGAffineTransform { get { value(forKey: "inputTransform") as? CGAffineTransform ?? .identity } set { setValue(newValue, forKey: "inputTransform") } }
}
public protocol CILanczosScaleTransform: CIFilterProtocol { var inputImage: CIImage? { get set }; var scale: Float { get set }; var aspectRatio: Float { get set } }
private final class CILanczosScaleTransformFilter: CIFilter, CILanczosScaleTransform {
    override init() { super.init(); name = "CILanczosScaleTransform" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var scale: Float { get { number("inputScale", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
    var aspectRatio: Float { get { number("inputAspectRatio", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputAspectRatio") } }
}
public protocol CIBicubicScaleTransform: CIFilterProtocol { var inputImage: CIImage? { get set }; var scale: Float { get set }; var aspectRatio: Float { get set }; var parameterB: Float { get set }; var parameterC: Float { get set } }
private final class CIBicubicScaleTransformFilter: CIFilter, CIBicubicScaleTransform {
    override init() { super.init(); name = "CIBicubicScaleTransform" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var scale: Float { get { number("inputScale", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
    var aspectRatio: Float { get { number("inputAspectRatio", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputAspectRatio") } }
    var parameterB: Float { get { number("inputParameterB", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputParameterB") } }
    var parameterC: Float { get { number("inputParameterC", 0.75) } set { setValue(NSNumber(value: newValue), forKey: "inputParameterC") } }
}
public protocol CIEdgePreserveUpsampleFilter: CIFilterProtocol { var inputImage: CIImage? { get set }; var smallImage: CIImage? { get set }; var spatialSigma: Float { get set }; var lumaSigma: Float { get set } }
private final class CIEdgePreserveUpsampleFilterFilter: CIFilter, CIEdgePreserveUpsampleFilter {
    override init() { super.init(); name = "CIEdgePreserveUpsampleFilter" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var smallImage: CIImage? { get { value(forKey: "inputSmallImage") as? CIImage } set { setValue(newValue, forKey: "inputSmallImage") } }
    var spatialSigma: Float { get { number("inputSpatialSigma", 3) } set { setValue(NSNumber(value: newValue), forKey: "inputSpatialSigma") } }
    var lumaSigma: Float { get { number("inputLumaSigma", 0.15) } set { setValue(NSNumber(value: newValue), forKey: "inputLumaSigma") } }
}
public protocol CIStraightenFilter: CIFilterProtocol { var inputImage: CIImage? { get set }; var angle: Float { get set } }
private final class CIStraightenFilterFilter: CIFilter, CIStraightenFilter {
    override init() { super.init(); name = "CIStraightenFilter" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
}
public protocol CIPerspectiveCorrection: CIFilterProtocol { var inputImage: CIImage? { get set }; var topLeft: CGPoint { get set }; var topRight: CGPoint { get set }; var bottomRight: CGPoint { get set }; var bottomLeft: CGPoint { get set }; var crop: Bool { get set } }
private final class CIPerspectiveCorrectionFilter: CIFilter, CIPerspectiveCorrection {
    override init() { super.init(); name = "CIPerspectiveCorrection" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var topLeft: CGPoint { get { value(forKey: "inputTopLeft") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputTopLeft") } }
    var topRight: CGPoint { get { value(forKey: "inputTopRight") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputTopRight") } }
    var bottomRight: CGPoint { get { value(forKey: "inputBottomRight") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputBottomRight") } }
    var bottomLeft: CGPoint { get { value(forKey: "inputBottomLeft") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputBottomLeft") } }
    var crop: Bool { get { value(forKey: "inputCrop") as? Bool ?? true } set { setValue(newValue, forKey: "inputCrop") } }
}
public protocol CIPerspectiveTransform: CIFilterProtocol { var inputImage: CIImage? { get set }; var topLeft: CGPoint { get set }; var topRight: CGPoint { get set }; var bottomRight: CGPoint { get set }; var bottomLeft: CGPoint { get set } }
private final class CIPerspectiveTransformFilter: CIFilter, CIPerspectiveTransform {
    override init() { super.init(); name = "CIPerspectiveTransform" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var topLeft: CGPoint { get { value(forKey: "inputTopLeft") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputTopLeft") } }
    var topRight: CGPoint { get { value(forKey: "inputTopRight") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputTopRight") } }
    var bottomRight: CGPoint { get { value(forKey: "inputBottomRight") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputBottomRight") } }
    var bottomLeft: CGPoint { get { value(forKey: "inputBottomLeft") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputBottomLeft") } }
}
public protocol CIBlendWithMask: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set }; var maskImage: CIImage? { get set } }
private final class CIBlendWithMaskFilter: CIFilter, CIBlendWithMask {
    override init() { super.init(); name = "CIBlendWithMask" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
    var maskImage: CIImage? { get { value(forKey: "inputMaskImage") as? CIImage } set { setValue(newValue, forKey: "inputMaskImage") } }
}
public protocol CIBlendWithAlphaMask: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set }; var maskImage: CIImage? { get set } }
private final class CIBlendWithAlphaMaskFilter: CIFilter, CIBlendWithAlphaMask {
    override init() { super.init(); name = "CIBlendWithAlphaMask" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
    var maskImage: CIImage? { get { value(forKey: "inputMaskImage") as? CIImage } set { setValue(newValue, forKey: "inputMaskImage") } }
}
public protocol CIBlendWithRedMask: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set }; var maskImage: CIImage? { get set } }
private final class CIBlendWithRedMaskFilter: CIFilter, CIBlendWithRedMask {
    override init() { super.init(); name = "CIBlendWithRedMask" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
    var maskImage: CIImage? { get { value(forKey: "inputMaskImage") as? CIImage } set { setValue(newValue, forKey: "inputMaskImage") } }
}
public protocol CIBlendWithBlueMask: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set }; var maskImage: CIImage? { get set } }
private final class CIBlendWithBlueMaskFilter: CIFilter, CIBlendWithBlueMask {
    override init() { super.init(); name = "CIBlendWithBlueMask" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
    var maskImage: CIImage? { get { value(forKey: "inputMaskImage") as? CIImage } set { setValue(newValue, forKey: "inputMaskImage") } }
}
public protocol CIDissolveTransition: CIFilterProtocol { var inputImage: CIImage? { get set }; var targetImage: CIImage? { get set }; var time: Float { get set } }
private final class CIDissolveTransitionFilter: CIFilter, CIDissolveTransition {
    override init() { super.init(); name = "CIDissolveTransition" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var targetImage: CIImage? { get { value(forKey: "inputTargetImage") as? CIImage } set { setValue(newValue, forKey: "inputTargetImage") } }
    var time: Float { get { number("inputTime", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputTime") } }
}
public protocol CISwipeTransition: CIFilterProtocol { var inputImage: CIImage? { get set }; var targetImage: CIImage? { get set }; var extent: CGRect { get set }; var color: CIColor { get set }; var time: Float { get set }; var angle: Float { get set }; var width: Float { get set }; var opacity: Float { get set } }
private final class CISwipeTransitionFilter: CIFilter, CISwipeTransition {
    override init() { super.init(); name = "CISwipeTransition" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var targetImage: CIImage? { get { value(forKey: "inputTargetImage") as? CIImage } set { setValue(newValue, forKey: "inputTargetImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
    var color: CIColor { get { value(forKey: "inputColor") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor") } }
    var time: Float { get { number("inputTime", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputTime") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var width: Float { get { number("inputWidth", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var opacity: Float { get { number("inputOpacity", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputOpacity") } }
}
public protocol CIRippleTransition: CIFilterProtocol { var inputImage: CIImage? { get set }; var targetImage: CIImage? { get set }; var shadingImage: CIImage? { get set }; var center: CGPoint { get set }; var extent: CGRect { get set }; var time: Float { get set }; var width: Float { get set }; var scale: Float { get set } }
private final class CIRippleTransitionFilter: CIFilter, CIRippleTransition {
    override init() { super.init(); name = "CIRippleTransition" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var targetImage: CIImage? { get { value(forKey: "inputTargetImage") as? CIImage } set { setValue(newValue, forKey: "inputTargetImage") } }
    var shadingImage: CIImage? { get { value(forKey: "inputShadingImage") as? CIImage } set { setValue(newValue, forKey: "inputShadingImage") } }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
    var time: Float { get { number("inputTime", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputTime") } }
    var width: Float { get { number("inputWidth", 100) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var scale: Float { get { number("inputScale", 50) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CIPageCurlWithShadowTransition: CIFilterProtocol { var inputImage: CIImage? { get set }; var targetImage: CIImage? { get set }; var backsideImage: CIImage? { get set }; var extent: CGRect { get set }; var time: Float { get set }; var angle: Float { get set }; var radius: Float { get set }; var shadowSize: Float { get set }; var shadowAmount: Float { get set }; var shadowExtent: CGRect { get set } }
private final class CIPageCurlWithShadowTransitionFilter: CIFilter, CIPageCurlWithShadowTransition {
    override init() { super.init(); name = "CIPageCurlWithShadowTransition" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var targetImage: CIImage? { get { value(forKey: "inputTargetImage") as? CIImage } set { setValue(newValue, forKey: "inputTargetImage") } }
    var backsideImage: CIImage? { get { value(forKey: "inputBacksideImage") as? CIImage } set { setValue(newValue, forKey: "inputBacksideImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
    var time: Float { get { number("inputTime", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputTime") } }
    var angle: Float { get { number("inputAngle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAngle") } }
    var radius: Float { get { number("inputRadius", 100) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var shadowSize: Float { get { number("inputShadowSize", 0.5) } set { setValue(NSNumber(value: newValue), forKey: "inputShadowSize") } }
    var shadowAmount: Float { get { number("inputShadowAmount", 0.7) } set { setValue(NSNumber(value: newValue), forKey: "inputShadowAmount") } }
    var shadowExtent: CGRect { get { value(forKey: "inputShadowExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputShadowExtent") } }
}
public protocol CIAreaAverage: CIFilterProtocol { var inputImage: CIImage? { get set }; var extent: CGRect { get set } }
private final class CIAreaAverageFilter: CIFilter, CIAreaAverage {
    override init() { super.init(); name = "CIAreaAverage" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
}
public protocol CIAreaMaximum: CIFilterProtocol { var inputImage: CIImage? { get set }; var extent: CGRect { get set } }
private final class CIAreaMaximumFilter: CIFilter, CIAreaMaximum {
    override init() { super.init(); name = "CIAreaMaximum" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
}
public protocol CIAreaMinimum: CIFilterProtocol { var inputImage: CIImage? { get set }; var extent: CGRect { get set } }
private final class CIAreaMinimumFilter: CIFilter, CIAreaMinimum {
    override init() { super.init(); name = "CIAreaMinimum" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
}
public protocol CIAreaMinMax: CIFilterProtocol { var inputImage: CIImage? { get set }; var extent: CGRect { get set } }
private final class CIAreaMinMaxFilter: CIFilter, CIAreaMinMax {
    override init() { super.init(); name = "CIAreaMinMax" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
}
public protocol CIAreaHistogram: CIFilterProtocol { var inputImage: CIImage? { get set }; var extent: CGRect { get set }; var count: Float { get set }; var scale: Float { get set } }
private final class CIAreaHistogramFilter: CIFilter, CIAreaHistogram {
    override init() { super.init(); name = "CIAreaHistogram" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
    var count: Float { get { number("inputCount", 64) } set { setValue(NSNumber(value: newValue), forKey: "inputCount") } }
    var scale: Float { get { number("inputScale", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputScale") } }
}
public protocol CILinearGradient: CIFilterProtocol { var point0: CGPoint { get set }; var point1: CGPoint { get set }; var color0: CIColor { get set }; var color1: CIColor { get set } }
private final class CILinearGradientFilter: CIFilter, CILinearGradient {
    override init() { super.init(); name = "CILinearGradient" }
    var point0: CGPoint { get { value(forKey: "inputPoint0") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint0") } }
    var point1: CGPoint { get { value(forKey: "inputPoint1") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint1") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
}
public protocol CISmoothLinearGradient: CIFilterProtocol { var point0: CGPoint { get set }; var point1: CGPoint { get set }; var color0: CIColor { get set }; var color1: CIColor { get set } }
private final class CISmoothLinearGradientFilter: CIFilter, CISmoothLinearGradient {
    override init() { super.init(); name = "CISmoothLinearGradient" }
    var point0: CGPoint { get { value(forKey: "inputPoint0") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint0") } }
    var point1: CGPoint { get { value(forKey: "inputPoint1") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputPoint1") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
}
public protocol CIRadialGradient: CIFilterProtocol { var center: CGPoint { get set }; var radius0: Float { get set }; var radius1: Float { get set }; var color0: CIColor { get set }; var color1: CIColor { get set } }
private final class CIRadialGradientFilter: CIFilter, CIRadialGradient {
    override init() { super.init(); name = "CIRadialGradient" }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var radius0: Float { get { number("inputRadius0", 5) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius0") } }
    var radius1: Float { get { number("inputRadius1", 100) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius1") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
}
public protocol CIGaussianGradient: CIFilterProtocol { var center: CGPoint { get set }; var color0: CIColor { get set }; var color1: CIColor { get set }; var radius: Float { get set } }
private final class CIGaussianGradientFilter: CIFilter, CIGaussianGradient {
    override init() { super.init(); name = "CIGaussianGradient" }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
    var radius: Float { get { number("inputRadius", 300) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
}
public protocol CIRoundedRectangleGenerator: CIFilterProtocol { var extent: CGRect { get set }; var radius: Float { get set }; var color: CIColor { get set } }
private final class CIRoundedRectangleGeneratorFilter: CIFilter, CIRoundedRectangleGenerator {
    override init() { super.init(); name = "CIRoundedRectangleGenerator" }
    var extent: CGRect { get { value(forKey: "inputExtent") as? CGRect ?? .zero } set { setValue(newValue, forKey: "inputExtent") } }
    var radius: Float { get { number("inputRadius", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var color: CIColor { get { value(forKey: "inputColor") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor") } }
}
public protocol CICheckerboardGenerator: CIFilterProtocol { var center: CGPoint { get set }; var color0: CIColor { get set }; var color1: CIColor { get set }; var width: Float { get set }; var sharpness: Float { get set } }
private final class CICheckerboardGeneratorFilter: CIFilter, CICheckerboardGenerator {
    override init() { super.init(); name = "CICheckerboardGenerator" }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
    var width: Float { get { number("inputWidth", 80) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var sharpness: Float { get { number("inputSharpness", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CIStripesGenerator: CIFilterProtocol { var center: CGPoint { get set }; var color0: CIColor { get set }; var color1: CIColor { get set }; var width: Float { get set }; var sharpness: Float { get set } }
private final class CIStripesGeneratorFilter: CIFilter, CIStripesGenerator {
    override init() { super.init(); name = "CIStripesGenerator" }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var color0: CIColor { get { value(forKey: "inputColor0") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor0") } }
    var color1: CIColor { get { value(forKey: "inputColor1") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor1") } }
    var width: Float { get { number("inputWidth", 80) } set { setValue(NSNumber(value: newValue), forKey: "inputWidth") } }
    var sharpness: Float { get { number("inputSharpness", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputSharpness") } }
}
public protocol CIRandomGenerator: CIFilterProtocol {  }
private final class CIRandomGeneratorFilter: CIFilter, CIRandomGenerator {
    override init() { super.init(); name = "CIRandomGenerator" }
}
public protocol CIStarShineGenerator: CIFilterProtocol { var center: CGPoint { get set }; var color: CIColor { get set }; var radius: Float { get set }; var crossScale: Float { get set }; var crossAngle: Float { get set }; var crossOpacity: Float { get set }; var crossWidth: Float { get set }; var epsilon: Float { get set } }
private final class CIStarShineGeneratorFilter: CIFilter, CIStarShineGenerator {
    override init() { super.init(); name = "CIStarShineGenerator" }
    var center: CGPoint { get { value(forKey: "inputCenter") as? CGPoint ?? .zero } set { setValue(newValue, forKey: "inputCenter") } }
    var color: CIColor { get { value(forKey: "inputColor") as? CIColor ?? CIColor(red: 0, green: 0, blue: 0) } set { setValue(newValue, forKey: "inputColor") } }
    var radius: Float { get { number("inputRadius", 50) } set { setValue(NSNumber(value: newValue), forKey: "inputRadius") } }
    var crossScale: Float { get { number("inputCrossScale", 15) } set { setValue(NSNumber(value: newValue), forKey: "inputCrossScale") } }
    var crossAngle: Float { get { number("inputCrossAngle", 0.6) } set { setValue(NSNumber(value: newValue), forKey: "inputCrossAngle") } }
    var crossOpacity: Float { get { number("inputCrossOpacity", -2) } set { setValue(NSNumber(value: newValue), forKey: "inputCrossOpacity") } }
    var crossWidth: Float { get { number("inputCrossWidth", 2.5) } set { setValue(NSNumber(value: newValue), forKey: "inputCrossWidth") } }
    var epsilon: Float { get { number("inputEpsilon", -2) } set { setValue(NSNumber(value: newValue), forKey: "inputEpsilon") } }
}
public protocol CICode128BarcodeGenerator: CIFilterProtocol { var message: Data { get set }; var quietSpace: Float { get set }; var barcodeHeight: Float { get set } }
private final class CICode128BarcodeGeneratorFilter: CIFilter, CICode128BarcodeGenerator {
    override init() { super.init(); name = "CICode128BarcodeGenerator" }
    var message: Data { get { value(forKey: "inputMessage") as? Data ?? Data() } set { setValue(newValue, forKey: "inputMessage") } }
    var quietSpace: Float { get { number("inputQuietSpace", 10) } set { setValue(NSNumber(value: newValue), forKey: "inputQuietSpace") } }
    var barcodeHeight: Float { get { number("inputBarcodeHeight", 32) } set { setValue(NSNumber(value: newValue), forKey: "inputBarcodeHeight") } }
}
public protocol CIAztecCodeGenerator: CIFilterProtocol { var message: Data { get set }; var correctionLevel: Float { get set }; var layers: Float { get set }; var compactStyle: Float { get set } }
private final class CIAztecCodeGeneratorFilter: CIFilter, CIAztecCodeGenerator {
    override init() { super.init(); name = "CIAztecCodeGenerator" }
    var message: Data { get { value(forKey: "inputMessage") as? Data ?? Data() } set { setValue(newValue, forKey: "inputMessage") } }
    var correctionLevel: Float { get { number("inputCorrectionLevel", 23) } set { setValue(NSNumber(value: newValue), forKey: "inputCorrectionLevel") } }
    var layers: Float { get { number("inputLayers", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputLayers") } }
    var compactStyle: Float { get { number("inputCompactStyle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputCompactStyle") } }
}
public protocol CIPDF417BarcodeGenerator: CIFilterProtocol { var message: Data { get set }; var minWidth: Float { get set }; var maxWidth: Float { get set }; var minHeight: Float { get set }; var maxHeight: Float { get set }; var dataColumns: Float { get set }; var rows: Float { get set }; var preferredAspectRatio: Float { get set }; var compactionMode: Float { get set }; var compactStyle: Float { get set }; var correctionLevel: Float { get set }; var alwaysSpecifyCompaction: Float { get set } }
private final class CIPDF417BarcodeGeneratorFilter: CIFilter, CIPDF417BarcodeGenerator {
    override init() { super.init(); name = "CIPDF417BarcodeGenerator" }
    var message: Data { get { value(forKey: "inputMessage") as? Data ?? Data() } set { setValue(newValue, forKey: "inputMessage") } }
    var minWidth: Float { get { number("inputMinWidth", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputMinWidth") } }
    var maxWidth: Float { get { number("inputMaxWidth", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputMaxWidth") } }
    var minHeight: Float { get { number("inputMinHeight", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputMinHeight") } }
    var maxHeight: Float { get { number("inputMaxHeight", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputMaxHeight") } }
    var dataColumns: Float { get { number("inputDataColumns", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputDataColumns") } }
    var rows: Float { get { number("inputRows", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputRows") } }
    var preferredAspectRatio: Float { get { number("inputPreferredAspectRatio", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputPreferredAspectRatio") } }
    var compactionMode: Float { get { number("inputCompactionMode", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputCompactionMode") } }
    var compactStyle: Float { get { number("inputCompactStyle", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputCompactStyle") } }
    var correctionLevel: Float { get { number("inputCorrectionLevel", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputCorrectionLevel") } }
    var alwaysSpecifyCompaction: Float { get { number("inputAlwaysSpecifyCompaction", 0) } set { setValue(NSNumber(value: newValue), forKey: "inputAlwaysSpecifyCompaction") } }
}
public protocol CITextImageGenerator: CIFilterProtocol { var text: String { get set }; var fontName: String { get set }; var fontSize: Float { get set }; var scaleFactor: Float { get set } }
private final class CITextImageGeneratorFilter: CIFilter, CITextImageGenerator {
    override init() { super.init(); name = "CITextImageGenerator" }
    var text: String { get { value(forKey: "inputText") as? String ?? "" } set { setValue(newValue, forKey: "inputText") } }
    var fontName: String { get { value(forKey: "inputFontName") as? String ?? "" } set { setValue(newValue, forKey: "inputFontName") } }
    var fontSize: Float { get { number("inputFontSize", 12) } set { setValue(NSNumber(value: newValue), forKey: "inputFontSize") } }
    var scaleFactor: Float { get { number("inputScaleFactor", 1) } set { setValue(NSNumber(value: newValue), forKey: "inputScaleFactor") } }
}
public protocol CIAdditionCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIAdditionCompositingFilter: CIFilter, CIAdditionCompositing {
    override init() { super.init(); name = "CIAdditionCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIColorBlendBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIColorBlendBlendModeFilter: CIFilter, CIColorBlendBlendMode {
    override init() { super.init(); name = "CIColorBlendBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIColorBurnBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIColorBurnBlendModeFilter: CIFilter, CIColorBurnBlendMode {
    override init() { super.init(); name = "CIColorBurnBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIColorDodgeBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIColorDodgeBlendModeFilter: CIFilter, CIColorDodgeBlendMode {
    override init() { super.init(); name = "CIColorDodgeBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIDarkenBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIDarkenBlendModeFilter: CIFilter, CIDarkenBlendMode {
    override init() { super.init(); name = "CIDarkenBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIDifferenceBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIDifferenceBlendModeFilter: CIFilter, CIDifferenceBlendMode {
    override init() { super.init(); name = "CIDifferenceBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIDivideBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIDivideBlendModeFilter: CIFilter, CIDivideBlendMode {
    override init() { super.init(); name = "CIDivideBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIExclusionBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIExclusionBlendModeFilter: CIFilter, CIExclusionBlendMode {
    override init() { super.init(); name = "CIExclusionBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIHardLightBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIHardLightBlendModeFilter: CIFilter, CIHardLightBlendMode {
    override init() { super.init(); name = "CIHardLightBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIHueBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIHueBlendModeFilter: CIFilter, CIHueBlendMode {
    override init() { super.init(); name = "CIHueBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CILightenBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CILightenBlendModeFilter: CIFilter, CILightenBlendMode {
    override init() { super.init(); name = "CILightenBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CILinearBurnBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CILinearBurnBlendModeFilter: CIFilter, CILinearBurnBlendMode {
    override init() { super.init(); name = "CILinearBurnBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CILinearDodgeBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CILinearDodgeBlendModeFilter: CIFilter, CILinearDodgeBlendMode {
    override init() { super.init(); name = "CILinearDodgeBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CILinearLightBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CILinearLightBlendModeFilter: CIFilter, CILinearLightBlendMode {
    override init() { super.init(); name = "CILinearLightBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CILuminosityBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CILuminosityBlendModeFilter: CIFilter, CILuminosityBlendMode {
    override init() { super.init(); name = "CILuminosityBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIMaximumCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIMaximumCompositingFilter: CIFilter, CIMaximumCompositing {
    override init() { super.init(); name = "CIMaximumCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIMinimumCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIMinimumCompositingFilter: CIFilter, CIMinimumCompositing {
    override init() { super.init(); name = "CIMinimumCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIMultiplyBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIMultiplyBlendModeFilter: CIFilter, CIMultiplyBlendMode {
    override init() { super.init(); name = "CIMultiplyBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIOverlayBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIOverlayBlendModeFilter: CIFilter, CIOverlayBlendMode {
    override init() { super.init(); name = "CIOverlayBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIPinLightBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIPinLightBlendModeFilter: CIFilter, CIPinLightBlendMode {
    override init() { super.init(); name = "CIPinLightBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISaturationBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISaturationBlendModeFilter: CIFilter, CISaturationBlendMode {
    override init() { super.init(); name = "CISaturationBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIScreenBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIScreenBlendModeFilter: CIFilter, CIScreenBlendMode {
    override init() { super.init(); name = "CIScreenBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISoftLightBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISoftLightBlendModeFilter: CIFilter, CISoftLightBlendMode {
    override init() { super.init(); name = "CISoftLightBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISubtractBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISubtractBlendModeFilter: CIFilter, CISubtractBlendMode {
    override init() { super.init(); name = "CISubtractBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIVividLightBlendMode: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIVividLightBlendModeFilter: CIFilter, CIVividLightBlendMode {
    override init() { super.init(); name = "CIVividLightBlendMode" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISourceAtopCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISourceAtopCompositingFilter: CIFilter, CISourceAtopCompositing {
    override init() { super.init(); name = "CISourceAtopCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISourceInCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISourceInCompositingFilter: CIFilter, CISourceInCompositing {
    override init() { super.init(); name = "CISourceInCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISourceOutCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISourceOutCompositingFilter: CIFilter, CISourceOutCompositing {
    override init() { super.init(); name = "CISourceOutCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CISourceOverCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CISourceOverCompositingFilter: CIFilter, CISourceOverCompositing {
    override init() { super.init(); name = "CISourceOverCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
public protocol CIMultiplyCompositing: CIFilterProtocol { var inputImage: CIImage? { get set }; var backgroundImage: CIImage? { get set } }
private final class CIMultiplyCompositingFilter: CIFilter, CIMultiplyCompositing {
    override init() { super.init(); name = "CIMultiplyCompositing" }
    var inputImage: CIImage? { get { value(forKey: "inputImage") as? CIImage } set { setValue(newValue, forKey: "inputImage") } }
    var backgroundImage: CIImage? { get { value(forKey: "inputBackgroundImage") as? CIImage } set { setValue(newValue, forKey: "inputBackgroundImage") } }
}
extension CIFilter {
    fileprivate func number(_ key: String, _ otherwise: Float) -> Float { (value(forKey: key) as? NSNumber)?.floatValue ?? value(forKey: key) as? Float ?? otherwise }
    public class func sepiaTone() -> any CIFilter & CISepiaTone { CISepiaToneFilter() }
    public class func colorControls() -> any CIFilter & CIColorControls { CIColorControlsFilter() }
    public class func exposureAdjust() -> any CIFilter & CIExposureAdjust { CIExposureAdjustFilter() }
    public class func hueAdjust() -> any CIFilter & CIHueAdjust { CIHueAdjustFilter() }
    public class func gammaAdjust() -> any CIFilter & CIGammaAdjust { CIGammaAdjustFilter() }
    public class func vibrance() -> any CIFilter & CIVibrance { CIVibranceFilter() }
    public class func colorInvert() -> any CIFilter & CIColorInvert { CIColorInvertFilter() }
    public class func colorMonochrome() -> any CIFilter & CIColorMonochrome { CIColorMonochromeFilter() }
    public class func colorPosterize() -> any CIFilter & CIColorPosterize { CIColorPosterizeFilter() }
    public class func colorMatrix() -> any CIFilter & CIColorMatrix { CIColorMatrixFilter() }
    public class func colorClamp() -> any CIFilter & CIColorClamp { CIColorClampFilter() }
    public class func colorCube() -> any CIFilter & CIColorCube { CIColorCubeFilter() }
    public class func colorCubeWithColorSpace() -> any CIFilter & CIColorCubeWithColorSpace { CIColorCubeWithColorSpaceFilter() }
    public class func colorMap() -> any CIFilter & CIColorMap { CIColorMapFilter() }
    public class func temperatureAndTint() -> any CIFilter & CITemperatureAndTint { CITemperatureAndTintFilter() }
    public class func toneCurve() -> any CIFilter & CIToneCurve { CIToneCurveFilter() }
    public class func whitePointAdjust() -> any CIFilter & CIWhitePointAdjust { CIWhitePointAdjustFilter() }
    public class func highlightShadowAdjust() -> any CIFilter & CIHighlightShadowAdjust { CIHighlightShadowAdjustFilter() }
    public class func linearToSRGBToneCurve() -> any CIFilter & CILinearToSRGBToneCurve { CILinearToSRGBToneCurveFilter() }
    public class func sRGBToneCurveToLinear() -> any CIFilter & CISRGBToneCurveToLinear { CISRGBToneCurveToLinearFilter() }
    public class func maskToAlpha() -> any CIFilter & CIMaskToAlpha { CIMaskToAlphaFilter() }
    public class func maximumComponent() -> any CIFilter & CIMaximumComponent { CIMaximumComponentFilter() }
    public class func minimumComponent() -> any CIFilter & CIMinimumComponent { CIMinimumComponentFilter() }
    public class func photoEffectChrome() -> any CIFilter & CIPhotoEffectChrome { CIPhotoEffectChromeFilter() }
    public class func photoEffectFade() -> any CIFilter & CIPhotoEffectFade { CIPhotoEffectFadeFilter() }
    public class func photoEffectInstant() -> any CIFilter & CIPhotoEffectInstant { CIPhotoEffectInstantFilter() }
    public class func photoEffectMono() -> any CIFilter & CIPhotoEffectMono { CIPhotoEffectMonoFilter() }
    public class func photoEffectNoir() -> any CIFilter & CIPhotoEffectNoir { CIPhotoEffectNoirFilter() }
    public class func photoEffectProcess() -> any CIFilter & CIPhotoEffectProcess { CIPhotoEffectProcessFilter() }
    public class func photoEffectTonal() -> any CIFilter & CIPhotoEffectTonal { CIPhotoEffectTonalFilter() }
    public class func photoEffectTransfer() -> any CIFilter & CIPhotoEffectTransfer { CIPhotoEffectTransferFilter() }
    public class func thermal() -> any CIFilter & CIThermal { CIThermalFilter() }
    public class func xRay() -> any CIFilter & CIXRay { CIXRayFilter() }
    public class func vignette() -> any CIFilter & CIVignette { CIVignetteFilter() }
    public class func vignetteEffect() -> any CIFilter & CIVignetteEffect { CIVignetteEffectFilter() }
    public class func dither() -> any CIFilter & CIDither { CIDitherFilter() }
    public class func documentEnhancer() -> any CIFilter & CIDocumentEnhancer { CIDocumentEnhancerFilter() }
    public class func gaussianBlur() -> any CIFilter & CIGaussianBlur { CIGaussianBlurFilter() }
    public class func boxBlur() -> any CIFilter & CIBoxBlur { CIBoxBlurFilter() }
    public class func discBlur() -> any CIFilter & CIDiscBlur { CIDiscBlurFilter() }
    public class func medianFilter() -> any CIFilter & CIMedianFilter { CIMedianFilterFilter() }
    public class func motionBlur() -> any CIFilter & CIMotionBlur { CIMotionBlurFilter() }
    public class func zoomBlur() -> any CIFilter & CIZoomBlur { CIZoomBlurFilter() }
    public class func noiseReduction() -> any CIFilter & CINoiseReduction { CINoiseReductionFilter() }
    public class func maskedVariableBlur() -> any CIFilter & CIMaskedVariableBlur { CIMaskedVariableBlurFilter() }
    public class func morphologyGradient() -> any CIFilter & CIMorphologyGradient { CIMorphologyGradientFilter() }
    public class func morphologyMaximum() -> any CIFilter & CIMorphologyMaximum { CIMorphologyMaximumFilter() }
    public class func morphologyMinimum() -> any CIFilter & CIMorphologyMinimum { CIMorphologyMinimumFilter() }
    public class func sharpenLuminance() -> any CIFilter & CISharpenLuminance { CISharpenLuminanceFilter() }
    public class func unsharpMask() -> any CIFilter & CIUnsharpMask { CIUnsharpMaskFilter() }
    public class func bloom() -> any CIFilter & CIBloom { CIBloomFilter() }
    public class func gloom() -> any CIFilter & CIGloom { CIGloomFilter() }
    public class func comicEffect() -> any CIFilter & CIComicEffect { CIComicEffectFilter() }
    public class func crystallize() -> any CIFilter & CICrystallize { CICrystallizeFilter() }
    public class func edges() -> any CIFilter & CIEdges { CIEdgesFilter() }
    public class func edgeWork() -> any CIFilter & CIEdgeWork { CIEdgeWorkFilter() }
    public class func lineOverlay() -> any CIFilter & CILineOverlay { CILineOverlayFilter() }
    public class func pixellate() -> any CIFilter & CIPixellate { CIPixellateFilter() }
    public class func hexagonalPixellate() -> any CIFilter & CIHexagonalPixellate { CIHexagonalPixellateFilter() }
    public class func pointillize() -> any CIFilter & CIPointillize { CIPointillizeFilter() }
    public class func spotColor() -> any CIFilter & CISpotColor { CISpotColorFilter() }
    public class func dotScreen() -> any CIFilter & CIDotScreen { CIDotScreenFilter() }
    public class func lineScreen() -> any CIFilter & CILineScreen { CILineScreenFilter() }
    public class func circularScreen() -> any CIFilter & CICircularScreen { CICircularScreenFilter() }
    public class func cmykHalftone() -> any CIFilter & CICMYKHalftone { CICMYKHalftoneFilter() }
    public class func bumpDistortion() -> any CIFilter & CIBumpDistortion { CIBumpDistortionFilter() }
    public class func bumpDistortionLinear() -> any CIFilter & CIBumpDistortionLinear { CIBumpDistortionLinearFilter() }
    public class func circleSplashDistortion() -> any CIFilter & CICircleSplashDistortion { CICircleSplashDistortionFilter() }
    public class func holeDistortion() -> any CIFilter & CIHoleDistortion { CIHoleDistortionFilter() }
    public class func pinchDistortion() -> any CIFilter & CIPinchDistortion { CIPinchDistortionFilter() }
    public class func twirlDistortion() -> any CIFilter & CITwirlDistortion { CITwirlDistortionFilter() }
    public class func vortexDistortion() -> any CIFilter & CIVortexDistortion { CIVortexDistortionFilter() }
    public class func kaleidoscope() -> any CIFilter & CIKaleidoscope { CIKaleidoscopeFilter() }
    public class func affineTile() -> any CIFilter & CIAffineTile { CIAffineTileFilter() }
    public class func affineClamp() -> any CIFilter & CIAffineClamp { CIAffineClampFilter() }
    public class func lanczosScaleTransform() -> any CIFilter & CILanczosScaleTransform { CILanczosScaleTransformFilter() }
    public class func bicubicScaleTransform() -> any CIFilter & CIBicubicScaleTransform { CIBicubicScaleTransformFilter() }
    public class func edgePreserveUpsample() -> any CIFilter & CIEdgePreserveUpsampleFilter { CIEdgePreserveUpsampleFilterFilter() }
    public class func straighten() -> any CIFilter & CIStraightenFilter { CIStraightenFilterFilter() }
    public class func perspectiveCorrection() -> any CIFilter & CIPerspectiveCorrection { CIPerspectiveCorrectionFilter() }
    public class func perspectiveTransform() -> any CIFilter & CIPerspectiveTransform { CIPerspectiveTransformFilter() }
    public class func blendWithMask() -> any CIFilter & CIBlendWithMask { CIBlendWithMaskFilter() }
    public class func blendWithAlphaMask() -> any CIFilter & CIBlendWithAlphaMask { CIBlendWithAlphaMaskFilter() }
    public class func blendWithRedMask() -> any CIFilter & CIBlendWithRedMask { CIBlendWithRedMaskFilter() }
    public class func blendWithBlueMask() -> any CIFilter & CIBlendWithBlueMask { CIBlendWithBlueMaskFilter() }
    public class func dissolveTransition() -> any CIFilter & CIDissolveTransition { CIDissolveTransitionFilter() }
    public class func swipeTransition() -> any CIFilter & CISwipeTransition { CISwipeTransitionFilter() }
    public class func rippleTransition() -> any CIFilter & CIRippleTransition { CIRippleTransitionFilter() }
    public class func pageCurlWithShadowTransition() -> any CIFilter & CIPageCurlWithShadowTransition { CIPageCurlWithShadowTransitionFilter() }
    public class func areaAverage() -> any CIFilter & CIAreaAverage { CIAreaAverageFilter() }
    public class func areaMaximum() -> any CIFilter & CIAreaMaximum { CIAreaMaximumFilter() }
    public class func areaMinimum() -> any CIFilter & CIAreaMinimum { CIAreaMinimumFilter() }
    public class func areaMinMax() -> any CIFilter & CIAreaMinMax { CIAreaMinMaxFilter() }
    public class func areaHistogram() -> any CIFilter & CIAreaHistogram { CIAreaHistogramFilter() }
    public class func linearGradient() -> any CIFilter & CILinearGradient { CILinearGradientFilter() }
    public class func smoothLinearGradient() -> any CIFilter & CISmoothLinearGradient { CISmoothLinearGradientFilter() }
    public class func radialGradient() -> any CIFilter & CIRadialGradient { CIRadialGradientFilter() }
    public class func gaussianGradient() -> any CIFilter & CIGaussianGradient { CIGaussianGradientFilter() }
    public class func roundedRectangleGenerator() -> any CIFilter & CIRoundedRectangleGenerator { CIRoundedRectangleGeneratorFilter() }
    public class func checkerboardGenerator() -> any CIFilter & CICheckerboardGenerator { CICheckerboardGeneratorFilter() }
    public class func stripesGenerator() -> any CIFilter & CIStripesGenerator { CIStripesGeneratorFilter() }
    public class func randomGenerator() -> any CIFilter & CIRandomGenerator { CIRandomGeneratorFilter() }
    public class func starShineGenerator() -> any CIFilter & CIStarShineGenerator { CIStarShineGeneratorFilter() }
    public class func code128BarcodeGenerator() -> any CIFilter & CICode128BarcodeGenerator { CICode128BarcodeGeneratorFilter() }
    public class func aztecCodeGenerator() -> any CIFilter & CIAztecCodeGenerator { CIAztecCodeGeneratorFilter() }
    public class func pdf417BarcodeGenerator() -> any CIFilter & CIPDF417BarcodeGenerator { CIPDF417BarcodeGeneratorFilter() }
    public class func textImageGenerator() -> any CIFilter & CITextImageGenerator { CITextImageGeneratorFilter() }
    public class func additionCompositing() -> any CIFilter & CIAdditionCompositing { CIAdditionCompositingFilter() }
    public class func colorBlendBlendMode() -> any CIFilter & CIColorBlendBlendMode { CIColorBlendBlendModeFilter() }
    public class func colorBurnBlendMode() -> any CIFilter & CIColorBurnBlendMode { CIColorBurnBlendModeFilter() }
    public class func colorDodgeBlendMode() -> any CIFilter & CIColorDodgeBlendMode { CIColorDodgeBlendModeFilter() }
    public class func darkenBlendMode() -> any CIFilter & CIDarkenBlendMode { CIDarkenBlendModeFilter() }
    public class func differenceBlendMode() -> any CIFilter & CIDifferenceBlendMode { CIDifferenceBlendModeFilter() }
    public class func divideBlendMode() -> any CIFilter & CIDivideBlendMode { CIDivideBlendModeFilter() }
    public class func exclusionBlendMode() -> any CIFilter & CIExclusionBlendMode { CIExclusionBlendModeFilter() }
    public class func hardLightBlendMode() -> any CIFilter & CIHardLightBlendMode { CIHardLightBlendModeFilter() }
    public class func hueBlendMode() -> any CIFilter & CIHueBlendMode { CIHueBlendModeFilter() }
    public class func lightenBlendMode() -> any CIFilter & CILightenBlendMode { CILightenBlendModeFilter() }
    public class func linearBurnBlendMode() -> any CIFilter & CILinearBurnBlendMode { CILinearBurnBlendModeFilter() }
    public class func linearDodgeBlendMode() -> any CIFilter & CILinearDodgeBlendMode { CILinearDodgeBlendModeFilter() }
    public class func linearLightBlendMode() -> any CIFilter & CILinearLightBlendMode { CILinearLightBlendModeFilter() }
    public class func luminosityBlendMode() -> any CIFilter & CILuminosityBlendMode { CILuminosityBlendModeFilter() }
    public class func maximumCompositing() -> any CIFilter & CIMaximumCompositing { CIMaximumCompositingFilter() }
    public class func minimumCompositing() -> any CIFilter & CIMinimumCompositing { CIMinimumCompositingFilter() }
    public class func multiplyBlendMode() -> any CIFilter & CIMultiplyBlendMode { CIMultiplyBlendModeFilter() }
    public class func overlayBlendMode() -> any CIFilter & CIOverlayBlendMode { CIOverlayBlendModeFilter() }
    public class func pinLightBlendMode() -> any CIFilter & CIPinLightBlendMode { CIPinLightBlendModeFilter() }
    public class func saturationBlendMode() -> any CIFilter & CISaturationBlendMode { CISaturationBlendModeFilter() }
    public class func screenBlendMode() -> any CIFilter & CIScreenBlendMode { CIScreenBlendModeFilter() }
    public class func softLightBlendMode() -> any CIFilter & CISoftLightBlendMode { CISoftLightBlendModeFilter() }
    public class func subtractBlendMode() -> any CIFilter & CISubtractBlendMode { CISubtractBlendModeFilter() }
    public class func vividLightBlendMode() -> any CIFilter & CIVividLightBlendMode { CIVividLightBlendModeFilter() }
    public class func sourceAtopCompositing() -> any CIFilter & CISourceAtopCompositing { CISourceAtopCompositingFilter() }
    public class func sourceInCompositing() -> any CIFilter & CISourceInCompositing { CISourceInCompositingFilter() }
    public class func sourceOutCompositing() -> any CIFilter & CISourceOutCompositing { CISourceOutCompositingFilter() }
    public class func sourceOverCompositing() -> any CIFilter & CISourceOverCompositing { CISourceOverCompositingFilter() }
    public class func multiplyCompositing() -> any CIFilter & CIMultiplyCompositing { CIMultiplyCompositingFilter() }
}
