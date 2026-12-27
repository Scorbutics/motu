// What iOS does where apps of the eighth ten differed (docs/ios-app-survey.md): one page a question, "next" goes on.
import SwiftUI
import UIKit

@main
struct SmallsApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0

    var body: some View {
        VStack(spacing: 0) {
            Button("next") { page += 1 }.frame(height: 30)
            switch page {
            case 0: Taps()
            case 1: Follow()
            case 2: Notes()
            case 3: Bars()
            case 4: Popovers()
            default: Wheels()
            }
        }
    }
}

/// Which of two gestures on one view, or a button's and one in its label, a tap goes to.
struct Taps: View {
    @State private var log: [String] = []

    private func row(_ name: String) -> some View {
        Text(name).frame(width: 300, height: 50).background(Color.yellow)
    }

    var body: some View {
        VStack(spacing: 10) {
            Text(log.isEmpty ? "none" : log.joined(separator: ", "))
            row("one").onTapGesture { log.append("one tap") }.onLongPressGesture { log.append("one long") }
            row("two").onLongPressGesture { log.append("two long") }.onTapGesture { log.append("two tap") }
            Button { log.append("three button") } label: {
                row("three").onTapGesture { log.append("three tap") }.onLongPressGesture { log.append("three long") }
            }
            .buttonStyle(PlainButtonStyle())
            Button { log.append("four button") } label: { row("four").onTapGesture { log.append("four tap") } }
            row("five").onTapGesture { log.append("five inner") }.onTapGesture { log.append("five outer") }
            row("six").onTapGesture(count: 2) { log.append("six double") }.onTapGesture { log.append("six tap") }
            row("seven").gesture(LongPressGesture().onEnded { _ in log.append("seven long") }).onTapGesture { log.append("seven tap") }
            Spacer()
        }
    }
}

/// A page made with its link: whether it follows what the link is made of.
struct Follow: View {
    @State private var isOn = false
    @State private var isShown = false

    var body: some View {
        NavigationView {
            List {
                NavigationLink("link") {
                    if isOn {
                        Button("page on") { isOn = false }
                    } else {
                        Text("page off").toolbar { Button("flip") { isOn = true } }.navigationTitle("Off")
                    }
                }
            }
            .navigationTitle("Follow")
        }
    }
}

/// A page whose row goes while it shows.
struct Notes: View {
    @State private var notes = ["first", "second"]

    var body: some View {
        NavigationView {
            List {
                ForEach(notes, id: \.self) { note in
                    NavigationLink(note) { Button("delete \(note)") { notes.removeAll { $0 == note } } }
                }
            }
            .navigationTitle("Notes")
        }
    }
}

/// A tab bar coloured through UIKit, as apps older than `toolbarBackground` do it.
struct Bars: View {
    init() {
        UITabBar.appearance().barTintColor = UIColor(red: 0.2, green: 0.2, blue: 0.4, alpha: 1)
        UITabBar.appearance().isTranslucent = false
        UITabBar.appearance().unselectedItemTintColor = .orange
    }

    var body: some View {
        TabView {
            Text("short").tabItem { Label("Short", systemImage: "star") }
            List(0 ..< 30, id: \.self) { Text("row \($0)") }.tabItem { Label("Long", systemImage: "heart") }
        }
        .accentColor(.green)
    }
}

struct Popovers: View {
    @State private var isTop = false
    @State private var isBottom = false
    @State private var isTimer = false

    var body: some View {
        VStack {
            Button("top") { isTop = true }
                .popover(isPresented: $isTop) { Text("a popover").padding().presentationCompactAdaptation(.popover) }
            Spacer()
            HStack {
                Button("timer") { isTimer = true }
                    .popover(isPresented: $isTimer, attachmentAnchor: .point(.topTrailing), arrowEdge: .bottom) {
                        VStack {
                            HStack { Button("Cancel") { isTimer = false }; Spacer(); Button("Done") { isTimer = false } }
                                .padding(.top, 16).padding(.horizontal, 16)
                            Countdown()
                        }
                        .frame(height: 250)
                        .presentationCompactAdaptation(.none)
                    }
                Spacer()
                Button("bottom") { isBottom = true }
                    .popover(isPresented: $isBottom, arrowEdge: .bottom) {
                        Text("another popover").padding().presentationCompactAdaptation(.popover)
                    }
            }
            .padding()
        }
    }
}

struct Countdown: UIViewRepresentable {
    func makeUIView(context: Context) -> UIDatePicker {
        let picker = UIDatePicker()
        picker.datePickerMode = .countDownTimer
        return picker
    }

    func updateUIView(_ view: UIDatePicker, context: Context) { view.countDownDuration = 5 * 60 }
}

struct Wheels: View {
    var body: some View {
        VStack {
            Countdown().border(Color.red)
            Countdown().fixedSize().border(Color.blue)
            Text("under")
        }
    }
}
