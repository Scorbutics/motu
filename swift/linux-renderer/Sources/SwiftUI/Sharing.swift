// What an app offers to share, and what it takes from a drop or the clipboard, in the types other frameworks
// declare (CoreTransferable, UniformTypeIdentifiers). No share sheet opens and nothing is dragged in here.
public import AppleAdditions
public import CoreTransferable
public import Foundation
public import OpenSwiftUI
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

extension ShareLink where PreviewImage == Never, PreviewIcon == Never, Label == DefaultShareLinkLabel {
    /// An item with a preview of its own: the button's look does not depend on either.
    public init<I: Transferable, A, B>(item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<A, B>) where Data == CollectionOfOne<String> {
        self.init(item: "\(item)", subject: subject, message: message)
    }
    public init<I: Transferable, A, B>(_ titleKey: LocalizedStringKey, item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<A, B>) where Data == CollectionOfOne<String> {
        self.init(titleKey, item: "\(item)", subject: subject, message: message)
    }
}
extension ShareLink where PreviewImage == Never, PreviewIcon == Never {
    public init<I: Transferable, A, B>(item: I, subject: Text? = nil, message: Text? = nil, preview: SharePreview<A, B>, @ViewBuilder label: () -> Label) where Data == CollectionOfOne<String> {
        self.init(item: "\(item)", subject: subject, message: message, label: label)
    }
}

// MARK: - Drops

extension View {
    nonisolated public func onDrop(of supportedContentTypes: [UTType], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider]) -> Bool) -> some View { self }
    nonisolated public func onDrop(of supportedContentTypes: [UTType], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider], _ location: CGPoint) -> Bool) -> some View { self }
    nonisolated public func onDrop(of supportedContentTypes: [UTType], delegate: any DropDelegate) -> some View { self }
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
