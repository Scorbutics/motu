// NumberFormatter's numbers of decimals. Linux's Foundation says them back but does not write them where the least is not
// 0: a currency always has the locale's (`maximumFractionDigits = 0` still writes "$1.00", 6 writes "$1.00" for
// 0.999552), a number of at least 2 at most 3. Here its pattern says them (Crypro's prices on iOS, motu's run
// 52137570800: "$ 0.999552"). A name of its own, which the hosts give an app's sources (sources.mjs): a second
// NumberFormatter beside Foundation's is ambiguous in a file that imports Foundation.
public import Foundation

open class MotuNumberFormatter: Foundation.NumberFormatter, @unchecked Sendable {
    public override init() { super.init() }
    public required init?(coder: NSCoder) { super.init(coder: coder) }

    /// Whether the app said how many decimals, and whether the pattern in place is ours, not the app's.
    private var isSaid = false, isPatterned = false

    open override var minimumFractionDigits: Int {
        get { super.minimumFractionDigits }
        set { plain(); super.minimumFractionDigits = newValue; if super.maximumFractionDigits < newValue { super.maximumFractionDigits = newValue }; isSaid = true }
    }
    open override var maximumFractionDigits: Int {
        get { super.maximumFractionDigits }
        set { plain(); super.maximumFractionDigits = newValue; if super.minimumFractionDigits > newValue { super.minimumFractionDigits = newValue }; isSaid = true }
    }
    open override var numberStyle: Foundation.NumberFormatter.Style {
        get { super.numberStyle }
        set { plain(); super.numberStyle = newValue }
    }
    open override var locale: Locale! {
        get { super.locale }
        set { plain(); super.locale = newValue }
    }
    open override var positiveFormat: String! {
        get { super.positiveFormat }
        set { isPatterned = false; isSaid = false; super.positiveFormat = newValue }
    }

    private func plain() {
        guard isPatterned else { return }
        isPatterned = false
        super.positiveFormat = nil
    }

    private func pattern() {
        guard isSaid, !isPatterned, !usesSignificantDigits, [.decimal, .currency, .currencyISOCode, .currencyPlural, .currencyAccounting, .percent].contains(numberStyle),
              let pattern = super.positiveFormat else { return }
        let least = super.minimumFractionDigits, most = max(least, min(super.maximumFractionDigits, 20))
        let decimals = String(repeating: "0", count: least) + String(repeating: "#", count: most - least)
        // The first number of the pattern: its whole part, then its decimals.
        guard let whole = pattern.range(of: "[#,0]*0", options: .regularExpression) else { return }
        let rest = pattern[whole.upperBound...], after = rest.hasPrefix(".") ? rest.dropFirst().drop { "0#".contains($0) } : rest
        let wanted = "\(pattern[..<whole.upperBound])\(decimals.isEmpty ? "" : ".\(decimals)")\(after)"
        guard wanted != pattern else { return }
        super.positiveFormat = wanted
        isPatterned = true
    }

    open override func string(from number: NSNumber) -> String? { pattern(); return super.string(from: number) }
    open override func string(for obj: Any?) -> String? { pattern(); return super.string(for: obj) }
}
