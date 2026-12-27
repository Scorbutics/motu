// What iOS does where apps of the ninth ten differed (docs/ios-app-survey.md): one page a question, "next" goes on.
import SwiftUI
import UIKit

@main
struct NinthsApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0

    var body: some View {
        VStack(spacing: 0) {
            Button("next") { page += 1 }.frame(height: 30)
            switch page {
            case 0: Words()
            case 1: Weeks()
            case 2: Squeezed()
            case 3: Pickers()
            default: Empties()
            }
        }
    }
}

/// Which words the system's dictionary says it defines.
struct Words: View {
    private let terms = ["crane", "CRANE", "Hello", "abacus", "qwert", "zzzzz", "dogs", "running", "Paris", "bonjour", "a", "", "ice cream", "asdfg"]

    var body: some View {
        VStack {
            ForEach(terms, id: \.self) { term in
                Text("\(term): \(UIReferenceLibraryViewController.dictionaryHasDefinition(forTerm: term) ? "yes" : "no")")
            }
            Spacer()
        }
    }
}

/// Whether the page a position names stays shown when more pages come before it, and what the position says.
struct Weeks: View {
    @State private var weeks = [10]
    @State private var shown: Int?
    @State private var bare = [10]

    var body: some View {
        VStack {
            Text("shows \(shown.map(String.init) ?? "nothing")")
            strip(weeks).scrollTargetBehavior(.viewAligned).scrollPosition(id: $shown)
            strip(bare)
            Button("add before") { weeks.insert(weeks[0] - 1, at: 0); bare.insert(bare[0] - 1, at: 0) }
            Button("show 10") { shown = 10 }
            Button("nothing shown") { shown = nil }
            Spacer()
        }
    }

    private func strip(_ weeks: [Int]) -> some View {
        ScrollView(.horizontal) {
            LazyHStack {
                ForEach(weeks, id: \.self) { week in
                    Text("week \(week)").containerRelativeFrame(.horizontal, count: 1, spacing: 16, alignment: .center).background(Color.yellow)
                }
            }
            .scrollTargetLayout()
        }
        .frame(height: 100)
    }
}

/// A list that ignores the safe area, in a stack under other views, with a bar over its end.
struct Squeezed: View {
    var body: some View {
        ZStack {
            Color.mint.ignoresSafeArea()
            VStack {
                Text("top")
                ZStack {
                    List { ForEach(0..<30, id: \.self) { Text("row \($0)") } }
                        .safeAreaInset(edge: .bottom, spacing: 0) { Spacer().frame(height: 100) }
                        .listStyle(.plain)
                        .mask(LinearGradient(colors: [.black, .black, .clear], startPoint: .top, endPoint: .bottom))
                        .ignoresSafeArea()
                    Text("bar").padding(24).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom).ignoresSafeArea()
                }
            }
        }
    }
}

/// Menu pickers in a row of a list, beside words.
struct Pickers: View {
    @State private var minutes = 1

    var body: some View {
        List {
            HStack {
                Text("Rest").bold()
                Picker("", selection: $minutes) { ForEach(0...5, id: \.self) { Text("\($0)") } }
                Text("minutes")
            }
            HStack { Text("Alone"); Picker("", selection: $minutes) { ForEach(0...5, id: \.self) { Text("\($0)") } }.labelsHidden() }
            Picker("Named", selection: $minutes) { ForEach(0...5, id: \.self) { Text("\($0)") } }
            Text("plain")
        }
    }
}

/// How much room a text with nothing in it takes.
struct Empties: View {
    private let nothing = ""

    var body: some View {
        VStack(spacing: 4) {
            Measured(name: "literal") { Text("") }
            Measured(name: "verbatim") { Text(verbatim: "") }
            Measured(name: "string") { Text(nothing) }
            Measured(name: "title") { Text("").font(.title) }
            Measured(name: "small") { Text(nothing).font(.system(size: 12)) }
            Measured(name: "small bold") { Text(nothing).multilineTextAlignment(.center).font(.system(size: 12)).bold() }
            Measured(name: "Courier") { Text(nothing).font(.custom("Courier", size: 40)) }
            Measured(name: "joined") { Text("") + Text("") }
            Measured(name: "space") { Text(" ") }
            Measured(name: "label") { Label("", systemImage: "star").labelStyle(.titleOnly) }
            Measured(name: "stacked") { VStack(spacing: 4) { Text("a"); Text(nothing).font(.system(size: 12)); Text("b") } }
            Measured(name: "default gaps") { VStack { Text("a"); Text(nothing); Text("b") } }
            Measured(name: "row") { HStack { Text("a"); Text(nothing); Text("b") } }
            Spacer()
        }
    }
}

/// What it holds, and its size in words.
struct Measured<Content: View>: View {
    var name: String
    @ViewBuilder var content: Content
    @State private var size = CGSize.zero

    var body: some View {
        HStack {
            content.background { GeometryReader { box in Color.yellow.onAppear { size = box.size } } }
            Text("\(name): \(String(format: "%.2f", size.width)) by \(String(format: "%.2f", size.height))")
        }
    }
}
