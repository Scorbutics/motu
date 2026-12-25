// Documents an app writes and reads by type, and the drags that carry an item provider: SwiftUI's own signatures over
// the types other frameworks declare (UniformTypeIdentifiers, Foundation's file wrappers and item providers).
public import AppleAdditions
public import CoreTransferable
public import Foundation
@_spi(Headless) public import OpenSwiftUI
public import UniformTypeIdentifiers
import AppleStubs
import UIKit
#if canImport(OpenCombine)
public import OpenCombine
#endif

// MARK: - Documents

/// A type that you use to serialize documents to and from file.
@preconcurrency
public protocol FileDocument: Sendable {
    static var readableContentTypes: [UTType] { get }
    static var writableContentTypes: [UTType] { get }
    init(configuration: Self.ReadConfiguration) throws
    typealias ReadConfiguration = FileDocumentReadConfiguration
    func fileWrapper(configuration: Self.WriteConfiguration) throws -> FileWrapper
    typealias WriteConfiguration = FileDocumentWriteConfiguration
}
extension FileDocument { public static var writableContentTypes: [UTType] { readableContentTypes } }

/// The configuration for reading file contents.
public struct FileDocumentReadConfiguration {
    public let contentType: UTType
    public let file: FileWrapper
}

/// The configuration for serializing file contents.
public struct FileDocumentWriteConfiguration {
    public let contentType: UTType
    public let existingFile: FileWrapper?
}

/// A type that you use to serialize reference type documents to and from file.
@preconcurrency
public protocol ReferenceFileDocument: ObservableObject, Sendable {
    associatedtype Snapshot
    static var readableContentTypes: [UTType] { get }
    static var writableContentTypes: [UTType] { get }
    init(configuration: Self.ReadConfiguration) throws
    typealias ReadConfiguration = FileDocumentReadConfiguration
    func snapshot(contentType: UTType) throws -> Self.Snapshot
    func fileWrapper(snapshot: Self.Snapshot, configuration: Self.WriteConfiguration) throws -> FileWrapper
    typealias WriteConfiguration = FileDocumentWriteConfiguration
}
extension ReferenceFileDocument { public static var writableContentTypes: [UTType] { readableContentTypes } }

extension View {
    nonisolated public func fileExporter<D: FileDocument>(isPresented: Binding<Bool>, document: D?, contentType: UTType, defaultFilename: String? = nil, onCompletion: @escaping (_ result: Result<URL, any Error>) -> Void) -> some View {
        modifier(FileWriting(isPresented: isPresented, files: { document.map { [$0.file(contentType)] } ?? [] }, type: contentType, name: defaultFilename, done: { onCompletion($0.map { $0[0] }) }, cancelled: {}))
    }
    nonisolated public func fileExporter<C: Collection>(isPresented: Binding<Bool>, documents: C, contentType: UTType, onCompletion: @escaping (_ result: Result<[URL], any Error>) -> Void) -> some View where C.Element: FileDocument {
        modifier(FileWriting(isPresented: isPresented, files: { documents.map { $0.file(contentType) } }, type: contentType, name: nil, done: onCompletion, cancelled: {}))
    }
    nonisolated public func fileExporter<D: FileDocument>(isPresented: Binding<Bool>, document: D?, contentTypes: [UTType] = [], defaultFilename: String? = nil, onCompletion: @escaping (Result<URL, any Error>) -> Void, onCancellation: @escaping () -> Void = {}) -> some View {
        let type = contentTypes.first ?? D.writableContentTypes.first ?? .data
        return modifier(FileWriting(isPresented: isPresented, files: { document.map { [$0.file(type)] } ?? [] }, type: type, name: defaultFilename, done: { onCompletion($0.map { $0[0] }) }, cancelled: onCancellation))
    }
    nonisolated public func fileExporter<C: Collection>(isPresented: Binding<Bool>, documents: C, contentTypes: [UTType] = [], onCompletion: @escaping (Result<[URL], any Error>) -> Void, onCancellation: @escaping () -> Void = {}) -> some View where C.Element: FileDocument {
        let type = contentTypes.first ?? C.Element.writableContentTypes.first ?? .data
        return modifier(FileWriting(isPresented: isPresented, files: { documents.map { $0.file(type) } }, type: type, name: nil, done: onCompletion, cancelled: onCancellation))
    }
    nonisolated public func fileExporter<D: ReferenceFileDocument>(isPresented: Binding<Bool>, document: D?, contentType: UTType, defaultFilename: String? = nil, onCompletion: @escaping (_ result: Result<URL, any Error>) -> Void) -> some View {
        modifier(FileWriting(isPresented: isPresented, files: { document.map { [$0.file(contentType)] } ?? [] }, type: contentType, name: defaultFilename, done: { onCompletion($0.map { $0[0] }) }, cancelled: {}))
    }

    /// The files are moved to the folder the `files.picked` knob names first; without it the user cancels.
    nonisolated public func fileMover(isPresented: Binding<Bool>, file: URL?, onCompletion: @escaping (_ result: Result<URL, any Error>) -> Void) -> some View {
        modifier(FileMoving(isPresented: isPresented, files: file.map { [$0] } ?? [], done: { onCompletion($0.map { $0[0] }) }, cancelled: {}))
    }
    nonisolated public func fileMover<C: Collection>(isPresented: Binding<Bool>, files: C, onCompletion: @escaping (_ result: Result<[URL], any Error>) -> Void) -> some View where C.Element == URL {
        modifier(FileMoving(isPresented: isPresented, files: Array(files), done: onCompletion, cancelled: {}))
    }

    // What the browser iOS presents would show: it is not drawn.
    nonisolated public func fileExporterFilenameLabel(_ label: Text?) -> some View { self }
    nonisolated public func fileExporterFilenameLabel(_ labelKey: LocalizedStringKey) -> some View { self }
    @_disfavoredOverload nonisolated public func fileExporterFilenameLabel<S: StringProtocol>(_ label: S) -> some View { self }
    nonisolated public func fileDialogDefaultDirectory(_ defaultDirectory: URL?) -> some View { self }
    nonisolated public func fileDialogCustomizationID(_ id: String) -> some View { self }
    nonisolated public func fileDialogMessage(_ message: Text?) -> some View { self }
    nonisolated public func fileDialogMessage(_ messageKey: LocalizedStringKey) -> some View { self }
    @_disfavoredOverload nonisolated public func fileDialogMessage<S: StringProtocol>(_ message: S) -> some View { self }
    nonisolated public func fileDialogConfirmationLabel(_ label: Text?) -> some View { self }
    nonisolated public func fileDialogConfirmationLabel(_ labelKey: LocalizedStringKey) -> some View { self }
    @_disfavoredOverload nonisolated public func fileDialogConfirmationLabel<S: StringProtocol>(_ label: S) -> some View { self }
}

extension FileDocument {
    fileprivate func file(_ type: UTType) -> Result<FileWrapper, any Error> { Result { try fileWrapper(configuration: .init(contentType: type, existingFile: nil)) } }
}
extension ReferenceFileDocument {
    fileprivate func file(_ type: UTType) -> Result<FileWrapper, any Error> { Result { try fileWrapper(snapshot: snapshot(contentType: type), configuration: .init(contentType: type, existingFile: nil)) } }
}

/// The user saves at once, under the name offered, in the app's documents.
private struct FileWriting: ViewModifier {
    @Binding var isPresented: Bool
    var files: () -> [Result<FileWrapper, any Error>]
    var type: UTType
    var name: String?
    var done: (Result<[URL], any Error>) -> Void
    var cancelled: () -> Void

    func body(content: Content) -> some View {
        content
            .onChange(of: isPresented) { _, presented in if presented { write() } }
            .onAppear { if isPresented { write() } }
    }

    private func write() {
        isPresented = false
        let result = Result { () throws -> [URL] in
            let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            return try files().map { file in
                let file = try file.get()
                var name = name ?? file.preferredFilename ?? "Untitled"
                if let ending = type.preferredFilenameExtension, (name as NSString).pathExtension.isEmpty { name += ".\(ending)" }
                let url = folder.appendingPathComponent(name)
                try file.write(to: url, options: .atomic, originalContentsURL: nil)
                return url
            }
        }
        switch result {
        case let .success(urls):
            Witnesses.record("files", urls.isEmpty ? "nothing to export" : "exported \(urls.map(\.lastPathComponent).joined(separator: ", "))")
            if urls.isEmpty { cancelled() } else { done(result) }
        case let .failure(error):
            Witnesses.record("files", "export failed: \(error)")
            done(result)
        }
    }
}

private struct FileMoving: ViewModifier {
    @Binding var isPresented: Bool
    var files: [URL]
    var done: (Result<[URL], any Error>) -> Void
    var cancelled: () -> Void

    func body(content: Content) -> some View {
        content.onChange(of: isPresented) { _, presented in
            guard presented else { return }
            isPresented = false
            guard !files.isEmpty, let folder = Knobs.value("files.picked", default: [String]()).first else { return cancelled() }
            done(Result {
                try files.map { file in
                    let to = URL(fileURLWithPath: folder).appendingPathComponent(file.lastPathComponent)
                    try FileManager.default.moveItem(at: file, to: to)
                    return to
                }
            })
        }
    }
}

// MARK: - Drags inside the app

extension NSItemProvider {
    fileprivate var dragged: [DragItem] { [DragItem(provider: self, types: registeredTypeIdentifiers)] }
}
extension [DragItem] {
    fileprivate var providers: [NSItemProvider] { compactMap { $0.provider as? NSItemProvider } }
}

extension View {
    /// The item is asked for as it is lifted. Nothing is drawn under the finger.
    nonisolated public func onDrag(_ data: @escaping () -> NSItemProvider) -> some View { dragSource { data().dragged } }
    nonisolated public func onDrag<V: View>(_ data: @escaping () -> NSItemProvider, @ViewBuilder preview: () -> V) -> some View { dragSource { data().dragged } }

    nonisolated public func onDrop(of supportedContentTypes: [UTType], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider]) -> Bool) -> some View {
        dropDestination(types: supportedContentTypes.map(\.identifier), isTargeted: { isTargeted?.wrappedValue = $0 }) { items, _ in action(items.providers) }
    }
    nonisolated public func onDrop(of supportedContentTypes: [UTType], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider], _ location: CGPoint) -> Bool) -> some View {
        dropDestination(types: supportedContentTypes.map(\.identifier), isTargeted: { isTargeted?.wrappedValue = $0 }) { items, point in action(items.providers, point) }
    }
    nonisolated public func onDrop(of supportedContentTypes: [UTType], delegate: any DropDelegate) -> some View {
        dropDestination(types: supportedContentTypes.map(\.identifier), delegate: delegate)
    }
    nonisolated public func onDrop(of supportedTypes: [String], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider]) -> Bool) -> some View {
        dropDestination(types: supportedTypes, isTargeted: { isTargeted?.wrappedValue = $0 }) { items, _ in action(items.providers) }
    }
    nonisolated public func onDrop(of supportedTypes: [String], isTargeted: Binding<Bool>?, perform action: @escaping (_ providers: [NSItemProvider], _ location: CGPoint) -> Bool) -> some View {
        dropDestination(types: supportedTypes, isTargeted: { isTargeted?.wrappedValue = $0 }) { items, point in action(items.providers, point) }
    }
}

extension DropInfo {
    public func itemProviders(for contentTypes: [UTType]) -> [NSItemProvider] { itemProviders(for: contentTypes.map(\.identifier)) }
    public func itemProviders(for types: [String]) -> [NSItemProvider] { items(of: types).providers }
    public func hasItemsConforming(to contentTypes: [UTType]) -> Bool { hasItemsConforming(to: contentTypes.map(\.identifier)) }
}

extension DynamicViewContent {
    nonisolated public func onInsert(of supportedContentTypes: [UTType], perform action: @escaping (Int, [NSItemProvider]) -> Void) -> some DynamicViewContent {
        insertDestination(types: supportedContentTypes.map(\.identifier)) { action($0, $1.providers) }
    }
    nonisolated public func onInsert(of acceptedTypeIdentifiers: [String], perform action: @escaping (Int, [NSItemProvider]) -> Void) -> some DynamicViewContent {
        insertDestination(types: acceptedTypeIdentifiers) { action($0, $1.providers) }
    }
}
