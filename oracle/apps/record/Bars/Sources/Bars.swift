// How much room iOS gives each kind of item in a bar, alone, first, in the middle and last: asked for the fourth unseen
// batch's gaps (KnotClock, Cards). One page after another, by "next".
import SwiftUI

@main
struct Bars: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    var body: some View {
        NavigationStack {
            Group {
                switch page {
                case 0: Page("group") { ToolbarItemGroup { icon("gear"); icon("bell"); icon("trash"); icon("plus") } }
                case 1: Page("items") {
                    ToolbarItem { icon("gear") }; ToolbarItem { icon("bell") }; ToolbarItem { icon("trash") }; ToolbarItem { icon("plus") }
                }
                case 2: Page("links") { ToolbarItemGroup { link("gear"); link("bell"); icon("trash"); link("plus") } }
                case 3: Page("labels") {
                    ToolbarItemGroup { label("gear"); label("bell"); label("plus") }
                    ToolbarItemGroup(placement: .topBarLeading) { label("trash"); label("star") }
                }
                case 4: Page("leading") { ToolbarItemGroup(placement: .topBarLeading) { icon("gear"); icon("bell"); link("trash"); icon("plus") } }
                case 5: Page("words") {
                    ToolbarItemGroup { Button("Edit") {}; Button("Sort") {}; Button("Done") {} }
                    ToolbarItemGroup(placement: .topBarLeading) { Button("Back") {}; Button("Undo") {} }
                }
                case 6: Page("a row in an item") {
                    ToolbarItem { HStack { icon("gear"); icon("bell") } }
                    ToolbarItem { icon("plus") }
                }
                case 7: Page("badges") { ToolbarItemGroup { icon("binoculars"); icon("calendar.badge.clock"); icon("cursorarrow.click.badge.clock"); icon("plus") } }
                case 8: Page("after a spacer") { ToolbarItemGroup { Spacer(); link("binoculars"); link("gear"); icon("calendar.badge.clock"); icon("plus") } }
                case 9: Page("others") {
                    ToolbarItemGroup { Menu { Button("One") {} } label: { Image(systemName: "gear") }; Image(systemName: "bell"); Text("Text"); icon("plus") }
                }
                case 10: Page("mixed") { ToolbarItemGroup { icon("gear"); Button("Edit") {}; label("bell"); Button("Done") {} } }
                case 11: Page("links in words") { ToolbarItemGroup { NavigationLink("Edit") { Text("There") }; NavigationLink { Text("There") } label: { Label("gear", systemImage: "gear") }; NavigationLink("Done") { Text("There") } } }
                case 12: Text("old items").navigationBarTitleDisplayMode(.inline)
                    .navigationBarItems(leading: HStack { icon("gear"); icon("bell") }, trailing: HStack { icon("trash"); link("plus") })
                case 13: Page("bottom") { ToolbarItemGroup(placement: .bottomBar) { icon("gear"); Spacer(); label("bell"); Spacer(); Button("Done") {} } }
                case 14: Page("two") { ToolbarItemGroup { icon("calendar.badge.clock"); icon("gear") } }
                case 15: Page("one") { ToolbarItem { icon("calendar.badge.clock") } }
                case 16: Page("sized") { ToolbarItemGroup { Button {} label: { Color.red.frame(width: 20, height: 20) }.accessibilityLabel("red"); Button {} label: { Color.green.frame(width: 30, height: 20) }.accessibilityLabel("green"); Button {} label: { Color.blue.frame(width: 40, height: 20) }.accessibilityLabel("blue") } }
                default: Page("sized links") { ToolbarItemGroup { NavigationLink { Text("There") } label: { Color.red.frame(width: 20, height: 20) }.accessibilityLabel("red"); NavigationLink { Text("There") } label: { Color.green.frame(width: 30, height: 20) }.accessibilityLabel("green"); NavigationLink { Text("There") } label: { Color.blue.frame(width: 40, height: 20) }.accessibilityLabel("blue") } }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .overlay(alignment: .center) { Button("next") { page += 1 }.padding(.top, 200) }
        }
    }
}

struct Page<Items: ToolbarContent>: View {
    var name: String
    var items: Items
    init(_ name: String, @ToolbarContentBuilder items: () -> Items) { self.name = name; self.items = items() }
    var body: some View { Text(name).navigationBarTitleDisplayMode(.inline).toolbar { items } }
}

func icon(_ name: String) -> some View { Button {} label: { Image(systemName: name) }.accessibilityLabel(name) }
func label(_ name: String) -> some View { Button {} label: { Label(name, systemImage: name) } }
func link(_ name: String) -> some View { NavigationLink { Text("There") } label: { Image(systemName: name) }.accessibilityLabel(name) }
