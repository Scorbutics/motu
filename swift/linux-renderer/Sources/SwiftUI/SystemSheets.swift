// What iOS opens for an app in a process of its own, on Linux: the share sheet and the photo library. The share sheet
// copies what it is given or saves it in the person's downloads; the library holds what the device's knob says
// (`photos`: paths), else six pictures of motu's own, as a new Simulator has some.
import AppleStubs
import Foundation
@_spi(Headless) import OpenSwiftUI
import UIKit

// MARK: - Sharing

@MainActor
public enum MotuSharing {
    /// The share sheet has what this machine can do with what is shared.
    public static func start() {
        _HeadlessSharing.name = name
        _HeadlessSharing.copy = { items in
            for case let image as UIImage in items { UIPasteboard.general.image = image }
            let words = items.compactMap(text)
            if !words.isEmpty { UIPasteboard.general.string = words.joined(separator: "\n") }
            Witnesses.record("share", "copied \(items.map(name).joined(separator: ", "))")
        }
        _HeadlessSharing.save = { items in
            let saved = items.compactMap(save)
            Witnesses.record("share", saved.isEmpty ? "nothing to save" : "saved \(saved.map(\.lastPathComponent).joined(separator: ", "))")
        }
    }

    static func name(_ item: Any) -> String {
        switch item {
        case let url as URL: url.isFileURL ? url.lastPathComponent : url.host ?? url.absoluteString
        case is UIImage: "Image"
        case let data as Data: "\(data.count) bytes"
        default: text(item) ?? "\(type(of: item))"
        }
    }

    private static func text(_ item: Any) -> String? {
        switch item {
        case let words as String: words
        case let words as NSString: "\(words)"
        case let words as NSAttributedString: words.string
        case let url as URL: url.absoluteString
        case let url as NSURL: url.absoluteString
        default: nil
        }
    }

    private static func save(_ item: Any) -> URL? {
        let files = FileManager.default
        guard let folder = files.urls(for: .downloadsDirectory, in: .userDomainMask).first else { return nil }
        let (name, data): (String, Data?) = switch item {
        case let url as URL where url.isFileURL: (url.lastPathComponent, try? Data(contentsOf: url))
        case let image as UIImage: ("Image.png", image.pngData())
        case let data as Data: ("Data", data)
        default: ("Text.txt", text(item).map { Data($0.utf8) })
        }
        guard let data else { return nil }
        // Beside what is there, not over it.
        let base = (name as NSString).deletingPathExtension, ending = (name as NSString).pathExtension
        var there = folder.appendingPathComponent(name), count = 2
        while files.fileExists(atPath: there.path) {
            there = folder.appendingPathComponent(ending.isEmpty ? "\(base) \(count)" : "\(base) \(count).\(ending)")
            count += 1
        }
        do {
            try files.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: there)
            return there
        } catch { return nil }
    }
}

extension UIActivityViewController: MotuViewHosting {
    public var motuHostedView: AnyView {
        let given = _stubValues.stored("UIActivityViewController.items") as? [Any] ?? []
        // An item may be what says it.
        let items = given.map { ($0 as? any UIActivityItemSource).map { $0.activityViewController(self, itemForActivityType: nil) ?? $0.activityViewControllerPlaceholderItem(self) } ?? $0 }
        return AnyView(ActivityView(controller: self, items: items))
    }

    private struct ActivityView: View {
        let controller: UIActivityViewController
        let items: [Any]
        @Environment(\.dismiss) private var dismiss

        var body: some View {
            _HeadlessActivitySheet(items: items) { activity in
                let type: UIActivity.ActivityType? = activity == nil ? nil : activity == .copied ? .copyToPasteboard : UIActivity.ActivityType(rawValue: "com.apple.DocumentManagerUICore.SaveToFiles")
                dismiss()
                controller.completionWithItemsHandler?(type, activity != nil, nil, nil)
            }
        }
    }
}

// MARK: - The photo library

@MainActor
public enum MotuPhotos {
    /// The pictures' files.
    public static var library: [URL] {
        let known = Knobs.value("photos", default: [String]())
        return known.isEmpty ? samples : known.map { URL(fileURLWithPath: $0) }
    }

    /// Two colours from the top to the bottom, as a sky is.
    private static let samples: [URL] = {
        let skies: [((Double, Double, Double), (Double, Double, Double))] = [
            ((38, 84, 163), (250, 190, 130)), ((90, 170, 220), (220, 240, 245)), ((40, 100, 60), (190, 215, 110)),
            ((110, 60, 140), (245, 160, 170)), ((60, 65, 75), (190, 195, 205)), ((190, 80, 50), (250, 220, 140)),
        ]
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("motu-photos")
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return skies.enumerated().map { index, sky in
            let file = folder.appendingPathComponent("photo-\(index + 1).png")
            if !FileManager.default.fileExists(atPath: file.path) { try? picture(sky.0, sky.1).write(to: file) }
            return file
        }
    }()

    /// A PNG, not compressed.
    private static func picture(_ top: (Double, Double, Double), _ bottom: (Double, Double, Double)) -> Data {
        let width = 240, height = 320
        var rows: [UInt8] = []
        rows.reserveCapacity(height * (3 * width + 1))
        for y in 0 ..< height {
            let t = Double(y) / Double(height - 1)
            let colour = [(top.0, bottom.0), (top.1, bottom.1), (top.2, bottom.2)].map { UInt8($0.0 + ($0.1 - $0.0) * t) }
            rows.append(0)
            for _ in 0 ..< width { rows += colour }
        }
        func big(_ value: UInt32) -> [UInt8] { [24, 16, 8, 0].map { UInt8(truncatingIfNeeded: value >> $0) } }
        var stream: [UInt8] = [0x78, 0x01]
        var from = 0
        while from < rows.count {
            let count = min(65535, rows.count - from)
            stream += [from + count == rows.count ? 1 : 0, UInt8(count & 255), UInt8(count >> 8), UInt8(~count & 255), UInt8((~count >> 8) & 255)]
            stream += rows[from ..< from + count]
            from += count
        }
        var a: UInt32 = 1, b: UInt32 = 0
        for byte in rows { a = (a + UInt32(byte)) % 65521; b = (b + a) % 65521 }
        stream += big(b << 16 | a)
        let table: [UInt32] = (0 ..< 256).map { n in (0 ..< 8).reduce(UInt32(n)) { c, _ in c & 1 == 1 ? 0xEDB8_8320 ^ (c >> 1) : c >> 1 } }
        func chunk(_ name: String, _ data: [UInt8]) -> [UInt8] {
            let body = Array(name.utf8) + data
            let sum = body.reduce(UInt32.max) { table[Int(($0 ^ UInt32($1)) & 255)] ^ ($0 >> 8) } ^ .max
            return big(UInt32(data.count)) + body + big(sum)
        }
        return Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]
            + chunk("IHDR", big(UInt32(width)) + big(UInt32(height)) + [8, 2, 0, 0, 0]) + chunk("IDAT", stream) + chunk("IEND", []))
    }
}

/// The library to choose from: one picture at a touch, or several and Add.
public struct MotuPhotoGrid: View {
    let limit: Int?
    let done: @MainActor ([URL]) -> Void
    @State private var chosen: [URL]

    /// `limit`: how many at most (nil: any number). `done` with none: cancelled.
    public init(limit: Int?, chosen: [URL] = [], done: @escaping @MainActor ([URL]) -> Void) {
        self.limit = limit
        self.done = done
        _chosen = State(initialValue: chosen)
    }

    public var body: some View {
        VStack(spacing: 0) {
            ZStack {
                Text("Photos").font(.headline)
                HStack {
                    Button("Cancel") { done([]) }
                    Spacer()
                    if limit != 1 { Button("Add") { done(chosen) }.bold().disabled(chosen.isEmpty) }
                }
            }
            .padding(.horizontal, 16)
            .frame(height: 56)
            ScrollView {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 2), count: 3), spacing: 2) {
                    ForEach(Array(MotuPhotos.library.enumerated()), id: \.element) { index, file in
                        Button { choose(file) } label: { cell(file) }
                            .buttonStyle(.plain)
                            .accessibilityLabel(Text(verbatim: "Photo \(index + 1)"))
                            .accessibilityAddTraits(chosen.contains(file) ? .isSelected : [])
                    }
                }
            }
        }
    }

    private func cell(_ file: URL) -> some View {
        Color.clear
            .aspectRatio(1, contentMode: .fit)
            .overlay { if let image = UIImage(contentsOfFile: file.path) { Image(uiImage: image).resizable().scaledToFill() } }
            .clipped()
            .overlay(alignment: .bottomTrailing) {
                if chosen.contains(file) {
                    Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                        .frame(width: 22, height: 22)
                        .background(Circle().fill(.blue).strokeBorder(.white, lineWidth: 1.5))
                        .padding(6)
                }
            }
            .contentShape(Rectangle())
    }

    private func choose(_ file: URL) {
        if limit == 1 { return done([file]) }
        if let index = chosen.firstIndex(of: file) { chosen.remove(at: index) } else if limit.map({ chosen.count < $0 }) != false { chosen.append(file) }
    }
}

extension UIImagePickerController: MotuViewHosting {
    public var motuHostedView: AnyView {
        AnyView(MotuPhotoGrid(limit: 1) { [self] files in
            Witnesses.record("photos", files.isEmpty ? "asked for a picture: cancelled" : "picked \(files[0].lastPathComponent)")
            // The app puts the picker away itself, as it does on iOS.
            guard let delegate = delegate as? any UIImagePickerControllerDelegate else { return }
            guard let file = files.first, let image = UIImage(contentsOfFile: file.path) else { return delegate.imagePickerControllerDidCancel(self) }
            var info: [InfoKey: Any] = [.originalImage: image, .imageURL: file, .mediaType: "public.image"]
            if allowsEditing { info[.editedImage] = image }
            delegate.imagePickerController(self, didFinishPickingMediaWithInfo: info)
        })
    }
}
