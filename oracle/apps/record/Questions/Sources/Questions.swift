// Questions for iOS that take a finger or the keyboard, which a rendered case cannot ask: a menu of pages, each
// one question. The line at the top says what the system announced: the keyboard's last frame and seconds
// (UIResponder.keyboardWillChangeFrame), and the page's bottom safe area with and without it.
import Combine
import SwiftUI
import UIKit

@main
struct Questions: App {
    var body: some Scene { WindowGroup { Menu() } }
}

enum Page: String, CaseIterable {
    case links, hosted, form, bottom, tabs, sheet, kinds, search, editor, scroll, alert, focus, centre
}

struct Menu: View {
    @State private var page: Page?
    @State private var keyboard = "none"

    var body: some View {
        content
            .background(GeometryReader { proxy in Color.clear.preference(key: Bottom.self, value: proxy.safeAreaInsets.bottom) })
            .overlayPreferenceValue(Bottom.self, alignment: .top) { bottom in
                Text("keyboard \(keyboard) safe \(Int(bottom.rounded()))").font(.system(size: 8)).allowsHitTesting(false)
            }
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillChangeFrameNotification)) { note in
                let f = (note.userInfo?[UIResponder.keyboardFrameEndUserInfoKey] as? CGRect) ?? .zero
                let s = (note.userInfo?[UIResponder.keyboardAnimationDurationUserInfoKey] as? Double) ?? -1
                keyboard = "\(Int(f.minX)),\(Int(f.minY.rounded())),\(Int(f.width)),\(Int(f.height.rounded())) \(s)"
            }
    }

    @ViewBuilder private var content: some View {
        switch page {
        case nil: VStack { ForEach(Page.allCases, id: \.self) { p in Button("page \(p.rawValue)") { page = p } } }
        case .links: NavigationView { Links().navigationBarTitle("Links", displayMode: .inline) }.navigationViewStyle(.stack)
        case .hosted: NavigationView { Hosted { Links() }.navigationBarTitle("Hosted", displayMode: .inline) }.navigationViewStyle(.stack)
        case .form: FormPage()
        case .bottom: Field(name: "at the bottom")
        case .tabs: TabView {
                Field(name: "in a tab").tabItem { Label("First", systemImage: "star") }
                Text("other").tabItem { Label("Second", systemImage: "heart") }
            }
        case .sheet: SheetPage()
        case .kinds: Kinds()
        case .search: SearchPage()
        case .editor: EditorPage()
        case .scroll: ScrollPage()
        case .alert: AlertPage()
        case .focus: FocusPage()
        case .centre: CentrePage()
        }
    }
}

struct Bottom: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// A link in a row in the three ways apps write one.
struct Links: View {
    var body: some View {
        List {
            ZStack { Text("row hidden"); NavigationLink(destination: Text("opened hidden")) { EmptyView() }.hidden() }
            ZStack { Text("row clear"); NavigationLink(destination: Text("opened clear")) { EmptyView() }.opacity(0) }
            NavigationLink("row plain", destination: Text("opened plain"))
        }
    }
}

/// Content in a hosting controller of its own, in a controller of the app's.
struct Hosted<Content: View>: UIViewControllerRepresentable {
    @ViewBuilder var content: () -> Content
    func makeUIViewController(context: Context) -> UIViewController {
        let outer = UIViewController(), host = UIHostingController(rootView: content())
        outer.addChild(host)
        outer.view.addSubview(host.view)
        host.view.frame = outer.view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        host.didMove(toParent: outer)
        return outer
    }
    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}

struct Field: View {
    let name: String
    @State private var text = ""
    var body: some View {
        VStack {
            Text("top")
            Spacer()
            TextField(name, text: $text).textFieldStyle(.roundedBorder)
            Text("below the field")
        }
        .padding()
    }
}

struct FormPage: View {
    @State private var name = ""
    @State private var last = ""
    var body: some View {
        NavigationStack {
            Form {
                TextField("first field", text: $name)
                ForEach(1 ..< 12) { Text("row \($0)") }
                TextField("last field", text: $last)
                Text("after")
            }
            .navigationTitle("Form")
        }
    }
}

struct SheetPage: View {
    @State private var full = false
    @State private var half = false
    var body: some View {
        VStack(spacing: 20) {
            Button("open full") { full = true }
            Button("open half") { half = true }
        }
        .sheet(isPresented: $full) { Field(name: "in a sheet") }
        .sheet(isPresented: $half) { Field(name: "in a half sheet").presentationDetents([.medium]) }
    }
}

struct Kinds: View {
    @State private var texts = Array(repeating: "", count: 6)
    var body: some View {
        VStack(spacing: 12) {
            TextField("number", text: $texts[0]).keyboardType(.numberPad)
            TextField("decimal", text: $texts[1]).keyboardType(.decimalPad)
            TextField("email", text: $texts[2]).keyboardType(.emailAddress)
            TextField("no correction", text: $texts[3]).autocorrectionDisabled()
            TextField("search key", text: $texts[4]).submitLabel(.search)
            SecureField("secret", text: $texts[5])
            Spacer()
        }
        .textFieldStyle(.roundedBorder).padding()
        .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") {} } }
    }
}

struct SearchPage: View {
    @State private var query = ""
    var body: some View {
        NavigationStack {
            List(["apple", "banana", "cherry"].filter { query.isEmpty || $0.contains(query) }, id: \.self) { Text($0) }
                .navigationTitle("Fruit").searchable(text: $query, prompt: "find fruit")
        }
    }
}

struct EditorPage: View {
    @State private var text = "some words"
    var body: some View {
        VStack { Text("above"); TextEditor(text: $text).border(.gray); Text("under the editor") }.padding()
    }
}

struct ScrollPage: View {
    @State private var text = ""
    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                ForEach(1 ..< 14) { Text("line \($0)").frame(height: 30) }
                TextField("deep field", text: $text).textFieldStyle(.roundedBorder)
                ForEach(14 ..< 20) { Text("line \($0)").frame(height: 30) }
            }
            .padding()
        }
    }
}

struct AlertPage: View {
    @State private var shown = false
    @State private var text = ""
    var body: some View {
        Button("ask") { shown = true }
            .alert("Title", isPresented: $shown) {
                TextField("answer", text: $text)
                Button("Cancel", role: .cancel) {}
                Button("OK") {}
            } message: { Text("A message.") }
    }
}

struct FocusPage: View {
    @State private var one = ""
    @State private var two = ""
    @FocusState private var focus: Int?
    var body: some View {
        VStack(spacing: 16) {
            TextField("one", text: $one).focused($focus, equals: 1).onSubmit { focus = 2 }
            TextField("two", text: $two).focused($focus, equals: 2)
            Text("focus \(focus.map(String.init) ?? "none")")
            Button("focus the second") { focus = 2 }
            Button("let go") { focus = nil }
        }
        .textFieldStyle(.roundedBorder).padding()
        .onAppear { focus = 1 }
    }
}

struct CentrePage: View {
    @State private var text = ""
    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "star").font(.largeTitle)
            Text("Sign in").font(.title)
            TextField("user", text: $text).textFieldStyle(.roundedBorder)
            Button("Continue") {}
        }
        .padding().frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.yellow.opacity(0.2))
    }
}
