import AppleStubs

extension WKPreferences {
    /// By name, as key-value coding reaches them: kept, and nothing more (no page is shown).
    public func setValue(_ value: Any?, forKey key: String) { _stubValues.set("key.\(key)", value as Any) }
    public func value(forKey key: String) -> Any? { nil }
}

extension WKWebViewConfiguration {
    /// A setting by its name, as apps reach those that are not declared: none is known.
    public func setValue(_ value: Any?, forKey key: String) {}
}

extension WKError {
    public var code: Code { .unknown }
}

extension WKDownload: ProgressReporting {
    /// Nothing is ever downloaded here.
    public var progress: Progress { Progress(totalUnitCount: 0) }
}
