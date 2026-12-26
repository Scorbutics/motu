// CoreImage's stub, beyond its empty values: a QR code is made, an image of the app's passes through, both can be
// moved, sized, cropped and (the code) coloured, and a context gives them back as a CGImage. No other filter is run:
// its output is nothing, as before. No knobs, no records.
import AppleStubs
import Foundation

/// What a CIImage shows: its content, how it is moved from where it was made (from its bottom left, as Core Image counts).
struct Recipe {
    enum Content {
        /// Rows from the top; the colour of the dark ones, of the others.
        case modules([[Bool]], dark: [CGFloat], light: [CGFloat])
        case image(CGImage)
    }
    var content: Content
    var size: CGSize
    var transform = CGAffineTransform.identity

    private static let key = "motu.recipe"
    static func of(_ image: CIImage) -> Recipe? {
        let made: Recipe? = image._stubValues.get(key, key, nil as Any?)
        if let made { return made }
        guard let bitmap = image.cgImage, bitmap.width > 0 else { return nil }
        return Recipe(content: .image(bitmap), size: CGSize(width: bitmap.width, height: bitmap.height))
    }
    func image(extent: CGRect? = nil) -> CIImage {
        let image = CIImage()
        image._stubValues.set(Self.key, self as Recipe?)
        image._stubValues.set("CIImage.extent", extent ?? CGRect(origin: .zero, size: size).applying(transform))
        return image
    }

    func picture(_ part: CGRect, extent: CGRect) -> CGImage? {
        guard part.width > 0, part.height > 0, part.width.isFinite, part.height.isFinite else { return nil }
        // From the content's top left, down, to the page's.
        let toPage = CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: size.height).concatenating(transform)
            .concatenating(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: -part.minX, ty: part.maxY))
        var drawings: [CGDrawing] = []
        switch content {
        case let .modules(rows, dark, light):
            drawings.append(CGDrawing(.fill(CGPath(rect: CGRect(origin: .zero, size: size).applying(toPage), transform: nil), evenOdd: false, .color(light))))
            let path = CGMutablePath()
            for (y, row) in rows.enumerated() {
                var x = 0
                while x < row.count {
                    guard row[x] else { x += 1; continue }
                    let start = x
                    while x < row.count, row[x] { x += 1 }
                    path.addRect(CGRect(x: start, y: y, width: x - start, height: 1).applying(toPage))
                }
            }
            drawings.append(CGDrawing(.fill(path, evenOdd: false, .color(dark))))
        case let .image(bitmap):
            var drawing = CGDrawing(.image(bitmap, CGRect(origin: .zero, size: size)))
            drawing.transform = toPage
            drawings.append(drawing)
        }
        let shown = CGPath(rect: CGRect(x: extent.minX - part.minX, y: part.maxY - extent.maxY, width: extent.width, height: extent.height), transform: nil)
        for index in drawings.indices { drawings[index].clips = [(shown, false)] }
        return CGPicture.image(drawings, size: part.size, scale: 1)
    }
}

enum Behaviour {
    static func call(_ symbol: String, _ arguments: [Any]) {}

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "CoreImage.CIFilter.outputImage":
            guard let filter = arguments.first as? CIFilter else { return nil }
            return output(filter.name, { filter._stubValues.get("CIFilter.\($0)", "", nil as Any?) as Any? })
        case "CoreImage.CIColor.alpha":
            return CGFloat(1)
        case "CoreImage.CIImage.extent":
            guard let image = arguments.first as? CIImage, let recipe = Recipe.of(image) else { return nil }
            return CGRect(origin: .zero, size: recipe.size)
        case "CoreImage.CIImage.transformed(by:)", "CoreImage.CIImage.transformed(by:highQualityDownsample:)":
            guard let image = arguments.first as? CIImage, let matrix = arguments[1] as? CGAffineTransform, var recipe = Recipe.of(image) else { return nil }
            recipe.transform = recipe.transform.concatenating(matrix)
            return recipe.image(extent: image.extent.applying(matrix))
        case "CoreImage.CIImage.cropped(to:)":
            guard let image = arguments.first as? CIImage, let part = arguments[1] as? CGRect, let recipe = Recipe.of(image) else { return nil }
            return recipe.image(extent: image.extent.intersection(part))
        case "CoreImage.CIImage.applyingFilter(_:parameters:)", "CoreImage.CIImage.applyingFilter(_:)":
            guard let image = arguments.first as? CIImage, let name = arguments[1] as? String else { return nil }
            let given = arguments.count > 2 ? arguments[2] as? [String: Any] ?? [:] : [:]
            return output(name, { $0 == "inputImage" ? image : given[$0] })
        case let context where context.hasPrefix("CoreImage.CIContext.createCGImage("):
            guard let image = arguments[1] as? CIImage, let part = arguments[2] as? CGRect else { return nil }
            return Recipe.of(image)?.picture(part, extent: image.extent)
        default:
            return nil
        }
    }

    /// What a filter makes of its inputs, by its name and theirs: nil for one that is not run here.
    private static func output(_ name: String, _ input: (String) -> Any?) -> CIImage? {
        switch name {
        case "CIQRCodeGenerator":
            guard let message = input("inputMessage") as? Data else { return nil }
            let level: QRCode.Level = switch input("inputCorrectionLevel") as? String { case "L": .low; case "Q": .quartile; case "H": .high; default: .medium }
            guard let code = QRCode([UInt8](message), level: level) else { return nil }
            // One light module around it, as Core Image leaves.
            let edge = [Bool](repeating: false, count: code.size + 2)
            let rows = [edge] + code.modules.map { [false] + $0 + [false] } + [edge]
            return Recipe(content: .modules(rows, dark: [0, 0, 0, 1], light: [1, 1, 1, 1]), size: CGSize(width: code.size + 2, height: code.size + 2)).image()
        case "CIFalseColor":
            // The dark end of what it is given takes the first colour, the light end the second.
            guard let image = input("inputImage") as? CIImage, var recipe = Recipe.of(image), case let .modules(rows, dark, light) = recipe.content else { return nil }
            let zero = colour(input("inputColor0")) ?? [0.3, 0, 0, 1], one = colour(input("inputColor1")) ?? [1, 0.9, 0.8, 1]
            recipe.content = .modules(rows, dark: mix(zero, one, dark), light: mix(zero, one, light))
            return recipe.image(extent: image.extent)
        case "CIColorInvert":
            guard let image = input("inputImage") as? CIImage, var recipe = Recipe.of(image), case let .modules(rows, dark, light) = recipe.content else { return nil }
            func inverse(_ c: [CGFloat]) -> [CGFloat] { [1 - c[0], 1 - c[1], 1 - c[2], c[3]] }
            recipe.content = .modules(rows, dark: inverse(dark), light: inverse(light))
            return recipe.image(extent: image.extent)
        default:
            return nil
        }
    }
    private static func colour(_ value: Any?) -> [CGFloat]? {
        (value as? CIColor).map { [$0.red, $0.green, $0.blue, $0.alpha] }
    }
    private static func mix(_ zero: [CGFloat], _ one: [CGFloat], _ of: [CGFloat]) -> [CGFloat] {
        let light = 0.2126 * of[0] + 0.7152 * of[1] + 0.0722 * of[2]
        return (0 ..< 4).map { zero[$0] + (one[$0] - zero[$0]) * light }
    }
}
