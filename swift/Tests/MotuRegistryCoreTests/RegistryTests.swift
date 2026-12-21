import XCTest
@testable import MotuRegistryCore

final class RegistryTests: XCTestCase {
    let explicit = """
    import SettleLedger
    import SwiftUI

    public struct SettlePlan: View {
        var members: [Member] = []
        var onSettle: (Transfer) -> Void
        public init(members: [Member] = [], expenses: [Expense] = [], onSettle: @escaping (Transfer) -> Void, onShare: @escaping () -> Void) {
            self.members = members
            self.onSettle = onSettle
        }
        public var body: some View { Text("x") }
    }
    """

    let memberwise = """
    import SwiftUI

    struct Counter: View {
        var count: Int
        var label: String = "Add"
        let unit = "items"
        var onIncrement: ((Int) -> Void)? = nil
        @State private var pressed = false
        static var shared = 1
        var doubled: Int { count * 2 }
        var body: some View { Text("x") }
    }

    struct Screen<Content: View>: View {
        var content: Content
        var body: some View { content }
    }

    struct NotAView { var x: Int }
    """

    func testAnExplicitInitializer() throws {
        let v = try views(in: explicit, module: "SettleKit")["SettlePlan"]!.get()
        XCTAssertEqual(v.parameters.map(\.name), ["members", "expenses", "onSettle", "onShare"])
        XCTAssertEqual(v.parameters[0].defaultValue, "[]")
        XCTAssertEqual(v.parameters[2].closureArity, 1)
        XCTAssertEqual(v.parameters[3].closureArity, 0)
        XCTAssertEqual(v.imports, ["import SettleLedger"])
    }

    func testTheMemberwiseInitializer() throws {
        let found = views(in: memberwise, module: "App")
        let v = try found["Counter"]!.get()
        XCTAssertEqual(v.parameters.map(\.name), ["count", "label", "onIncrement"])
        XCTAssertEqual(v.parameters[1].defaultValue, "\"Add\"")
        XCTAssertEqual(v.parameters[2].closureArity, 1)
        XCTAssertNil(found["NotAView"])
        XCTAssertTrue(try found["Screen"]!.get().generic)
        XCTAssertThrowsError(try generate(targets: ["App.Screen"], sources: ["App": [memberwise]])) { e in
            XCTAssertTrue("\(e)".contains("is generic"), "\(e)")
        }
    }

    let root = """
    import SwiftUI

    public struct BalancesScreen<Picker: View, Balances: View>: View {
        var title: String
        @ViewBuilder var picker: () -> Picker
        @ViewBuilder var balances: () -> Balances

        public init(title: String = "Balances", @ViewBuilder picker: @escaping () -> Picker, @ViewBuilder balances: @escaping () -> Balances) {
            self.title = title
            self.picker = picker
            self.balances = balances
        }
        public var body: some View { VStack { picker(); balances() } }
    }

    struct Memberwise<Content: View>: View {
        var gap: Double = 8
        @ViewBuilder var content: () -> Content
        var body: some View { content() }
    }
    """

    func testARootFillsItsPlacesAndKeepsItsDefaults() throws {
        let code = try generate(targets: [], roots: ["K.BalancesScreen", "K.Memberwise"], sources: ["K": [root]])
        XCTAssertTrue(code.contains(#""K.BalancesScreen": MotuRoot(places: ["picker", "balances"]) { place in"#), code)
        XCTAssertTrue(code.contains(#"AnyView(BalancesScreen(picker: { place("picker") }, balances: { place("balances") }))"#), code)
        XCTAssertTrue(code.contains(#"AnyView(Memberwise(content: { place("content") }))"#), code)
    }

    func testNoRootsAndNoIslandsAreEmptyDictionaries() throws {
        let islandsOnly = try generate(targets: [], roots: [], sources: ["K": [root]])
        XCTAssertTrue(islandsOnly.contains("let motuRoots: [String: MotuRoot] = [:]"), islandsOnly)
        XCTAssertTrue(islandsOnly.contains("let motuRegistry: [String: MotuIsland] = [:]"), islandsOnly)
    }

    func testAnAppIsMountedAsTheSystemStartsIt() throws {
        let src = """
        import SwiftUI
        public struct Game: App {
            @State private var game = GameState()
            public init() {}
            public var body: some Scene { WindowGroup { GameView().environment(game) } }
        }
        """
        let out = try generate(targets: ["G.Game"], sources: ["G": [src]])
        XCTAssertTrue(out.contains("\"G.Game\": MotuIsland(app: { Game() }),"), out)
        XCTAssertTrue(out.contains("@testable import struct G.Game"), out)
    }

    func testTwoAppsThatEachDeclareAContentViewDoNotCollide() throws {
        let hello = """
        import SwiftUI
        public struct Hello: App { public var body: some Scene { WindowGroup { ContentView() } } }
        struct ContentView: View { var body: some View { Text("hi") } }
        """
        let dogs = """
        import SwiftUI
        struct Dogs: App { var body: some Scene { WindowGroup { ContentView() } } }
        struct ContentView: View { var body: some View { Text("dogs") } }
        """
        let board = """
        import SwiftUI
        struct Board: View { var size: Int = 4; var body: some View { Text("x") } }
        """
        let out = try generate(targets: ["Hello.Hello", "Hello.ContentView", "Dogs.Dogs", "B.Board"],
                               sources: ["Hello": [hello], "Dogs": [dogs], "B": [board]])
        // Taking nothing: imported by the islands' declarations only, so Dogs' ContentView is not in scope.
        XCTAssertTrue(out.contains("@testable import struct Hello.ContentView"), out)
        XCTAssertTrue(out.contains("@testable import struct Hello.Hello"), out)
        XCTAssertTrue(out.contains("@testable import struct Dogs.Dogs"), out)
        XCTAssertFalse(out.contains("@testable import Dogs\n"), out)
        // Taking values: imported whole, its parameter types in scope.
        XCTAssertTrue(out.contains("@testable import B\n"), out)
    }

    func testARootNeedsDefaultsAndPlaces() {
        let src = """
        import SwiftUI
        struct Bare<C: View>: View {
            var title: String
            var content: () -> C
            var body: some View { content() }
        }
        struct Flat: View {
            var body: some View { EmptyView() }
        }
        """
        XCTAssertThrowsError(try generate(targets: [], roots: ["M.Bare", "M.Flat"], sources: ["M": [src]])) { e in
            XCTAssertTrue("\(e)".contains("'title' has no default"), "\(e)")
            XCTAssertTrue("\(e)".contains("M.Flat has no places"), "\(e)")
        }
    }

    func testTheGeneratedTable() throws {
        let code = try generate(targets: ["SettleKit.SettlePlan"], sources: ["SettleKit": [explicit]])
        XCTAssertTrue(code.contains("@testable import SettleKit"))
        XCTAssertTrue(code.contains("import SettleLedger"))
        XCTAssertTrue(code.contains(#"members: try seed.value("members", or: [] as [Member])"#), code)
        XCTAssertTrue(code.contains(#"onSettle: { a0 in emit("onSettle", [a0]) }"#), code)
        XCTAssertTrue(code.contains(#"onShare: { emit("onShare", []) }"#), code)
        XCTAssertTrue(code.contains(#"MotuIsland(inputs: ["members", "expenses"], outputs: ["onSettle", "onShare"])"#), code)
    }

    func testAnUnlabelledParameterIsCalledWithoutItsLabel() throws {
        let src = """
        import SwiftUI
        struct Tag: View {
            init(_ text: String, count: Int) {}
            var body: some View { EmptyView() }
        }
        """
        let code = try generate(targets: ["M.Tag"], sources: ["M": [src]])
        XCTAssertTrue(code.contains(#"            try seed.value("text") as String,"#), code)
        XCTAssertTrue(code.contains(#"count: try seed.value("count") as Int"#), code)
    }

    func testAMissingTargetSaysWhy() {
        XCTAssertThrowsError(try generate(targets: ["SettleKit.Nope"], sources: ["SettleKit": [explicit]])) { e in
            XCTAssertTrue("\(e)".contains("no struct conforming to View named 'Nope'"), "\(e)")
        }
        XCTAssertThrowsError(try generate(targets: ["Other.SettlePlan"], sources: ["SettleKit": [explicit]])) { e in
            XCTAssertTrue("\(e)".contains("--module Other="), "\(e)")
        }
    }

    func testAClosureReturningAValueIsRefused() {
        let src = """
        import SwiftUI
        struct Ask: View {
            var validate: (String) -> Bool
            var body: some View { EmptyView() }
        }
        """
        XCTAssertThrowsError(try generate(targets: ["M.Ask"], sources: ["M": [src]])) { e in
            XCTAssertTrue("\(e)".contains("returns Bool"), "\(e)")
        }
    }
}
