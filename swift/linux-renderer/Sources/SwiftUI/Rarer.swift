// What fewer apps name, from its documentation: drags of Transferable values, lists that edit what they show, windows
// by name, sections of tabs, what a control in Control Centre is made of.
//
//   WindowGroup(for:)     an iPhone has one window: it is opened with no value, or its default
//   TabSection            a compact tab bar shows its tabs beside the others, and no header
//   searchPresentation-, dialogSuppression-, navigationDocument, focusSection, inspectorColumnWidth: said to a Mac, an iPad
//                         or a keyboard, which are not here
public import CoreTransferable
public import Foundation
@_spi(Headless) public import OpenSwiftUI
import UniformTypeIdentifiers

// MARK: - Drags of values

/// What is dragged as a value: read where it is let go in the same app, as it was given.
private final class CarriedValue: NSObject { let value: Any; init(_ value: Any) { self.value = value } }

private let carriedType = "motu.carried."
private func carried<T>(_ type: T.Type) -> [String] { [carriedType + String(reflecting: type)] }

extension View {
    nonisolated public func draggable<T: Transferable>(_ payload: @autoclosure @escaping () -> T) -> some View {
        dragSource { [DragItem(provider: CarriedValue(payload()), types: carried(T.self))] }
    }
    /// (Nothing is drawn under the finger.)
    nonisolated public func draggable<V: View, T: Transferable>(_ payload: @autoclosure @escaping () -> T, @ViewBuilder preview: () -> V) -> some View {
        dragSource { [DragItem(provider: CarriedValue(payload()), types: carried(T.self))] }
    }
    nonisolated public func dropDestination<T: Transferable>(for payloadType: T.Type = T.self, action: @escaping (_ items: [T], _ location: CGPoint) -> Bool, isTargeted: @escaping (Bool) -> Void = { _ in }) -> some View {
        dropDestination(types: carried(T.self), isTargeted: isTargeted) { items, point in action(items.compactMap { ($0.provider as? CarriedValue)?.value as? T }, point) }
    }
}
extension DynamicViewContent {
    nonisolated public func dropDestination<T: Transferable>(for payloadType: T.Type = T.self, action: @escaping ([T], Int) -> Void) -> some DynamicViewContent {
        insertDestination(types: carried(T.self)) { offset, items in action(items.compactMap { ($0.provider as? CarriedValue)?.value as? T }, offset) }
    }
}

// MARK: - Lists that edit

public struct EditActions<Data>: OptionSet, Sendable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static var all: EditActions<Data> { EditActions(rawValue: 3) }
}
extension EditActions where Data: RangeReplaceableCollection { public static var delete: EditActions<Data> { EditActions(rawValue: 1) } }
extension EditActions where Data: MutableCollection { public static var move: EditActions<Data> { EditActions(rawValue: 2) } }

/// The rows of a collection, taken out of it and moved in it as the list says.
public struct _EditableRows<Data: MutableCollection & RandomAccessCollection & RangeReplaceableCollection, ID: Hashable, Row: View>: View where Data.Index: Hashable {
    let data: Binding<Data>, id: KeyPath<Data.Element, ID>, actions: EditActions<Data>, row: (Binding<Data.Element>) -> Row
    private struct Place: Identifiable { let id: ID, index: Data.Index }
    public var body: some View {
        ForEach(data.wrappedValue.indices.map { Place(id: data.wrappedValue[$0][keyPath: id], index: $0) }) { place in
            // (A row that is going away is drawn once more after its element has gone.)
            if data.wrappedValue.indices.contains(place.index) { row(Binding(get: { data.wrappedValue[place.index] }, set: { data.wrappedValue[place.index] = $0 })) }
        }
        .onMove(perform: actions.rawValue & 2 == 0 ? nil : { from, to in data.wrappedValue.move(fromOffsets: from, toOffset: to) })
        .onDelete(perform: actions.rawValue & 1 == 0 ? nil : { data.wrappedValue.remove(atOffsets: $0) })
    }
}
extension List where SelectionValue == Never {
    public init<Data, RowContent: View>(_ data: Binding<Data>, editActions: EditActions<Data>, @ViewBuilder rowContent: @escaping (Binding<Data.Element>) -> RowContent)
        where Content == _EditableRows<Data, Data.Element.ID, RowContent>, Data: MutableCollection & RandomAccessCollection & RangeReplaceableCollection, Data.Element: Identifiable, Data.Index: Hashable {
        self.init { _EditableRows(data: data, id: \.id, actions: editActions, row: rowContent) }
    }
    public init<Data, ID, RowContent: View>(_ data: Binding<Data>, id: KeyPath<Data.Element, ID>, editActions: EditActions<Data>, @ViewBuilder rowContent: @escaping (Binding<Data.Element>) -> RowContent)
        where Content == _EditableRows<Data, ID, RowContent>, Data: MutableCollection & RandomAccessCollection & RangeReplaceableCollection, Data.Index: Hashable {
        self.init { _EditableRows(data: data, id: id, actions: editActions, row: rowContent) }
    }
}
extension List {
    public init<Data, RowContent: View>(_ data: Binding<Data>, editActions: EditActions<Data>, selection: Binding<SelectionValue?>?, @ViewBuilder rowContent: @escaping (Binding<Data.Element>) -> RowContent)
        where Content == _EditableRows<Data, Data.Element.ID, RowContent>, Data: MutableCollection & RandomAccessCollection & RangeReplaceableCollection, Data.Element: Identifiable, Data.Index: Hashable {
        self.init(selection: selection) { _EditableRows(data: data, id: \.id, actions: editActions, row: rowContent) }
    }
    public init<Data, RowContent: View>(_ data: Binding<Data>, editActions: EditActions<Data>, selection: Binding<Set<SelectionValue>>?, @ViewBuilder rowContent: @escaping (Binding<Data.Element>) -> RowContent)
        where Content == _EditableRows<Data, Data.Element.ID, RowContent>, Data: MutableCollection & RandomAccessCollection & RangeReplaceableCollection, Data.Element: Identifiable, Data.Index: Hashable {
        self.init(selection: selection) { _EditableRows(data: data, id: \.id, actions: editActions, row: rowContent) }
    }
}

// MARK: - Tables

/// A column as a table draws it.
public struct _TableColumn<RowValue> {
    var title: AnyView, cell: (RowValue) -> AnyView, width: CGFloat?
}
@MainActor @preconcurrency public protocol TableColumnContent<TableRowValue, TableColumnSortComparator> {
    associatedtype TableRowValue: Identifiable
    associatedtype TableColumnSortComparator
    nonisolated var _columns: [_TableColumn<TableRowValue>] { get }
}
public struct TableColumn<RowValue: Identifiable, Sort, Content: View, Label: View>: TableColumnContent {
    public typealias TableRowValue = RowValue
    public typealias TableColumnSortComparator = Sort
    let title: Label, cell: (RowValue) -> Content
    var set: CGFloat?
    nonisolated public var _columns: [_TableColumn<RowValue>] { [_TableColumn(title: AnyView(title), cell: { AnyView(cell($0)) }, width: set)] }
    nonisolated public func width(_ width: CGFloat? = nil) -> TableColumn { var c = self; c.set = width; return c }
    nonisolated public func width(min: CGFloat? = nil, ideal: CGFloat? = nil, max: CGFloat? = nil) -> TableColumn { var c = self; c.set = ideal ?? min; return c }
}
extension TableColumn where Sort == Never, Label == Text {
    nonisolated public init(_ titleKey: LocalizedStringKey, @ViewBuilder content: @escaping (RowValue) -> Content) { title = Text(titleKey); cell = content }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, @ViewBuilder content: @escaping (RowValue) -> Content) { self.title = Text(title); cell = content }
    nonisolated public init(_ text: Text, @ViewBuilder content: @escaping (RowValue) -> Content) { title = text; cell = content }
    nonisolated public init(_ titleKey: LocalizedStringKey, value: KeyPath<RowValue, String>) where Content == Text { title = Text(titleKey); cell = { Text($0[keyPath: value]) } }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, value: KeyPath<RowValue, String>) where Content == Text { self.title = Text(title); cell = { Text($0[keyPath: value]) } }
}
extension TableColumn where Sort == KeyPathComparator<RowValue>, Label == Text {
    nonisolated public init<V: Comparable>(_ titleKey: LocalizedStringKey, value: KeyPath<RowValue, V>, @ViewBuilder content: @escaping (RowValue) -> Content) { title = Text(titleKey); cell = content }
    @_disfavoredOverload nonisolated public init<V: Comparable, S: StringProtocol>(_ title: S, value: KeyPath<RowValue, V>, @ViewBuilder content: @escaping (RowValue) -> Content) { self.title = Text(title); cell = content }
    nonisolated public init(_ titleKey: LocalizedStringKey, value: KeyPath<RowValue, String>) where Content == Text { title = Text(titleKey); cell = { Text($0[keyPath: value]) } }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, value: KeyPath<RowValue, String>) where Content == Text { self.title = Text(title); cell = { Text($0[keyPath: value]) } }
}
extension TableColumn where Label == Text {
    nonisolated public init(_ titleKey: LocalizedStringKey, sortUsing comparator: Sort, @ViewBuilder content: @escaping (RowValue) -> Content) where Sort: SortComparator, Sort.Compared == RowValue { title = Text(titleKey); cell = content }
}
public struct _TableColumns<RowValue: Identifiable, Sort>: TableColumnContent {
    public typealias TableRowValue = RowValue
    public typealias TableColumnSortComparator = Sort
    public let _columns: [_TableColumn<RowValue>]
}
@resultBuilder public struct TableColumnBuilder<RowValue: Identifiable, Sort> {
    public static func buildExpression<Content: View, Label: View>(_ column: TableColumn<RowValue, Sort, Content, Label>) -> TableColumn<RowValue, Sort, Content, Label> { column }
    @_disfavoredOverload public static func buildExpression<Content: View, Label: View>(_ column: TableColumn<RowValue, Never, Content, Label>) -> TableColumn<RowValue, Never, Content, Label> { column }
    @_disfavoredOverload public static func buildExpression<C: TableColumnContent>(_ column: C) -> C where C.TableRowValue == RowValue { column }
    public static func buildPartialBlock<C: TableColumnContent>(first: C) -> _TableColumns<RowValue, Sort> where C.TableRowValue == RowValue { _TableColumns(_columns: first._columns) }
    public static func buildPartialBlock<C: TableColumnContent>(accumulated: _TableColumns<RowValue, Sort>, next: C) -> _TableColumns<RowValue, Sort> where C.TableRowValue == RowValue { _TableColumns(_columns: accumulated._columns + next._columns) }
    public static func buildIf<C: TableColumnContent>(_ content: C?) -> _TableColumns<RowValue, Sort> where C.TableRowValue == RowValue { _TableColumns(_columns: content?._columns ?? []) }
}

/// Rows of columns under their titles. In a compact width, as iOS says, the first column alone, and no titles.
public struct Table<Value: Identifiable>: View {
    let rows: [Value], columns: [_TableColumn<Value>], selection: Binding<Set<Value.ID>>?
    @Environment(\.horizontalSizeClass) private var width
    public var body: some View {
        if width == .compact {
            List(selection: selection) { ForEach(rows) { row in columns.first?.cell(row) } }.listStyle(.plain)
        } else {
            List(selection: selection) { Section { ForEach(rows) { row in line { $0.cell(row) } } } header: { line { $0.title } } }.listStyle(.plain)
        }
    }
    private func line(_ cell: @escaping (_TableColumn<Value>) -> AnyView) -> some View {
        HStack { ForEach(Array(columns.enumerated()), id: \.offset) { _, c in if let width = c.width { cell(c).frame(width: width, alignment: .leading) } else { cell(c).frame(maxWidth: .infinity, alignment: .leading) } } }
    }
    private static func one(_ selection: Binding<Value.ID?>) -> Binding<Set<Value.ID>> { Binding(get: { selection.wrappedValue.map { [$0] } ?? [] }, set: { selection.wrappedValue = $0.first }) }

    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent>(_ data: Data, @TableColumnBuilder<Value, Never> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value { self.init(Array(data), columns()._columns, nil) }
    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent>(_ data: Data, selection: Binding<Set<Value.ID>>, @TableColumnBuilder<Value, Never> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value { self.init(Array(data), columns()._columns, selection) }
    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent>(_ data: Data, selection: Binding<Value.ID?>, @TableColumnBuilder<Value, Never> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value { self.init(Array(data), columns()._columns, Self.one(selection)) }
    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent, Sort: SortComparator>(_ data: Data, sortOrder: Binding<[Sort]>, @TableColumnBuilder<Value, Sort> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value, Sort.Compared == Value { self.init(Array(data), columns()._columns, nil) }
    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent, Sort: SortComparator>(_ data: Data, selection: Binding<Set<Value.ID>>, sortOrder: Binding<[Sort]>, @TableColumnBuilder<Value, Sort> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value, Sort.Compared == Value { self.init(Array(data), columns()._columns, selection) }
    nonisolated public init<Data: RandomAccessCollection, C: TableColumnContent, Sort: SortComparator>(_ data: Data, selection: Binding<Value.ID?>, sortOrder: Binding<[Sort]>, @TableColumnBuilder<Value, Sort> columns: () -> C) where Data.Element == Value, C.TableRowValue == Value, Sort.Compared == Value { self.init(Array(data), columns()._columns, Self.one(selection)) }
    nonisolated private init(_ rows: [Value], _ columns: [_TableColumn<Value>], _ selection: Binding<Set<Value.ID>>?) { self.rows = rows; self.columns = columns; self.selection = selection }
}

// MARK: - Windows

public struct PresentedWindowContent<Data: Codable & Hashable, Content: View>: View {
    @State var value: Data?
    let content: (Binding<Data?>) -> Content
    public var body: some View { content($value) }
}
extension WindowGroup {
    nonisolated public init(id: String, @ViewBuilder content: () -> Content) { self.init(content: content) }
    nonisolated public init(_ titleKey: LocalizedStringKey, id: String, @ViewBuilder content: () -> Content) { self.init(content: content) }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, id: String, @ViewBuilder content: () -> Content) { self.init(content: content) }
    nonisolated public init(_ titleKey: LocalizedStringKey, @ViewBuilder content: () -> Content) { self.init(content: content) }
    @_disfavoredOverload nonisolated public init<S: StringProtocol>(_ title: S, @ViewBuilder content: () -> Content) { self.init(content: content) }
    nonisolated public init<D: Codable & Hashable, C: View>(id: String, for type: D.Type, @ViewBuilder content: @escaping (Binding<D?>) -> C) where Content == PresentedWindowContent<D, C> { self.init { PresentedWindowContent(value: nil, content: content) } }
    nonisolated public init<D: Codable & Hashable, C: View>(for type: D.Type, @ViewBuilder content: @escaping (Binding<D?>) -> C) where Content == PresentedWindowContent<D, C> { self.init { PresentedWindowContent(value: nil, content: content) } }
    nonisolated public init<D: Codable & Hashable, C: View>(_ titleKey: LocalizedStringKey, id: String, for type: D.Type, @ViewBuilder content: @escaping (Binding<D?>) -> C) where Content == PresentedWindowContent<D, C> { self.init { PresentedWindowContent(value: nil, content: content) } }
    nonisolated public init<D: Codable & Hashable, C: View>(_ titleKey: LocalizedStringKey, for type: D.Type, @ViewBuilder content: @escaping (Binding<D?>) -> C) where Content == PresentedWindowContent<D, C> { self.init { PresentedWindowContent(value: nil, content: content) } }
    nonisolated public init<D: Codable & Hashable, C: View>(id: String, for type: D.Type = D.self, @ViewBuilder content: @escaping (Binding<D>) -> C, defaultValue: @escaping () -> D) where Content == PresentedWindowContent<D, C> {
        self.init { PresentedWindowContent(value: defaultValue(), content: { value in content(Binding(get: { value.wrappedValue ?? defaultValue() }, set: { value.wrappedValue = $0 })) }) }
    }
    nonisolated public init<D: Codable & Hashable, C: View>(for type: D.Type = D.self, @ViewBuilder content: @escaping (Binding<D>) -> C, defaultValue: @escaping () -> D) where Content == PresentedWindowContent<D, C> { self.init(id: "", for: type, content: content, defaultValue: defaultValue) }
}
public struct WindowResizability: Sendable { public static let automatic = Self(), contentSize = Self(), contentMinSize = Self() }
extension Scene { nonisolated public func windowResizability(_ resizability: WindowResizability) -> some Scene { self } }

// MARK: - Tabs in sections

public struct TabSection<Header, Content, Footer, SelectionValue> { let content: Content }
extension TabSection: TabContent where Header: View, Content: TabContent, Footer: View, SelectionValue == Content.TabValue {
    public typealias TabValue = Content.TabValue
    public var _identifiedView: Content._IdentifiedView { content._identifiedView }
    public var body: TabSection<Header, Content, Footer, SelectionValue> { return self }
}
extension TabSection where Content: TabContent, SelectionValue: Hashable {
    public init(@TabContentBuilder<SelectionValue> content: () -> Content, @ViewBuilder header: () -> Header) where Header: View, Footer == EmptyView { self.content = content() }
    public init(@TabContentBuilder<SelectionValue> content: () -> Content) where Header == EmptyView, Footer == EmptyView { self.content = content() }
    @_disfavoredOverload public init<S: StringProtocol>(_ title: S, @TabContentBuilder<SelectionValue> content: () -> Content) where Header == Text, Footer == EmptyView { self.content = content() }
    public init(_ titleKey: LocalizedStringKey, @TabContentBuilder<SelectionValue> content: () -> Content) where Header == Text, Footer == EmptyView { self.content = content() }
}

// MARK: - Said to what is not here

private struct ContinuousKey: TransactionKey { static let defaultValue = false }
extension Transaction {
    /// Whether the change is one of many, as a slider's while it is dragged.
    public var isContinuous: Bool { get { self[ContinuousKey.self] } set { self[ContinuousKey.self] = newValue } }
}
extension View {
    nonisolated public func scrollIndicatorsFlash(trigger value: some Equatable) -> some View { self }
    nonisolated public func scrollIndicatorsFlash(onAppear: Bool) -> some View { self }
    nonisolated public func inspectorColumnWidth(min: CGFloat? = nil, ideal: CGFloat, max: CGFloat? = nil) -> some View { self }
    nonisolated public func inspectorColumnWidth(_ width: CGFloat) -> some View { self }
    nonisolated public func navigationDocument(_ url: URL) -> some View { self }
    nonisolated public func navigationDocument<D: Transferable>(_ document: D) -> some View { self }
    nonisolated public func searchPresentationToolbarBehavior(_ behavior: SearchPresentationToolbarBehavior) -> some View { self }
    nonisolated public func dialogSuppressionToggle(_ titleKey: LocalizedStringKey, isSuppressed: Binding<Bool>) -> some View { self }
    nonisolated public func dialogSuppressionToggle(isSuppressed: Binding<Bool>) -> some View { self }
    nonisolated public func handlesExternalEvents(preferring: Set<String>, allowing: Set<String>) -> some View { self }
    nonisolated public func speechSpellsOutCharacters(_ value: Bool = true) -> some View { self }
    nonisolated public func textEditorStyle(_ style: some TextEditorStyle) -> some View { self }
    /// It is given the focus as the view appears.
    nonisolated public func defaultFocus<V: Hashable>(_ binding: FocusState<V>.Binding, _ value: V, priority: DefaultFocusEvaluationPriority = .automatic) -> some View { onAppear { binding.wrappedValue = value } }
    /// Names what changed, for the console: nothing is said here.
    public static func _printChanges() {}
    public static func _logChanges() {}
}
public struct SearchPresentationToolbarBehavior: Sendable { public static let automatic = Self(), avoidHidingContent = Self() }
@MainActor @preconcurrency public protocol TextEditorStyle { associatedtype Body: View; @ViewBuilder func makeBody(configuration: TextEditorStyleConfiguration) -> Body; typealias Configuration = TextEditorStyleConfiguration }
public struct TextEditorStyleConfiguration {}
public struct AutomaticTextEditorStyle: TextEditorStyle { nonisolated public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
public struct PlainTextEditorStyle: TextEditorStyle { nonisolated public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
extension TextEditorStyle where Self == AutomaticTextEditorStyle { public static var automatic: Self { Self() } }
extension TextEditorStyle where Self == PlainTextEditorStyle { public static var plain: Self { Self() } }
extension Text {
    public func accessibilityHeading(_ level: AccessibilityHeadingLevel) -> Text { self }
    public func speechSpellsOutCharacters(_ value: Bool = true) -> Text { self }
}

// MARK: - Controls of Control Centre, which no app draws

@MainActor @preconcurrency public protocol ControlWidget { associatedtype Body: ControlWidgetConfiguration; init(); @ControlWidgetConfigurationBuilder var body: Body { get } }
@MainActor @preconcurrency public protocol ControlWidgetConfiguration { associatedtype Body: ControlWidgetConfiguration; @ControlWidgetConfigurationBuilder var body: Body { get } }
@MainActor @preconcurrency public protocol ControlWidgetTemplate { associatedtype Body: ControlWidgetTemplate; @ControlWidgetTemplateBuilder var body: Body { get } }
extension Never: ControlWidgetConfiguration, ControlWidgetTemplate {}
public struct EmptyControlWidgetConfiguration: ControlWidgetConfiguration { nonisolated public init() {}; public var body: Never { fatalError() } }
public struct EmptyControlWidgetTemplate: ControlWidgetTemplate { nonisolated public init() {}; public var body: Never { fatalError() } }
@resultBuilder public struct ControlWidgetConfigurationBuilder { public static func buildBlock<Content: ControlWidgetConfiguration>(_ content: Content) -> Content { content } }
@resultBuilder public struct ControlWidgetTemplateBuilder { public static func buildBlock<Content: ControlWidgetTemplate>(_ content: Content) -> Content { content } }
extension WidgetBundleBuilder { @_disfavoredOverload public static func buildExpression<Content: ControlWidget>(_ content: Content) -> some Widget { EmptyWidget() } }

// MARK: - A platform view's change, with its update's animation

extension UIViewRepresentableContext { @MainActor public func animate(changes: () -> Void, completion: (() -> Void)? = nil) { changes(); completion?() } }
extension UIViewControllerRepresentableContext { @MainActor public func animate(changes: () -> Void, completion: (() -> Void)? = nil) { changes(); completion?() } }
extension UIHostingController {
    /// Not Apple's to be called, and called all the same: the safe area is the root view's to ignore.
    public var _disableSafeArea: Bool { get { false } set {} }
}

// MARK: - Search by tokens, with a prompt that is no Text

extension View {
    nonisolated public func searchable<C, T>(text: Binding<String>, tokens: Binding<C>, placement: SearchFieldPlacement = .automatic, prompt: LocalizedStringKey, @ViewBuilder token: @escaping (C.Element) -> T) -> some View where C: RandomAccessCollection, C: RangeReplaceableCollection, T: View, C.Element: Identifiable { searchable(text: text, tokens: tokens, placement: placement, prompt: Text(prompt), token: token) }
    @_disfavoredOverload nonisolated public func searchable<C, T, S: StringProtocol>(text: Binding<String>, tokens: Binding<C>, placement: SearchFieldPlacement = .automatic, prompt: S, @ViewBuilder token: @escaping (C.Element) -> T) -> some View where C: RandomAccessCollection, C: RangeReplaceableCollection, T: View, C.Element: Identifiable { searchable(text: text, tokens: tokens, placement: placement, prompt: Text(prompt), token: token) }
    nonisolated public func searchable<C, T>(text: Binding<String>, tokens: Binding<C>, isPresented: Binding<Bool>, placement: SearchFieldPlacement = .automatic, prompt: LocalizedStringKey, @ViewBuilder token: @escaping (C.Element) -> T) -> some View where C: RandomAccessCollection, C: RangeReplaceableCollection, T: View, C.Element: Identifiable { searchable(text: text, tokens: tokens, isPresented: isPresented, placement: placement, prompt: Text(prompt), token: token) }
    @_disfavoredOverload nonisolated public func searchable<C, T, S: StringProtocol>(text: Binding<String>, tokens: Binding<C>, isPresented: Binding<Bool>, placement: SearchFieldPlacement = .automatic, prompt: S, @ViewBuilder token: @escaping (C.Element) -> T) -> some View where C: RandomAccessCollection, C: RangeReplaceableCollection, T: View, C.Element: Identifiable { searchable(text: text, tokens: tokens, isPresented: isPresented, placement: placement, prompt: Text(prompt), token: token) }
}

// What a table is made to look like: one style here, which `listStyle(.plain)` above is.
public protocol TableStyle {}
public struct AutomaticTableStyle: TableStyle { nonisolated public init() {} }
public struct InsetTableStyle: TableStyle { nonisolated public init() {} }
extension TableStyle where Self == AutomaticTableStyle { nonisolated public static var automatic: AutomaticTableStyle { AutomaticTableStyle() } }
extension TableStyle where Self == InsetTableStyle { nonisolated public static var inset: InsetTableStyle { InsetTableStyle() } }
extension View { nonisolated public func tableStyle<S: TableStyle>(_ style: S) -> some View { self } }
/// How a column that is an app's own type makes itself: by names of SwiftUI's own, which a package's wrapper writes out.
public struct _TableColumnInputs {}
public struct _TableColumnOutputs {}
extension TableColumnContent {
    nonisolated public var _columns: [_TableColumn<TableRowValue>] { [] }
    nonisolated public static func _makeContent(content: _GraphValue<Self>, inputs: _TableColumnInputs) -> _TableColumnOutputs { _TableColumnOutputs() }
}
extension PreviewTrait where T == Preview.ViewTraits { nonisolated public init() { self = .defaultLayout } }
