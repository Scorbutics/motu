// The files an app is given, on Linux: what is in its own documents and in Downloads (where what it shared was saved), as if
// it all were on the telephone. The frame is iOS's (motu's Files, ios-apps run 52195068758); the simulator had no file to
// show, so how a file stands in it is not measured.
import AppleStubs
import Foundation
@_spi(Headless) public import OpenSwiftUI
public import UIKit
public import UniformTypeIdentifiers

public struct MotuFileBrowser: View {
    let types: [UTType]
    let isMany: Bool
    let done: @MainActor ([URL]) -> Void
    @State private var folders: [URL] = []
    @State private var chosen: [URL] = []
    @State private var search = ""

    /// `done` with none: cancelled.
    public init(types: [UTType], isMany: Bool, done: @escaping @MainActor ([URL]) -> Void) {
        self.types = types
        self.isMany = isMany
        self.done = done
    }

    private static let title = "On My iPhone"

    private struct File: Identifiable {
        var url: URL
        var isFolder: Bool
        var isOffered: Bool
        var about: String
        var id: URL { url }
    }

    /// Those of a type that was not asked for are there too, and cannot be chosen.
    private var files: [File] {
        let manager = FileManager.default
        let places = folders.last.map { [$0] } ?? [FileManager.SearchPathDirectory.documentDirectory, .downloadsDirectory].flatMap { manager.urls(for: $0, in: .userDomainMask) }
        return places.flatMap { (try? manager.contentsOfDirectory(at: $0, includingPropertiesForKeys: nil)) ?? [] }
            .filter { !$0.lastPathComponent.hasPrefix(".") && (search.isEmpty || $0.lastPathComponent.localizedCaseInsensitiveContains(search)) }
            .sorted { $0.lastPathComponent.localizedStandardCompare($1.lastPathComponent) == .orderedAscending }
            .map { url in
                let isFolder = (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true
                let type = UTType(filenameExtension: url.pathExtension) ?? .data
                let size = ((try? manager.attributesOfItem(atPath: url.path))?[.size] as? NSNumber)?.int64Value ?? 0
                let count = isFolder ? ((try? manager.contentsOfDirectory(atPath: url.path)) ?? []).count : 0
                return File(
                    url: url, isFolder: isFolder, isOffered: isFolder || types.isEmpty || types.contains { type.conforms(to: $0) },
                    about: isFolder ? "\(count) item\(count == 1 ? "" : "s")" : ByteCountFormatter.string(fromByteCount: size, countStyle: .file)
                )
            }
    }

    public var body: some View {
        let files = files, title = folders.last?.lastPathComponent ?? Self.title
        VStack(spacing: 0) {
            ZStack {
                Text(verbatim: title).font(.headline)
                HStack {
                    if !folders.isEmpty {
                        Button { folders.removeLast(); chosen = [] } label: {
                            HStack(spacing: 5) { Image(systemName: "chevron.backward").fontWeight(.semibold); Text(verbatim: folders.dropLast().last?.lastPathComponent ?? Self.title) }
                        }
                    }
                    Spacer()
                    if !chosen.isEmpty { Button("Open") { done(chosen) }.bold() } else { Button("Cancel") { done([]) } }
                }
            }
            .padding(.horizontal, 16)
            .frame(height: 56)
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                TextField("Search", text: $search)
            }
            .foregroundStyle(.secondary)
            .padding(.horizontal, 8)
            .frame(height: 36)
            .background(Color(white: 0.93), in: RoundedRectangle(cornerRadius: 10))
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
            if files.isEmpty {
                VStack(spacing: 16) {
                    Image(systemName: "iphone").font(.system(size: 48)).foregroundStyle(.secondary)
                    Text(verbatim: search.isEmpty ? "\(title) is Empty" : "No Results").font(.system(size: 22, weight: .bold))
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top), count: 3), spacing: 20) {
                        ForEach(files) { file in
                            Button { choose(file) } label: { cell(file) }
                                .buttonStyle(.plain)
                                .disabled(!file.isOffered)
                                .accessibilityAddTraits(chosen.contains(file.url) ? .isSelected : [])
                        }
                    }
                    .padding(16)
                }
            }
        }
        .background(Color.white.ignoresSafeArea())
    }

    private func cell(_ file: File) -> some View {
        VStack(spacing: 2) {
            Group {
                if file.isFolder {
                    Image(systemName: "folder.fill").font(.system(size: 64)).foregroundStyle(Color(red: 0.42, green: 0.77, blue: 0.96))
                } else {
                    RoundedRectangle(cornerRadius: 4).fill(.white).strokeBorder(Color(white: 0.8), lineWidth: 1)
                        .frame(width: 58, height: 76)
                        .overlay { Text(verbatim: file.url.pathExtension.uppercased()).font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary) }
                        .overlay(alignment: .bottomTrailing) {
                            if chosen.contains(file.url) {
                                Image(systemName: "checkmark").font(.system(size: 11, weight: .bold)).foregroundStyle(.white)
                                    .frame(width: 22, height: 22)
                                    .background(Circle().fill(.blue))
                                    .offset(x: 6, y: 6)
                            }
                        }
                }
            }
            .frame(height: 84)
            Text(verbatim: file.url.lastPathComponent).font(.system(size: 13)).lineLimit(2).multilineTextAlignment(.center)
            Text(verbatim: file.about).font(.system(size: 11)).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity)
        .opacity(file.isOffered ? 1 : 0.35)
        .contentShape(Rectangle())
    }

    private func choose(_ file: File) {
        if file.isFolder {
            folders.append(file.url)
            chosen = []
        } else if !isMany {
            done([file.url])
        } else if let index = chosen.firstIndex(of: file.url) {
            chosen.remove(at: index)
        } else {
            chosen.append(file.url)
        }
    }
}

extension UIDocumentPickerViewController: MotuViewHosting {
    public var motuHostedView: AnyView {
        AnyView(PickerView(
            controller: self, files: _stubValues.stored("UIDocumentPickerViewController.files") as? [URL],
            types: (_stubValues.stored("UIDocumentPickerViewController.types") as? [String] ?? []).compactMap { UTType($0) }
        ))
    }

    private struct PickerView: View {
        let controller: UIDocumentPickerViewController
        /// What the app gives, to be put somewhere; none: it asks for some.
        let files: [URL]?
        let types: [UTType]
        @Environment(\.dismiss) private var dismiss

        var body: some View {
            if let files {
                _HeadlessActivitySheet(items: files) { activity in end(activity == .saved ? files : []) }
            } else {
                MotuFileBrowser(types: types, isMany: controller.allowsMultipleSelection, done: end)
            }
        }

        /// The picker goes by itself.
        private func end(_ urls: [URL]) {
            Witnesses.record("files", urls.isEmpty ? "asked for a file: cancelled" : "picked \(urls.map(\.lastPathComponent).joined(separator: ", "))")
            dismiss()
            if urls.isEmpty { return controller.delegate?.documentPickerWasCancelled(controller) ?? () }
            controller.delegate?.documentPicker(controller, didPickDocumentsAt: urls)
        }
    }
}
