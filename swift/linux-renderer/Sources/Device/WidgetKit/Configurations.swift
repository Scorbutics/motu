// WidgetKit's configurations as SwiftUI's protocol sees them, and what the generated file leaves out: the
// modifiers of a configuration, which change nothing here.
import SwiftUI

extension StaticConfiguration: PrimitiveWidgetConfiguration {}
extension IntentConfiguration: PrimitiveWidgetConfiguration {}
extension AppIntentConfiguration: PrimitiveWidgetConfiguration {}
extension ActivityConfiguration: PrimitiveWidgetConfiguration {}

extension WidgetConfiguration {
    public func configurationDisplayName(_ displayName: Text) -> some WidgetConfiguration { self }
    public func configurationDisplayName(_ displayNameKey: LocalizedStringKey) -> some WidgetConfiguration { self }
    @_disfavoredOverload public func configurationDisplayName<S: StringProtocol>(_ displayName: S) -> some WidgetConfiguration { self }
    public func description(_ description: Text) -> some WidgetConfiguration { self }
    public func description(_ descriptionKey: LocalizedStringKey) -> some WidgetConfiguration { self }
    @_disfavoredOverload public func description<S: StringProtocol>(_ description: S) -> some WidgetConfiguration { self }
    public func supportedFamilies(_ families: [WidgetFamily]) -> some WidgetConfiguration { self }
    public func contentMarginsDisabled() -> some WidgetConfiguration { self }
    public func containerBackgroundRemovable(_ isRemovable: Bool = true) -> some WidgetConfiguration { self }
    public func promptsForUserConfiguration() -> some WidgetConfiguration { self }
}

extension AccessoryWidgetBackground: View {}
