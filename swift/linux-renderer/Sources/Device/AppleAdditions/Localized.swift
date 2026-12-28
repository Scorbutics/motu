import Foundation

/// `NSLocalizedString(_:comment:)`. A key of the app's `.stringsdict` (plurals) reads a freed dictionary in
/// Linux's Foundation as soon as Swift takes the string, and the app dies; any other key goes to it. Here such
/// a key gives its format with each variable's `other` form in it: a plural is chosen on iOS when the string
/// is formatted, and is not here ("1 wishes").
public func NSLocalizedString(_ key: String, comment: String) -> String {
    _motuPluralFormat(key, in: .main) ?? Foundation.NSLocalizedString(key, tableName: nil, bundle: .main, value: "", comment: comment)
}

func _motuPluralFormat(_ key: String, in bundle: Bundle) -> String? {
    guard let url = bundle.url(forResource: "Localizable", withExtension: "stringsdict"),
          let data = try? Data(contentsOf: url),
          let table = try? PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any],
          let entry = table[key] as? [String: Any],
          var format = entry["NSStringLocalizedFormatKey"] as? String
    else { return nil }
    for (name, rule) in entry {
        guard let other = (rule as? [String: Any])?["other"] as? String else { continue }
        // `%#@name@`, or by its position: `%2$#@name@`, whose number then belongs to the form's specifier.
        for position in [""] + (1 ... 9).map({ "\($0)$" }) {
            format = format.replacingOccurrences(of: "%\(position)#@\(name)@", with: position.isEmpty || other.contains("$") ? other : other.replacingOccurrences(of: "%", with: "%\(position)"))
        }
    }
    return format
}
