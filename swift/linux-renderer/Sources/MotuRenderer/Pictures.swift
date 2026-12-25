import Foundation
import MotuRaster
@_spi(Headless) import OpenSwiftUI
import SwiftUI
#if canImport(MotuSkia)
import MotuSkia
#endif

/// The images an app draws itself (UIGraphicsImageRenderer, UIGraphicsBeginImageContext, a bitmap context, SwiftUI's
/// ImageRenderer): the view that draws one, laid out by itself and painted by Skia on nothing, or on black where the
/// image is opaque, as a PNG.
enum Pictures {
    /// More than this is no picture for a phone, and no memory of one.
    static let limit = 16384.0

    static func start(fonts: FontSource) {
        UIKitPictures.paint = { view, size, scale, opaque in
            // The engine is the main thread's: an app may draw on another one.
            if Thread.isMainThread { return paint(view, size: size, scale: scale, opaque: opaque, fonts: fonts) }
            return DispatchQueue.main.sync { paint(view, size: size, scale: scale, opaque: opaque, fonts: fonts) }
        }
    }

    private static func paint(_ view: AnyView, size: CGSize, scale: CGFloat, opaque: Bool, fonts: FontSource) -> Data? {
        let (width, height) = ((size.width * scale).rounded(.up), (size.height * scale).rounded(.up))
        guard width >= 1, height >= 1, Double(max(width, height)) <= limit else { return nil }
        #if canImport(MotuSkia)
        let items = _HeadlessRenderer(rootView: onPhone(view), width: size.width, height: size.height, scale: scale).render().items
        let background = RGBA(red: 0, green: 0, blue: 0, alpha: opaque ? 1 : 0)
        guard let canvas = SkiaSurface(width: Int(width), height: Int(height), scale: Double(scale), background: background, mode: .native, typefaces: Backend.typefaces) else { return nil }
        Paint.draw(items, on: canvas, fonts: fonts)
        return canvas.picture()
        #else
        return nil
        #endif
    }
}
