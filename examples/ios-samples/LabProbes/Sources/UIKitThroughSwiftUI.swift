// The oracle's evidence that on iOS, SwiftUI brings UIKit: this file imports SwiftUI alone and names
// UIColor, UIImage and UIFont, and the iOS build compiles it. The Linux SwiftUI re-exports the UIKit stub
// for that reason (swift/linux-renderer/Sources/SwiftUI/SwiftUI.swift); its check is
// motu/linux/Sources/AppImports/OnlySwiftUI.swift. Not built on Linux: the samples there import the
// engine by name.
#if !OpenSwiftUI
import SwiftUI

struct UIKitThroughSwiftUIProbe: View {
    let tint = UIColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 1)
    let font = UIFont.systemFont(ofSize: 17)
    var body: some View {
        Image(uiImage: UIImage(systemName: "star") ?? UIImage())
            .foregroundStyle(Color(uiColor: tint))
    }
}
#endif
