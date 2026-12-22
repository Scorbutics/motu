#if os(WASI)
import MotuProtocol

/// A reply as JSON, written directly: a frame's reply is a few words and numbers, and JSONSerialization
/// took as long over them as a tenth of the frame. Types are matched exactly (a value in Foundation's own
/// boxes, or any other, is left to `Nrp.text`).
enum FlatJSON {
    static func text(_ message: Nrp.Message) -> String {
        var out = ""
        return write(message, to: &out) ? out : Nrp.text(message)
    }

    private static func write(_ object: [String: Any], to out: inout String) -> Bool {
        var separator = "{"
        for (key, value) in object {
            out += separator
            separator = ","
            write(key, to: &out)
            out += ":"
            guard write(value, to: &out) else { return false }
        }
        out += object.isEmpty ? "{}" : "}"
        return true
    }

    private static func write(_ value: Any, to out: inout String) -> Bool {
        let type = type(of: value)
        if type == String.self {
            write(value as! String, to: &out)
        } else if type == Int.self {
            out += String(value as! Int)
        } else if type == Bool.self {
            out += value as! Bool ? "true" : "false"
        } else if type == Double.self {
            let number = value as! Double
            guard number.isFinite else { return false }
            out += String(number)
        } else {
            return false
        }
        return true
    }

    private static func write(_ string: String, to out: inout String) {
        out += "\""
        if string.utf8.allSatisfy({ $0 >= 0x20 && $0 != 0x22 && $0 != 0x5C }) {
            out += string
        } else {
            for scalar in string.unicodeScalars {
                switch scalar {
                case "\"": out += "\\\""
                case "\\": out += "\\\\"
                case _ where scalar.value < 0x20:
                    let hex = String(scalar.value, radix: 16)
                    out += "\\u" + String(repeating: "0", count: 4 - hex.count) + hex
                default: out.unicodeScalars.append(scalar)
                }
            }
        }
        out += "\""
    }
}
#endif
