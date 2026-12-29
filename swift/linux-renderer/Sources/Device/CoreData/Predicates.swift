// What Linux's Foundation lacks and Core Data apps use everywhere: NSPredicate(format:) and
// NSSortDescriptor(key:ascending:), which need key-value coding (swift-corelibs-foundation marks them
// unavailable). Here they are inits of Foundation's own classes, which the type checker prefers to the
// unavailable ones: a format is parsed once (Apple's documented predicate format string syntax, the
// part apps use: comparisons, string operators with [cd], IN, BETWEEN, ANY/ALL/NONE, AND/OR/NOT, the %@
// %K %d %f arguments, @count) into a block predicate that reads a managed object's values by key.
import Foundation

extension NSPredicate {
    public convenience init(format: String, _ args: Any...) {
        self.init(format: format, argumentArray: args)
    }

    public convenience init(format: String, argumentArray: [Any]?) {
        let node = PredicateFormat.parse(format, argumentArray ?? [])
        self.init(block: { object, _ in node.evaluate(object) })
        PredicateFormat.texts[ObjectIdentifier(self)] = format
    }

    /// The format a predicate was made from, when it was (Foundation's predicateFormat needs KVC).
    public var motuFormat: String? { PredicateFormat.texts[ObjectIdentifier(self)] }
}

extension NSSortDescriptor {
    /// A sort by a key's value: as Foundation's key-path sort, by an identity key path, the key kept here.
    public convenience init(key: String?, ascending: Bool) {
        self.init(keyPath: \NSObject.hash, ascending: ascending)
        SortKeys.keys[ObjectIdentifier(self)] = key
    }

    public convenience init(key: String?, ascending: Bool, selector: Any?) {
        self.init(key: key, ascending: ascending)
    }

    /// A key path to a value the compiler knows nothing of: put in order where it turns out to have one.
    @_disfavoredOverload public convenience init<Root, Value>(keyPath: KeyPath<Root, Value>, ascending: Bool) {
        self.init(keyPath: \NSObject.hash, ascending: ascending)
        func order<T: Comparable>(_ x: T, _ y: Any) -> ComparisonResult { guard let y = y as? T else { return .orderedSame }; return x < y ? .orderedAscending : x > y ? .orderedDescending : .orderedSame }
        SortKeys.comparators[ObjectIdentifier(self)] = { a, b in
            guard let x = (a as? Root)?[keyPath: keyPath] as? any Comparable, let y = (b as? Root)?[keyPath: keyPath] else { return .orderedSame }
            return order(x, y)
        }
    }

    /// A key path to an optional value, which Foundation's comparable key path init does not take.
    public convenience init<Root, Value: Comparable>(keyPath: KeyPath<Root, Value?>, ascending: Bool) {
        self.init(keyPath: \NSObject.hash, ascending: ascending)
        SortKeys.comparators[ObjectIdentifier(self)] = { a, b in
            let x = (a as? Root)?[keyPath: keyPath], y = (b as? Root)?[keyPath: keyPath]
            switch (x, y) {
            case (nil, nil): return .orderedSame
            case (nil, _): return .orderedAscending
            case (_, nil): return .orderedDescending
            case let (x?, y?): return x < y ? .orderedAscending : x > y ? .orderedDescending : .orderedSame
            }
        }
    }

    /// By a yes or no, which is no Swift Comparable: no first, as its number sorts.
    public convenience init<Root>(keyPath: KeyPath<Root, Bool>, ascending: Bool) {
        self.init(keyPath: \NSObject.hash, ascending: ascending)
        SortKeys.comparators[ObjectIdentifier(self)] = { a, b in
            let x = (a as? Root)?[keyPath: keyPath] ?? false, y = (b as? Root)?[keyPath: keyPath] ?? false
            return x == y ? .orderedSame : y ? .orderedAscending : .orderedDescending
        }
    }

    public var motuKey: String? { SortKeys.keys[ObjectIdentifier(self)] }
}

enum SortKeys {
    nonisolated(unsafe) static var keys: [ObjectIdentifier: String] = [:]
    nonisolated(unsafe) static var comparators: [ObjectIdentifier: (Any, Any) -> ComparisonResult] = [:]

    static func sort(_ objects: [NSManagedObject], by descriptors: [NSSortDescriptor]) -> [NSManagedObject] {
        // A stable sort: equal objects stay in the order they were inserted.
        objects.enumerated().sorted { a, b in
            for descriptor in descriptors {
                var order = compare(a.element, b.element, descriptor)
                if !descriptor.ascending { order = order == .orderedAscending ? .orderedDescending : order == .orderedDescending ? .orderedAscending : .orderedSame }
                if order != .orderedSame { return order == .orderedAscending }
            }
            return a.offset < b.offset
        }.map(\.element)
    }

    static func compare(_ a: NSManagedObject, _ b: NSManagedObject, _ descriptor: NSSortDescriptor) -> ComparisonResult {
        let id = ObjectIdentifier(descriptor)
        if let comparator = comparators[id] { return comparator(a, b) }
        if let key = keys[id] { return Values.compare(a.value(forKeyPath: key), b.value(forKeyPath: key)) }
        // Foundation's own key-path sort: its key path read here.
        let keyPath = descriptor.keyPath
        return Values.compare(a[keyPath: keyPath], b[keyPath: keyPath])
    }
}

/// Values as a predicate and a sort compare them: numbers as numbers, strings as strings, dates as dates.
enum Values {
    static func number(_ value: Any?) -> Double? {
        switch value {
        case let v as Int: return Double(v)
        case let v as Int16: return Double(v)
        case let v as Int32: return Double(v)
        case let v as Int64: return Double(v)
        case let v as Double: return v
        case let v as Float: return Double(v)
        case let v as Bool: return v ? 1 : 0
        case let v as NSNumber: return v.doubleValue
        case let v as Decimal: return NSDecimalNumber(decimal: v).doubleValue
        default: return nil
        }
    }

    static func compare(_ a: Any?, _ b: Any?, options: String = "") -> ComparisonResult {
        switch (a, b) {
        case (nil, nil): return .orderedSame
        case (nil, _): return .orderedAscending
        case (_, nil): return .orderedDescending
        default: break
        }
        if let x = number(a), let y = number(b) { return x < y ? .orderedAscending : x > y ? .orderedDescending : .orderedSame }
        if let x = a as? Date, let y = b as? Date { return x.compare(y) }
        if let x = string(a), let y = string(b) {
            let (x1, y1) = (fold(x, options), fold(y, options))
            return x1 < y1 ? .orderedAscending : x1 > y1 ? .orderedDescending : .orderedSame
        }
        if let x = a as? UUID, let y = b as? UUID { return x == y ? .orderedSame : x.uuidString < y.uuidString ? .orderedAscending : .orderedDescending }
        return equal(a, b) ? .orderedSame : .orderedAscending
    }

    static func string(_ value: Any?) -> String? {
        switch value {
        case let s as String: return s
        case let s as NSString: return s as String
        case let s as Substring: return String(s)
        default: return nil
        }
    }

    static func fold(_ s: String, _ flags: String) -> String {
        var options: String.CompareOptions = []
        if flags.contains("c") { options.insert(.caseInsensitive) }
        if flags.contains("d") { options.insert(.diacriticInsensitive) }
        return options.isEmpty ? s : s.folding(options: options, locale: nil)
    }

    static func equal(_ a: Any?, _ b: Any?, options: String = "") -> Bool {
        switch (a, b) {
        case (nil, nil): return true
        case (nil, _), (_, nil): return false
        default: break
        }
        if let x = number(a), let y = number(b) { return x == y }
        if let x = string(a), let y = string(b) { return fold(x, options) == fold(y, options) }
        if let x = a as? AnyHashable, let y = b as? AnyHashable, x == y { return true }
        if let x = a as AnyObject?, let y = b as AnyObject? { return x === y }
        return false
    }

    static func elements(_ value: Any?) -> [Any]? {
        switch value {
        case let set as NSSet: return set.allObjects
        case let set as NSOrderedSet: return set.array
        case let array as NSArray: return array.map { $0 }
        case let array as [Any]: return array
        case let set as Set<AnyHashable>: return Array(set)
        default:
            let mirror = Mirror(reflecting: value as Any)
            if mirror.displayStyle == .collection || mirror.displayStyle == .set { return mirror.children.map(\.value) }
            return nil
        }
    }
}

/// A predicate format string, parsed.
indirect enum PredicateFormat {
    case constant(Bool)
    case not(PredicateFormat)
    case and([PredicateFormat])
    case or([PredicateFormat])
    case compare(Operand, String, Operand, options: String, quantifier: String?)

    enum Operand {
        case key(String)
        case value(Any?)
        case list([Operand])
        case this
    }

    nonisolated(unsafe) static var texts: [ObjectIdentifier: String] = [:]

    static func parse(_ format: String, _ args: [Any]) -> PredicateFormat {
        var parser = Parser(tokens: Lexer.tokens(format), args: args)
        return parser.parseOr()
    }

    func evaluate(_ object: Any?) -> Bool {
        switch self {
        case .constant(let value): return value
        case .not(let node): return !node.evaluate(object)
        case .and(let nodes): return nodes.allSatisfy { $0.evaluate(object) }
        case .or(let nodes): return nodes.contains { $0.evaluate(object) }
        case let .compare(left, op, right, options, quantifier):
            let rhs = Self.resolve(right, object)
            if let quantifier, let items = Values.elements(Self.resolve(left, object)) {
                let test = { (item: Any) in Self.apply(item, op, rhs, options) }
                switch quantifier {
                case "ALL": return items.allSatisfy(test)
                case "NONE": return !items.contains(where: test)
                default: return items.contains(where: test)
                }
            }
            return Self.apply(Self.resolve(left, object), op, rhs, options)
        }
    }

    static func resolve(_ operand: Operand, _ object: Any?) -> Any? {
        switch operand {
        case .this: return object
        case .value(let value): return value
        case .list(let items): return items.map { resolve($0, object) as Any }
        case .key(let path):
            var current: Any? = object
            for part in path.split(separator: ".").map(String.init) {
                if part == "@count" { current = Values.elements(current)?.count ?? 0; continue }
                if part == "SELF" { continue }
                if let items = Values.elements(current), !(current is String) {
                    current = items.compactMap { ($0 as? NSManagedObject)?.value(forKey: part) }
                } else {
                    current = (current as? NSManagedObject)?.value(forKey: part)
                }
            }
            return current
        }
    }

    static func apply(_ a: Any?, _ op: String, _ b: Any?, _ options: String) -> Bool {
        switch op {
        case "==": return Values.equal(a, b, options: options)
        case "!=": return !Values.equal(a, b, options: options)
        case "<": return a != nil && b != nil && Values.compare(a, b, options: options) == .orderedAscending
        case "<=": return a != nil && b != nil && Values.compare(a, b, options: options) != .orderedDescending
        case ">": return a != nil && b != nil && Values.compare(a, b, options: options) == .orderedDescending
        case ">=": return a != nil && b != nil && Values.compare(a, b, options: options) != .orderedAscending
        case "IN":
            if let items = Values.elements(b) { return items.contains { Values.equal(a, $0, options: options) } }
            if let s = Values.string(a), let t = Values.string(b) { return Values.fold(t, options).contains(Values.fold(s, options)) }
            return false
        case "CONTAINS":
            if let s = Values.string(a), let t = Values.string(b) { return t.isEmpty ? false : Values.fold(s, options).contains(Values.fold(t, options)) }
            if let items = Values.elements(a) { return items.contains { Values.equal($0, b, options: options) } }
            return false
        case "BEGINSWITH":
            guard let s = Values.string(a), let t = Values.string(b) else { return false }
            return Values.fold(s, options).hasPrefix(Values.fold(t, options))
        case "ENDSWITH":
            guard let s = Values.string(a), let t = Values.string(b) else { return false }
            return Values.fold(s, options).hasSuffix(Values.fold(t, options))
        case "LIKE":
            guard let s = Values.string(a), let t = Values.string(b) else { return false }
            return like(Values.fold(s, options), Values.fold(t, options))
        case "MATCHES":
            guard let s = Values.string(a), let t = Values.string(b) else { return false }
            let regex = try? NSRegularExpression(pattern: "^(?:\(t))$", options: options.contains("c") ? [.caseInsensitive] : [])
            return regex?.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
        case "BETWEEN":
            guard let bounds = Values.elements(b), bounds.count == 2 else { return false }
            return Values.compare(a, bounds[0]) != .orderedAscending && Values.compare(a, bounds[1]) != .orderedDescending
        default: return false
        }
    }

    static func like(_ s: String, _ pattern: String) -> Bool {
        var regex = "^"
        for c in pattern {
            switch c {
            case "*": regex += ".*"
            case "?": regex += "."
            default: regex += NSRegularExpression.escapedPattern(for: String(c))
            }
        }
        return (try? NSRegularExpression(pattern: regex + "$"))?.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil
    }

    enum Token: Equatable {
        case word(String), string(String), number(Double), symbol(String), argument(String)
    }

    enum Lexer {
        static func tokens(_ s: String) -> [Token] {
            var tokens: [Token] = []
            let chars = Array(s)
            var i = 0
            while i < chars.count {
                let c = chars[i]
                if c.isWhitespace { i += 1; continue }
                if c == "\"" || c == "'" {
                    var j = i + 1, text = ""
                    while j < chars.count, chars[j] != c { if chars[j] == "\\", j + 1 < chars.count { j += 1 }; text.append(chars[j]); j += 1 }
                    tokens.append(.string(text)); i = j + 1; continue
                }
                if c == "%" {
                    var j = i + 1, spec = ""
                    while j < chars.count, chars[j].isLetter || chars[j] == "@" { spec.append(chars[j]); j += 1; if spec.last.map({ "@Kdifuxsc".contains($0) }) == true { break } }
                    tokens.append(.argument(spec)); i = j; continue
                }
                if c.isNumber || (c == "-" && i + 1 < chars.count && chars[i + 1].isNumber && !(tokens.last.map { if case .symbol = $0 { return false }; return true } ?? false)) {
                    var j = i + 1
                    while j < chars.count, chars[j].isNumber || chars[j] == "." { j += 1 }
                    tokens.append(.number(Double(String(chars[i..<j])) ?? 0)); i = j; continue
                }
                if c.isLetter || c == "_" || c == "@" || c == "$" {
                    var j = i + 1
                    while j < chars.count, chars[j].isLetter || chars[j].isNumber || chars[j] == "_" || chars[j] == "." || chars[j] == "@" { j += 1 }
                    tokens.append(.word(String(chars[i..<j]))); i = j; continue
                }
                let two = i + 1 < chars.count ? String(chars[i...i + 1]) : ""
                if ["==", "!=", "<=", ">=", "=<", "=>", "<>", "&&", "||"].contains(two) { tokens.append(.symbol(two)); i += 2; continue }
                tokens.append(.symbol(String(c))); i += 1
            }
            return tokens
        }
    }

    struct Parser {
        var tokens: [Token]
        var args: [Any]
        var at = 0
        var next = 0

        init(tokens: [Token], args: [Any]) { self.tokens = tokens; self.args = args }

        var peek: Token? { at < tokens.count ? tokens[at] : nil }
        mutating func take() -> Token? { defer { at += 1 }; return peek }
        func isWord(_ w: String...) -> Bool { if case .word(let x) = peek { return w.contains(x.uppercased()) }; return false }
        func isSymbol(_ s: String...) -> Bool { if case .symbol(let x) = peek { return s.contains(x) }; return false }

        mutating func parseOr() -> PredicateFormat {
            var nodes = [parseAnd()]
            while isWord("OR") || isSymbol("||") { at += 1; nodes.append(parseAnd()) }
            return nodes.count == 1 ? nodes[0] : .or(nodes)
        }

        mutating func parseAnd() -> PredicateFormat {
            var nodes = [parseNot()]
            while isWord("AND") || isSymbol("&&") { at += 1; nodes.append(parseNot()) }
            return nodes.count == 1 ? nodes[0] : .and(nodes)
        }

        mutating func parseNot() -> PredicateFormat {
            if isWord("NOT") || isSymbol("!") { at += 1; return .not(parseNot()) }
            if isSymbol("(") {
                let saved = at
                at += 1
                let inner = parseOr()
                if isSymbol(")") { at += 1; return inner }
                at = saved
            }
            if isWord("TRUEPREDICATE") { at += 1; return .constant(true) }
            if isWord("FALSEPREDICATE") { at += 1; return .constant(false) }
            var quantifier: String?
            if isWord("ANY", "SOME", "ALL", "NONE"), case .word(let w) = take() { quantifier = w.uppercased() == "SOME" ? "ANY" : w.uppercased() }
            let left = parseOperand()
            guard let (op, options) = parseOperator() else { return .compare(left, "==", .value(true), options: "", quantifier: quantifier) }
            let right = parseOperand()
            return .compare(left, op, right, options: options, quantifier: quantifier)
        }

        mutating func parseOperator() -> (String, String)? {
            var op: String
            switch peek {
            case .symbol(let s) where ["==", "=", "!=", "<>", "<", "<=", "=<", ">", ">=", "=>"].contains(s):
                at += 1
                op = ["=": "==", "<>": "!=", "=<": "<=", "=>": ">="][s] ?? s
            case .word(let w) where ["CONTAINS", "BEGINSWITH", "ENDSWITH", "LIKE", "MATCHES", "IN", "BETWEEN"].contains(w.uppercased()):
                at += 1
                op = w.uppercased()
            default:
                return nil
            }
            var options = ""
            if isSymbol("[") {
                at += 1
                while let t = take(), t != .symbol("]") { if case .word(let w) = t { options += w.lowercased() } }
            }
            return (op, options)
        }

        mutating func argument() -> Any? {
            defer { next += 1 }
            return next < args.count ? args[next] : nil
        }

        mutating func parseOperand() -> Operand {
            switch take() {
            case .argument(let spec)?:
                let value = argument()
                if spec == "K" { return .key(Values.string(value) ?? "") }
                if let value = value as? NSManagedObject { return .value(value) }
                return .value(value)
            case .string(let s)?: return .value(s)
            case .number(let n)?: return .value(n)
            case .word(let w)?:
                switch w.uppercased() {
                case "TRUE", "YES": return .value(true)
                case "FALSE", "NO": return .value(false)
                case "NIL", "NULL": return .value(nil)
                case "SELF": return .this
                default: return .key(w)
                }
            case .symbol("{")?:
                var items: [Operand] = []
                while let t = peek, t != .symbol("}") {
                    if t == .symbol(",") { at += 1; continue }
                    items.append(parseOperand())
                }
                at += 1
                return .list(items)
            default:
                return .value(nil)
            }
        }
    }
}
