// What an app offers to share, and what it takes from the clipboard, in the types other frameworks
// declare (CoreTransferable, UniformTypeIdentifiers).
public import AppleAdditions
public import CoreTransferable
public import Foundation
@_spi(ForOpenSwiftUIOnly) public import OpenSwiftUI
import UIKit
public import UniformTypeIdentifiers

/// What a share sheet would show of an item.
public struct SharePreview<Image, Icon> {
    let title: Text
}
extension SharePreview where Image: Transferable, Icon: Transferable {
    public init(_ titleKey: LocalizedStringKey, image: Image, icon: Icon) { title = Text(titleKey) }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, image: Image, icon: Icon) { self.title = Text(title) }
    public init(_ title: Text, image: Image, icon: Icon) { self.title = title }
}
extension SharePreview where Image: Transferable, Icon == Never {
    public init(_ titleKey: LocalizedStringKey, image: Image) { title = Text(titleKey) }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, image: Image) { self.title = Text(title) }
    public init(_ title: Text, image: Image) { self.title = title }
}
extension SharePreview where Image == Never, Icon == Never {
    public init(_ titleKey: LocalizedStringKey) { title = Text(titleKey) }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S) { self.title = Text(title) }
    public init(_ title: Text) { self.title = title }
}

// The initializers Apple documents for ShareLink, beside OpenSwiftUI's own for a string and a URL: anything that can
// be transferred, one or several, with a title, a label and a preview. The link's look depends on none of the previews.

extension ShareLink where PreviewImage == Never, PreviewIcon == Never, Data.Element: Transferable {
    @_disfavoredOverload
    public init(items: Data, subject: Text? = nil, message: Text? = nil, @ViewBuilder label: () -> Label) { self.init(offering: items, label: label()) }
    @_disfavoredOverload
    public init<I: Transferable>(item: I, subject: Text? = nil, message: Text? = nil, @ViewBuilder label: () -> Label) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), label: label()) }
}
extension ShareLink where PreviewImage == Never, PreviewIcon == Never, Data.Element: Transferable, Label == DefaultShareLinkLabel {
    @_disfavoredOverload
    public init(items: Data, subject: Text? = nil, message: Text? = nil) { self.init(offering: items, title: nil) }
    @_disfavoredOverload
    public init(_ titleKey: LocalizedStringKey, items: Data, subject: Text? = nil, message: Text? = nil) { self.init(offering: items, title: Text(titleKey)) }
    @_disfavoredOverload
    public init(_ title: Text, items: Data, subject: Text? = nil, message: Text? = nil) { self.init(offering: items, title: title) }
    @_disfavoredOverload
    public init<I: Transferable>(item: I, subject: Text? = nil, message: Text? = nil) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: nil) }
    @_disfavoredOverload
    public init<I: Transferable>(_ titleKey: LocalizedStringKey, item: I, subject: Text? = nil, message: Text? = nil) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: Text(titleKey)) }
    @_disfavoredOverload
    public init<I: Transferable>(_ title: Text, item: I, subject: Text? = nil, message: Text? = nil) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: title) }
}
extension ShareLink where Data.Element: Transferable {
    public init(items: Data, subject: Text? = nil, message: Text? = nil, preview: @escaping (Data.Element) -> SharePreview<PreviewImage, PreviewIcon>, @ViewBuilder label: () -> Label) { self.init(offering: items, label: label()) }
    public init<I: Transferable>(item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<PreviewImage, PreviewIcon>, @ViewBuilder label: () -> Label) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), label: label()) }
}
extension ShareLink where Data.Element: Transferable, Label == DefaultShareLinkLabel {
    public init(items: Data, subject: Text? = nil, message: Text? = nil, preview: @escaping (Data.Element) -> SharePreview<PreviewImage, PreviewIcon>) { self.init(offering: items, title: nil) }
    public init(_ titleKey: LocalizedStringKey, items: Data, subject: Text? = nil, message: Text? = nil, preview: @escaping (Data.Element) -> SharePreview<PreviewImage, PreviewIcon>) { self.init(offering: items, title: Text(titleKey)) }
    @_disfavoredOverload
    public init<S: StringProtocol>(_ title: S, items: Data, subject: Text? = nil, message: Text? = nil, preview: @escaping (Data.Element) -> SharePreview<PreviewImage, PreviewIcon>) { self.init(offering: items, title: Text(title)) }
    public init(_ title: Text, items: Data, subject: Text? = nil, message: Text? = nil, preview: @escaping (Data.Element) -> SharePreview<PreviewImage, PreviewIcon>) { self.init(offering: items, title: title) }
    public init<I: Transferable>(item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<PreviewImage, PreviewIcon>) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: nil) }
    public init<I: Transferable>(_ titleKey: LocalizedStringKey, item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<PreviewImage, PreviewIcon>) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: Text(titleKey)) }
    @_disfavoredOverload
    public init<S: StringProtocol, I: Transferable>(_ title: S, item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<PreviewImage, PreviewIcon>) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: Text(title)) }
    public init<I: Transferable>(_ title: Text, item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<PreviewImage, PreviewIcon>) where Data == CollectionOfOne<I> { self.init(offering: CollectionOfOne(item), title: title) }
}

// MARK: - PasteButton

/// A button that reads the clipboard when it is pressed (UIPasteboard's, which the `clipboard` knob fills).
public struct PasteButton: View {
    private let paste: () -> Void

    /// Text and links are read; another type finds nothing.
    public init<T: Transferable>(payloadType: T.Type, onPaste: @escaping ([T]) -> Void) {
        paste = {
            let board = UIPasteboard.general
            let found: [T] = [board.string as Any?, board.string.flatMap { URL(string: $0) } as Any?].compactMap { $0 as? T }
            if !found.isEmpty { onPaste(Array(found.prefix(1))) }
        }
    }
    public init(supportedContentTypes: [UTType], payloadAction: @escaping ([NSItemProvider]) -> Void) {
        paste = {
            if let text = UIPasteboard.general.string { payloadAction([NSItemProvider(item: text, typeIdentifier: "public.utf8-plain-text")]) }
        }
    }

    public var body: some View { Button(action: paste) { Label("Paste", systemImage: "doc.on.clipboard") } }
}

/// An image can be offered, though it is not drawn to be sent, and made of a picture's bytes.
extension Image: @retroactive Transferable {
    public static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(contentType: .image, exporting: { (_: Image) -> Data in throw CocoaError(.featureUnsupported) }, importing: { data in
            guard let image = UIImage(data: data) else { throw CocoaError(.coderReadCorrupt) }
            return Image(uiImage: image)
        })
    }
}
