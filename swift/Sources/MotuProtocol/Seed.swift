import Foundation

/// Raised for a request the renderer understood but cannot honour: answered as error code 1
/// (contradicted: something must be fixed). Anything else thrown is code 2 (could not run: retry).
public struct Contradicted: Error, CustomStringConvertible {
    public let description: String
    public init(_ message: String) { description = message }
}

/// An island's inputs as the lagoon sent them: a JSON object, decoded per parameter through Codable,
/// by the type the view's own initializer declares. Generated registries call `value(_:or:)` for a
/// parameter with a default (the default is the app's own expression) and `value(_:)` for one without.
public struct Seed {
    public let values: [String: Any]

    public init(_ values: [String: Any]) { self.values = values }

    /// Present, and not JSON null.
    public func has(_ name: String) -> Bool {
        guard let v = values[name] else { return false }
        return !(v is NSNull)
    }

    /// The input `name`, decoded as `T`; the app's own default when the lagoon did not send it.
    public func value<T: Decodable>(_ name: String, or fallback: @autoclosure () -> T) throws -> T {
        guard values.keys.contains(name) else { return fallback() }
        // null for a parameter that cannot be nil: nothing was given, so the app's own default.
        if values[name] is NSNull, !(T.self is OptionalDecodable.Type) { return fallback() }
        return try decode(name, as: T.self)
    }

    /// The input `name`, which the view has no default for: the lagoon must send it.
    public func value<T: Decodable>(_ name: String) throws -> T {
        guard values.keys.contains(name) else {
            throw Contradicted("the island needs '\(name)', which has no default in the view and none in its contract: give it one (input: [{ name: '\(name)', default: … }])")
        }
        return try decode(name, as: T.self)
    }

    private func decode<T: Decodable>(_ name: String, as type: T.Type) throws -> T {
        do {
            let data = try JSONSerialization.data(withJSONObject: ["v": values[name] ?? NSNull()], options: [.fragmentsAllowed])
            return try JSONDecoder().decode(Box<T>.self, from: data).v
        } catch {
            throw Contradicted("'\(name)' is not a \(T.self): \(describe(error))")
        }
    }
}

private struct Box<T: Decodable>: Decodable {
    let v: T
    enum CodingKeys: String, CodingKey { case v }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        // An Optional decodes null, or a missing key, as nil.
        if let opt = T.self as? OptionalDecodable.Type, (try? c.decodeNil(forKey: .v)) ?? true {
            v = opt.motuNil as! T
        } else {
            v = try c.decode(T.self, forKey: .v)
        }
    }
}

private protocol OptionalDecodable { static var motuNil: Any { get } }
extension Optional: OptionalDecodable { static var motuNil: Any { Optional<Wrapped>.none as Any } }

/// What a decoding error says, without Swift's long dump of coding paths.
func describe(_ error: Error) -> String {
    switch error {
    case DecodingError.typeMismatch(let t, let c): return "expected \(t) at \(path(c))"
    case DecodingError.valueNotFound(let t, let c): return "missing \(t) at \(path(c))"
    case DecodingError.keyNotFound(let k, let c): return "missing '\(k.stringValue)' at \(path(c))"
    case DecodingError.dataCorrupted(let c): return "\(c.debugDescription) at \(path(c))"
    default: return "\(error)"
    }
}

private func path(_ c: DecodingError.Context) -> String {
    let p = c.codingPath.dropFirst().map { $0.intValue.map { "[\($0)]" } ?? ".\($0.stringValue)" }.joined()
    return p.isEmpty ? "the top" : p
}

/// An island's output, as the renderer reports it (`event {name, detail}`): each argument the view's
/// closure was called with, encoded through Codable.
public struct Emitted {
    public let name: String
    public let detail: [Any]
}

public enum Outputs {
    /// `args` as JSON values (an argument that is not Encodable is sent as its description).
    public static func encode(_ args: [Any]) -> [Any] {
        args.map { arg in
            if arg is NSNull { return NSNull() }
            if case Optional<Any>.none = arg as Any? { return NSNull() }
            guard let e = arg as? Encodable else { return String(describing: arg) }
            do {
                let data = try JSONEncoder().encode(Wrapper(e))
                let obj = try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed]) as? [String: Any]
                return obj?["v"] ?? NSNull()
            } catch {
                return String(describing: arg)
            }
        }
    }
}

private struct Wrapper: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    enum CodingKeys: String, CodingKey { case v }
    func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(AnyEncodable(value), forKey: .v)
    }
}

private struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}
