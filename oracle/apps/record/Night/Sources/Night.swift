// What iOS draws its controls with in a dark window: the same page of them as a form, a plain list and in a sheet, and
// what asks something over them.
import SwiftUI

@main
struct NightApp: App {
    var body: some Scene { WindowGroup { Night().preferredColorScheme(.dark) } }
}

struct Night: View {
    var body: some View {
        TabView {
            NavigationStack { Controls().navigationTitle("Controls") }.tabItem { Label("Controls", systemImage: "gear") }
            NavigationStack { Rows() }.tabItem { Label("Rows", systemImage: "house") }
            Asks().tabItem { Label("Asks", systemImage: "bell") }
            Dates().tabItem { Label("Dates", systemImage: "clock") }
        }
    }
}

struct Controls: View {
    @State private var on = true
    @State private var off = false
    @State private var count = 3
    @State private var part = 0.4
    @State private var choice = 0
    @State private var text = ""
    @State private var day = Date(timeIntervalSinceReferenceDate: 700_000_000)

    var body: some View {
        Form {
            Section("Switches") {
                Toggle("On", isOn: $on)
                Toggle("Off", isOn: $off)
                Stepper("Count \(count)", value: $count)
                Slider(value: $part)
                ProgressView(value: 0.4)
            }
            Section {
                Picker("Sides", selection: $choice) { Text("Left").tag(0); Text("Right").tag(1) }.pickerStyle(.segmented)
                Picker("Menu", selection: $choice) { Text("Left").tag(0); Text("Right").tag(1) }
                DatePicker("Day", selection: $day, displayedComponents: .date)
                TextField("A field", text: $text)
                TextField("Bordered", text: $text).textFieldStyle(.roundedBorder)
                HStack {
                    Button("Plain") {}
                    Button("Soft") {}.buttonStyle(.bordered)
                    Button("Strong") {}.buttonStyle(.borderedProminent)
                    ProgressView()
                }
                NavigationLink("Further") { Text("There") }
                LabeledContent("Key", value: "Value")
            } footer: { Text("Under a section") }
        }
    }
}

struct Rows: View {
    @State private var find = ""

    var body: some View {
        List(1 ..< 40) { Text("Row \($0)") }
            .listStyle(.plain)
            .navigationTitle("Rows")
            .navigationBarTitleDisplayMode(.inline)
            .searchable(text: $find, placement: .navigationBarDrawer(displayMode: .always))
    }
}

struct Asks: View {
    @State private var alert = false
    @State private var sheet = false
    @State private var dialog = false
    @State private var half = false
    @State private var name = ""

    var body: some View {
        VStack(spacing: 24) {
            Button("Alert") { alert = true }
            Button("Sheet") { sheet = true }
            Button("Dialog") { dialog = true }
            Button("Half") { half = true }
            GroupBox("A box") { Text("In the box") }
            Text("On a panel").padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
            Divider()
            TextEditor(text: .constant("Some words")).frame(height: 60)
        }
        .padding()
        .alert("A question", isPresented: $alert) {
            TextField("Name", text: $name)
            Button("Cancel", role: .cancel) {}
            Button("Remove", role: .destructive) {}
        } message: { Text("What it is about.") }
        .confirmationDialog("Choose one", isPresented: $dialog, titleVisibility: .visible) {
            Button("First") {}
            Button("Second", role: .destructive) {}
        }
        .sheet(isPresented: $sheet) { NavigationStack { Controls().navigationTitle("In a sheet").toolbar { Button("Done") { sheet = false } } } }
        .sheet(isPresented: $half) {
            VStack { Text("Half of it"); Button("Shut") { half = false } }.presentationDetents([.medium]).presentationDragIndicator(.visible)
        }
    }
}

struct Dates: View {
    @State private var day = Date(timeIntervalSinceReferenceDate: 700_000_000)
    @State private var choice = 2

    var body: some View {
        VStack {
            DatePicker("Day", selection: $day, displayedComponents: .date).datePickerStyle(.graphical)
            Picker("Number", selection: $choice) { ForEach(0 ..< 6) { Text("Number \($0)") } }.pickerStyle(.wheel)
        }
    }
}
