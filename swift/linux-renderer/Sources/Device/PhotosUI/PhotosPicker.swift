// The button that opens the photo library, and the modifier that does (SystemSheets.swift: the library).
import AppleStubs
import Photos
import SwiftUI

/// One item or several, as the app holds them.
private struct PickedItems {
    var limit: Int?
    var isIdentified: Bool
    var get: () -> [PhotosPickerItem]
    var set: ([PhotosPickerItem]) -> Void

    init(_ item: Binding<PhotosPickerItem?>, isIdentified: Bool) {
        (limit, self.isIdentified) = (1, isIdentified)
        get = { item.wrappedValue.map { [$0] } ?? [] }
        set = { item.wrappedValue = $0.first }
    }
    init(_ items: Binding<[PhotosPickerItem]>, _ limit: Int?, isIdentified: Bool) {
        (self.limit, self.isIdentified) = (limit, isIdentified)
        get = { items.wrappedValue }
        set = { items.wrappedValue = $0 }
    }
}

private struct PresentsPhotos: ViewModifier {
    @Binding var isPresented: Bool
    var items: PickedItems

    func body(content: Content) -> some View {
        content.sheet(isPresented: $isPresented) {
            MotuPhotoGrid(limit: items.limit, chosen: items.get().compactMap(\.file)) { files in
                isPresented = false
                Witnesses.record("photos", files.isEmpty ? "asked for photos: cancelled" : "picked \(files.map(\.lastPathComponent).joined(separator: ", "))")
                if !files.isEmpty { items.set(files.map { PhotosPickerItem(file: $0, isIdentified: items.isIdentified) }) }
            }
        }
    }
}

@MainActor @preconcurrency public struct PhotosPicker<Label: View>: View {
    private let label: Label
    private let items: PickedItems
    @State private var isPresented = false

    public var body: some View { Button { isPresented = true } label: { label }.modifier(PresentsPhotos(isPresented: $isPresented, items: items)) }

    nonisolated private init(_ items: PickedItems, _ label: Label) { (self.items, self.label) = (items, label) }

    nonisolated public init(selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, @ViewBuilder label: () -> Label) { self.init(PickedItems(selection, isIdentified: false), label()) }
    nonisolated public init(selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, photoLibrary: PHPhotoLibrary, @ViewBuilder label: () -> Label) { self.init(PickedItems(selection, isIdentified: true), label()) }
    nonisolated public init(selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .`default`, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, @ViewBuilder label: () -> Label) { self.init(PickedItems(selection, maxSelectionCount, isIdentified: false), label()) }
    nonisolated public init(selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .`default`, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, photoLibrary: PHPhotoLibrary, @ViewBuilder label: () -> Label) { self.init(PickedItems(selection, maxSelectionCount, isIdentified: true), label()) }
}
extension PhotosPicker where Label == Text {
    nonisolated public init(_ titleKey: LocalizedStringKey, selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) { self.init(PickedItems(selection, isIdentified: false), Text(titleKey)) }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) { self.init(PickedItems(selection, isIdentified: false), Text(title)) }
    nonisolated public init(_ titleKey: LocalizedStringKey, selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .`default`, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) { self.init(PickedItems(selection, maxSelectionCount, isIdentified: false), Text(titleKey)) }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .`default`, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) { self.init(PickedItems(selection, maxSelectionCount, isIdentified: false), Text(title)) }
}

extension View {
    nonisolated public func photosPicker(isPresented: Binding<Bool>, selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) -> some View { modifier(PresentsPhotos(isPresented: isPresented, items: PickedItems(selection, isIdentified: false))) }
    nonisolated public func photosPicker(isPresented: Binding<Bool>, selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .default, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic) -> some View { modifier(PresentsPhotos(isPresented: isPresented, items: PickedItems(selection, maxSelectionCount, isIdentified: false))) }
    nonisolated public func photosPicker(isPresented: Binding<Bool>, selection: Binding<PhotosPickerItem?>, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, photoLibrary: PHPhotoLibrary) -> some View { modifier(PresentsPhotos(isPresented: isPresented, items: PickedItems(selection, isIdentified: true))) }
    nonisolated public func photosPicker(isPresented: Binding<Bool>, selection: Binding<[PhotosPickerItem]>, maxSelectionCount: Int? = nil, selectionBehavior: PhotosPickerSelectionBehavior = .default, matching filter: PHPickerFilter? = nil, preferredItemEncoding: PhotosPickerItem.EncodingDisambiguationPolicy = .automatic, photoLibrary: PHPhotoLibrary) -> some View { modifier(PresentsPhotos(isPresented: isPresented, items: PickedItems(selection, maxSelectionCount, isIdentified: true))) }
}
