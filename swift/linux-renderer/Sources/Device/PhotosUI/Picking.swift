// What a picked photo gives: its file's bytes, as the type the app asks for reads them. The library it is picked from is
// SystemSheets' (the `photos` knob, or motu's own pictures).
import AppleStubs
import AppleAdditions
import CoreTransferable
import Foundation
import Photos
import SwiftUI
import UIKit
import UniformTypeIdentifiers

public struct PhotosPickerItem: Equatable, Hashable, Sendable {
    let file: URL?
    /// The library's own name for it: its file's, where the app gave a library.
    public let itemIdentifier: String?
    public var supportedContentTypes: [UTType] { file.map { [$0.pathExtension.lowercased() == "png" ? .png : .jpeg] } ?? [] }

    init(file: URL, isIdentified: Bool = false) {
        self.file = file
        itemIdentifier = isIdentified ? file.path : nil
    }

    public init(itemIdentifier: String) {
        self.itemIdentifier = itemIdentifier
        file = itemIdentifier.hasPrefix("/") ? URL(fileURLWithPath: itemIdentifier) : nil
    }

    public func loadTransferable<T: Transferable>(type: T.Type) async throws -> T? {
        guard let file else { return nil }
        return try await T._import(Data(contentsOf: file))
    }

    @discardableResult public func loadTransferable<T: Transferable>(type: T.Type, completionHandler: @escaping @Sendable (Result<T?, any Error>) -> Void) -> Progress {
        Task {
            nonisolated(unsafe) let loaded: Result<T?, any Error>
            do { loaded = .success(try await loadTransferable(type: type)) } catch { loaded = .failure(error) }
            completionHandler(loaded)
        }
        return Progress(totalUnitCount: 1)
    }

    public struct EncodingDisambiguationPolicy: Equatable, Hashable, Sendable {
        private let name: String
        public static let automatic = Self(name: "automatic"), current = Self(name: "current"), compatible = Self(name: "compatible")
    }
}

extension PHLivePhoto {
    @discardableResult public class func request(withResourceFileURLs fileURLs: [URL], placeholderImage image: UIImage?, targetSize: CGSize, contentMode: PHImageContentMode, resultHandler: @escaping (PHLivePhoto?, [AnyHashable: Any]) -> Void) -> PHLivePhotoRequestID { resultHandler(nil, [:]); return 0 }
}

public struct PHPickerResult: Equatable, Hashable {
    public let itemProvider: NSItemProvider
    public let assetIdentifier: String?
}

extension PHPickerViewController: MotuViewHosting {
    public var motuHostedView: AnyView {
        // Any number is 0.
        let limit = configuration.selectionLimit
        return AnyView(MotuPhotoGrid(limit: limit > 0 ? limit : nil) { [self] files in
            Witnesses.record("photos", files.isEmpty ? "asked for pictures: cancelled" : "picked \(files.map(\.lastPathComponent).joined(separator: ", "))")
            delegate?.picker(self, didFinishPicking: files.compactMap { file -> PHPickerResult? in
                guard let image = UIImage(contentsOfFile: file.path) else { return nil }
                let provider = NSItemProvider(object: image)
                provider.suggestedName = file.deletingPathExtension().lastPathComponent
                return PHPickerResult(itemProvider: provider, assetIdentifier: nil)
            })
        })
    }
}

/// No photo here moves: asked for as one, it is not there.
extension PHLivePhoto: @retroactive Transferable, @unchecked Sendable {
    public static var transferRepresentation: some TransferRepresentation {
        DataRepresentation(importedContentType: .livePhoto) { _ in throw CocoaError(.fileReadCorruptFile) }
    }
}
