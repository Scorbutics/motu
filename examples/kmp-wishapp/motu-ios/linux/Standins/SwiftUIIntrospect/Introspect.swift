// `.introspect(…)` as WishApp writes it, whose closure is never called: no UIKit view is under a view here
// (../README.md).
import SwiftUI

public struct IntrospectableTextField {
    public static var textField: Self { .init() }
    public static func textField(axis: Axis) -> Self { .init() }
}

public struct IntrospectionPlatforms {
    public enum Version { case v14, v15, v16, v17, v18 }
    public static func iOS(_ versions: Version...) -> Self { .init() }
}

extension View {
    public func introspect(_ type: IntrospectableTextField, on platforms: IntrospectionPlatforms, customize: @escaping (UITextField) -> Void) -> some View { self }
}
