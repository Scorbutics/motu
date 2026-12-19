// The lab's asset-colour probe: not a sample. Each colour set of Probe.xcassets (written in the forms
// the Asset Catalog Format Reference documents: fractions, hex, 0–255, Display P3, grey, a system
// colour's reference, a namespaced folder) as a swatch, in light and in dark: what Color(_:bundle:)
// resolves each to, which Linux reads from the catalog's source.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
import Foundation

struct AssetColorProbe: View {
    static let names = ["ProbeTeal", "ProbeHex", "ProbeBytes", "ProbeP3", "ProbeGray", "ProbeSystem", "Brand/Accent", "Missing"]

    struct Column: View {
        var body: some View {
            VStack(spacing: 4) {
                ForEach(AssetColorProbe.names, id: \.self) { name in
                    Color(name, bundle: .module).frame(width: 60, height: 24)
                }
            }
            .padding(8)
            .background(Color.gray.opacity(0.2))
        }
    }

    var body: some View {
        HStack(spacing: 12) {
            Column()
            Column().environment(\.colorScheme, .dark)
        }
        .padding()
    }
}
