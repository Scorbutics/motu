// Google Analytics for Firebase by its public documentation (FirebaseCore.swift says why): counting nothing.
@_exported import FirebaseCore
import Foundation

public final class Analytics: NSObject {
    public class func logEvent(_ name: String, parameters: [String: Any]?) {}
    public class func setUserProperty(_ value: String?, forName name: String) {}
    public class func setUserID(_ id: String?) {}
    public class func setAnalyticsCollectionEnabled(_ on: Bool) {}
    public class func setDefaultEventParameters(_ p: [String: Any]?) {}
    public class func resetAnalyticsData() {}
    public class func appInstanceID() -> String? { nil }
}
public let AnalyticsEventScreenView = "screen_view", AnalyticsEventLogin = "login", AnalyticsEventSignUp = "sign_up", AnalyticsEventSelectContent = "select_content", AnalyticsEventSelectItem = "select_item", AnalyticsEventShare = "share", AnalyticsEventSearch = "search", AnalyticsEventPurchase = "purchase", AnalyticsEventAppOpen = "app_open", AnalyticsEventTutorialBegin = "tutorial_begin", AnalyticsEventTutorialComplete = "tutorial_complete"
public let AnalyticsParameterScreenName = "screen_name", AnalyticsParameterScreenClass = "screen_class", AnalyticsParameterItemID = "item_id", AnalyticsParameterItemName = "item_name", AnalyticsParameterContentType = "content_type", AnalyticsParameterContent = "content", AnalyticsParameterMethod = "method", AnalyticsParameterValue = "value", AnalyticsParameterCurrency = "currency", AnalyticsParameterSearchTerm = "search_term", AnalyticsParameterSuccess = "success", AnalyticsParameterIndex = "index"
