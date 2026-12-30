// What iOS answers when asked how large its text and its symbols are: public calls of CoreText, UIKit and SwiftUI,
// run in the Simulator (`measure.sh`), their answers written as JSON. Numbers only: no font file is opened, and no
// outline is read.
//
//   Measure text <out.json>      advances by size, weight and design; line metrics; text styles by content size
//   Measure symbols <names> <out.json>   each symbol's image: its size, alignment rect, baseline and ink, by weight and scale
//   Measure swiftui <names> <out.json>   what SwiftUI makes of both: lines of text by style, images by scale
//   Measure large <names> <out.json>     each symbol at 170 points, by weight and scale (what 17 rounds to a pixel), and
//                                         regular and medium at the sizes apps use: width, height, baseline from the bottom
//   Measure sheet <names> <out folder>   pictures of the symbols by name, to choose an open icon by
import CoreText
import SwiftUI
import UIKit

let args = CommandLine.arguments
func write(_ value: [String: Any], _ path: String) {
    try! JSONSerialization.data(withJSONObject: value, options: [.sortedKeys]).write(to: URL(fileURLWithPath: path))
}
func names(_ path: String) -> [String] {
    try! String(contentsOfFile: path, encoding: .utf8).split(separator: "\n").map(String.init)
}
func r(_ v: CGFloat) -> Double { (Double(v) * 10000).rounded() / 10000 }

let weights: [(String, UIFont.Weight)] = [
    ("ultraLight", .ultraLight), ("thin", .thin), ("light", .light), ("regular", .regular), ("medium", .medium),
    ("semibold", .semibold), ("bold", .bold), ("heavy", .heavy), ("black", .black),
]
let designs: [(String, UIFontDescriptor.SystemDesign)] = [
    ("default", .default), ("rounded", .rounded), ("monospaced", .monospaced), ("serif", .serif),
]
let styles: [(String, UIFont.TextStyle, Font.TextStyle)] = [
    ("largeTitle", .largeTitle, .largeTitle), ("title", .title1, .title), ("title2", .title2, .title2),
    ("title3", .title3, .title3), ("headline", .headline, .headline), ("subheadline", .subheadline, .subheadline),
    ("body", .body, .body), ("callout", .callout, .callout), ("footnote", .footnote, .footnote),
    ("caption", .caption1, .caption), ("caption2", .caption2, .caption2),
]
let categories: [(String, UIContentSizeCategory)] = [
    ("xSmall", .extraSmall), ("small", .small), ("medium", .medium), ("large", .large), ("xLarge", .extraLarge),
    ("xxLarge", .extraExtraLarge), ("xxxLarge", .extraExtraExtraLarge), ("accessibility1", .accessibilityMedium),
    ("accessibility2", .accessibilityLarge), ("accessibility3", .accessibilityExtraLarge),
    ("accessibility4", .accessibilityExtraExtraLarge), ("accessibility5", .accessibilityExtraExtraExtraLarge),
]

func system(_ size: CGFloat, _ weight: UIFont.Weight, _ design: UIFontDescriptor.SystemDesign, italic: Bool = false) -> UIFont {
    var d = UIFont.systemFont(ofSize: size, weight: weight).fontDescriptor.withDesign(design)!
    if italic, let i = d.withSymbolicTraits(d.symbolicTraits.union(.traitItalic)) { d = i }
    return UIFont(descriptor: d, size: size)
}
func width(_ text: String, _ font: UIFont) -> CGFloat {
    let line = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: [.font: font]))
    return CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
}
func lines(_ f: UIFont) -> [String: Double] {
    ["ascender": r(f.ascender), "descender": r(f.descender), "leading": r(f.leading), "lineHeight": r(f.lineHeight), "capHeight": r(f.capHeight), "xHeight": r(f.xHeight), "size": r(f.pointSize)]
}

func text(_ out: String) {
    let scalars = Array(0x20 ... 0x7E) + Array(0xA0 ... 0x17F)
        + [0x2013, 0x2014, 0x2018, 0x2019, 0x201A, 0x201C, 0x201D, 0x201E, 0x2022, 0x2026, 0x2032, 0x2033, 0x2039, 0x203A, 0x20AC, 0x2122, 0x2190, 0x2191, 0x2192, 0x2193, 0x2212, 0x2260, 0x2264, 0x2265]
    let characters = scalars.map { String(UnicodeScalar($0)!) }
    let sizes = Array(8 ... 40) + [44, 48, 52, 56, 60, 64, 72, 80, 96]
    var fonts: [[String: Any]] = []
    for (design, d) in designs {
        for (weight, w) in weights {
            for italic in [false, true] where !italic || (design == "default" && ["regular", "semibold", "bold"].contains(weight)) {
                for size in sizes where (design == "default" && !italic) || [12, 17, 20, 28].contains(size) {
                    let font = system(CGFloat(size), w, d, italic: italic)
                    fonts.append(["design": design, "weight": weight, "italic": italic, "size": size, "lines": lines(font),
                                  "advances": characters.map { r(width($0, font)) }])
                }
            }
        }
    }
    // What two characters side by side take, less what each takes alone.
    let ascii = (0x20 ... 0x7E).map { String(UnicodeScalar(UInt8($0))) }
    var pairs: [[String: Any]] = []
    for (weight, w, size) in [("regular", UIFont.Weight.regular, 17.0), ("semibold", .semibold, 17), ("bold", .bold, 34)] {
        let font = system(size, w, .default), alone = ascii.map { width($0, font) }
        var kerns: [String: Double] = [:]
        for (i, a) in ascii.enumerated() { for (j, b) in ascii.enumerated() {
            let k = width(a + b, font) - alone[i] - alone[j]
            if abs(k) > 0.005 { kerns[a + b] = r(k) }
        } }
        pairs.append(["weight": weight, "size": size, "kerns": kerns])
    }
    // Numbers of one width (`monospacedDigit`).
    var digits: [[String: Any]] = []
    for (weight, w) in weights { for size in [12.0, 17, 28, 60] {
        let font = UIFont.monospacedDigitSystemFont(ofSize: size, weight: w)
        digits.append(["weight": weight, "size": size, "advances": "0123456789:.,".map { r(width(String($0), font)) }])
    } }
    var byStyle: [String: Any] = [:]
    for (name, style, _) in styles {
        var sizes: [String: Any] = [:]
        for (category, c) in categories {
            let font = UIFont.preferredFont(forTextStyle: style, compatibleWith: UITraitCollection(preferredContentSizeCategory: c))
            sizes[category] = lines(font)
        }
        byStyle[name] = sizes
    }
    write(["characters": characters, "fonts": fonts, "pairs": pairs, "digits": digits, "styles": byStyle], out)
}

let scales: [(String, UIImage.SymbolScale, Image.Scale)] = [("small", .small, .small), ("medium", .medium, .medium), ("large", .large, .large)]

/// Where the picture has ink, in points: x, y, width, height.
func ink(_ image: UIImage) -> [Double] {
    let scale: CGFloat = 12, w = Int(image.size.width * scale), h = Int(image.size.height * scale)
    var pixels = [UInt8](repeating: 0, count: w * h)
    let context = CGContext(data: &pixels, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
    context.setFillColor(gray: 1, alpha: 1); context.fill(CGRect(x: 0, y: 0, width: w, height: h))
    context.translateBy(x: 0, y: CGFloat(h)); context.scaleBy(x: scale, y: -scale)
    UIGraphicsPushContext(context); image.withTintColor(.black, renderingMode: .alwaysOriginal).draw(at: .zero); UIGraphicsPopContext()
    var (x0, y0, x1, y1) = (w, h, -1, -1)
    for y in 0 ..< h { for x in 0 ..< w where pixels[y * w + x] < 128 { x0 = min(x0, x); x1 = max(x1, x); y0 = min(y0, y); y1 = max(y1, y) } }
    return x1 < 0 ? [] : [r(CGFloat(x0) / scale), r(CGFloat(y0) / scale), r(CGFloat(x1 - x0 + 1) / scale), r(CGFloat(y1 - y0 + 1) / scale)]
}

func symbolWeight(_ name: String) -> UIImage.SymbolWeight {
    ["light": .light, "regular": .regular, "semibold": .semibold, "bold": .bold][name]!
}

func symbols(_ list: [String], _ out: String) {
    var found: [String: Any] = [:]
    for name in list {
        var measured: [[String: Any]] = []
        for (weight, _) in weights where ["light", "regular", "semibold", "bold"].contains(weight) { for (scale, s, _) in scales {
            guard let image = UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: 17, weight: symbolWeight(weight), scale: s)) else { continue }
            let i = image.alignmentRectInsets
            measured.append(["weight": weight, "scale": scale, "size": [r(image.size.width), r(image.size.height)], "insets": [r(i.top), r(i.left), r(i.bottom), r(i.right)],
                             "baseline": r(image.baselineOffsetFromBottom ?? -1), "ink": ink(image)])
        } }
        if !measured.isEmpty { found[name] = measured }
    }
    write(["pointSize": 17, "symbols": found, "missing": list.filter { found[$0] == nil }], out)
}

@MainActor func size<V: View>(_ view: V, width: CGFloat = 2000) -> [Double] {
    let s = UIHostingController(rootView: view).sizeThatFits(in: CGSize(width: width, height: 4000))
    return [r(s.width), r(s.height)]
}

@MainActor func swiftui(_ list: [String], _ out: String) {
    let sample = "Hamburgefonstiv 0123456789"
    var byStyle: [String: Any] = [:]
    for (name, _, style) in styles {
        byStyle[name] = [
            "lines": (1 ... 4).map { n in size(Text(Array(repeating: sample, count: n).joined(separator: "\n")).font(.system(style)))[1] },
            "width": size(Text(sample).font(.system(style)))[0],
            "bold": size(Text(sample).font(.system(style)).bold())[0],
        ]
    }
    var bySize: [String: Any] = [:]
    for n in Array(8 ... 40) + [44, 48, 52, 56, 60, 64, 72, 80, 96] {
        bySize["\(n)"] = ["lines": (1 ... 3).map { k in size(Text(Array(repeating: sample, count: k).joined(separator: "\n")).font(.system(size: CGFloat(n))))[1] }]
    }
    var images: [String: Any] = [:]
    for name in list where UIImage(systemName: name) != nil {
        var byScale: [String: Any] = [:]
        for (scale, _, s) in scales { byScale[scale] = size(Image(systemName: name).font(.system(size: 17)).imageScale(s)) }
        images[name] = byScale
    }
    write(["styles": byStyle, "sizes": bySize, "images": images], out)
}

@MainActor func sheet(_ list: [String], _ folder: String) {
    let cell = CGSize(width: 150, height: 84), columns = 8, rows = 12
    for (page, start) in stride(from: 0, to: list.count, by: columns * rows).enumerated() {
        let part = list[start ..< min(list.count, start + columns * rows)]
        let format = UIGraphicsImageRendererFormat(); format.scale = 3; format.opaque = true
        let picture = UIGraphicsImageRenderer(size: CGSize(width: cell.width * CGFloat(columns), height: cell.height * CGFloat(rows)), format: format).pngData { context in
            UIColor.white.setFill(); context.fill(CGRect(x: 0, y: 0, width: 1200, height: 1100))
            for (i, name) in part.enumerated() {
                let at = CGPoint(x: CGFloat(i % columns) * cell.width, y: CGFloat(i / columns) * cell.height)
                if let image = UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: 34))?.withTintColor(.black, renderingMode: .alwaysOriginal) {
                    image.draw(at: CGPoint(x: at.x + (cell.width - image.size.width) / 2, y: at.y + 6))
                }
                (name as NSString).draw(in: CGRect(x: at.x + 2, y: at.y + 56, width: cell.width - 4, height: 28), withAttributes: [.font: UIFont.systemFont(ofSize: 9), .foregroundColor: UIColor.darkGray])
            }
        }
        try! picture.write(to: URL(fileURLWithPath: "\(folder)/sheet-\(page).png"))
    }
}

func large(_ list: [String], _ out: String) {
    var found: [String: Any] = [:]
    func size(_ name: String, _ points: CGFloat, _ weight: UIImage.SymbolWeight, _ scale: UIImage.SymbolScale) -> [Double]? {
        guard let i = UIImage(systemName: name, withConfiguration: UIImage.SymbolConfiguration(pointSize: points, weight: weight, scale: scale)) else { return nil }
        return [r(i.size.width - i.alignmentRectInsets.left - i.alignmentRectInsets.right), r(i.size.height), r(i.baselineOffsetFromBottom ?? -1)]
    }
    for name in list {
        var measured: [String: [Double]] = [:]
        for weight in ["light", "regular", "semibold", "bold"] { for (scale, s, _) in scales { measured["\(weight) \(scale)"] = size(name, 170, symbolWeight(weight), s) } }
        for points in [12, 13, 15, 20, 22, 24, 28, 34, 40, 48, 60] as [CGFloat] { measured["\(Int(points))"] = size(name, points, .regular, .medium) }
        if !measured.isEmpty { found[name] = measured }
    }
    write(["symbols": found], out)
}

switch args[1] {
case "large": large(names(args[2]), args[3])
case "text": text(args[2])
case "symbols": symbols(names(args[2]), args[3])
case "swiftui": MainActor.assumeIsolated { swiftui(names(args[2]), args[3]) }
case "sheet": MainActor.assumeIsolated { sheet(names(args[2]), args[3]) }
default: exit(2)
}
