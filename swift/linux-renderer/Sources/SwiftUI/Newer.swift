// What a newer iOS than the oracle's names, where an app names it as the type of a branch it never takes here
// (oracle/apps/sources.mjs `olderSystem`): never drawn.
public import OpenSwiftUI

public struct GlassButtonStyle: PrimitiveButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View { Button(configuration).buttonStyle(BorderedButtonStyle()) }
}

public struct GlassProminentButtonStyle: PrimitiveButtonStyle {
    public init() {}
    public func makeBody(configuration: Configuration) -> some View { Button(configuration).buttonStyle(BorderedProminentButtonStyle()) }
}
