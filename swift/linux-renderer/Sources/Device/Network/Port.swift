extension NWEndpoint {
    /// A port's number, or its name in the list every system has.
    public struct Port: Hashable, CustomDebugStringConvertible, ExpressibleByIntegerLiteral, RawRepresentable, Sendable {
        public let rawValue: UInt16
        public init?(rawValue: UInt16) { self.rawValue = rawValue }
        public init(integerLiteral value: UInt16) { rawValue = value }
        public init?(_ service: String) {
            guard let number = UInt16(service) ?? ["ssh": 22, "smtp": 25, "http": 80, "pop": 110, "imap": 143, "https": 443, "imaps": 993, "socks": 1080][service] else { return nil }
            rawValue = number
        }
        public static let any: Port = 0, ssh: Port = 22, smtp: Port = 25, http: Port = 80, pop: Port = 110, imap: Port = 143, https: Port = 443, imaps: Port = 993, socks: Port = 1080
        public var debugDescription: String { String(rawValue) }
    }
}
