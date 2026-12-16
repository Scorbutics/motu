// motu-ios-registry: writes the lagoon host's registry from the app's sources.
//
//   motu-ios-registry --module SettleKit=../../Sources/SettleKit [--module …] \
//                     --target SettleKit.BalanceList [--target …] [--root SettleKit.BalancesScreen …] \
//                     --out Registry.generated.swift
//
// --targets-from <file> reads them one per line instead (`root <target>` for a root). Exits 1 when a target cannot be mounted
// (a typo in a target, a generic view, a closure that returns a value): the message says which and why.
import Foundation
import MotuRegistryCore

var modules: [String: String] = [:]
var targets: [String] = []
var roots: [String] = []
var out: String?
var args = Array(CommandLine.arguments.dropFirst())
while !args.isEmpty {
    let flag = args.removeFirst()
    guard let value = args.first else { fail("\(flag) needs a value", code: 2) }
    args.removeFirst()
    switch flag {
    case "--module":
        let parts = value.split(separator: "=", maxSplits: 1).map(String.init)
        guard parts.count == 2 else { fail("--module takes <Module>=<directory>", code: 2) }
        modules[parts[0]] = parts[1]
    case "--target": targets.append(value)
    case "--root": roots.append(value)
    case "--targets-from":
        guard let text = try? String(contentsOfFile: value, encoding: .utf8) else { fail("cannot read \(value)", code: 2) }
        for line in text.split(whereSeparator: \.isNewline).map({ $0.trimmingCharacters(in: .whitespaces) }) where !line.isEmpty {
            if line.hasPrefix("root ") { roots.append(String(line.dropFirst(5)).trimmingCharacters(in: .whitespaces)) } else { targets.append(line) }
        }
    case "--out": out = value
    default: fail("unknown option \(flag)", code: 2)
    }
}

var sources: [String: [String]] = [:]
for (module, dir) in modules {
    guard let walker = FileManager.default.enumerator(atPath: dir) else { fail("no such directory: \(dir)", code: 2) }
    for case let file as String in walker where file.hasSuffix(".swift") {
        if let text = try? String(contentsOfFile: "\(dir)/\(file)", encoding: .utf8) { sources[module, default: []].append(text) }
    }
}

do {
    let code = try generate(targets: targets, roots: roots, sources: sources)
    if let out {
        try code.write(toFile: out, atomically: true, encoding: .utf8)
        print("motu-ios-registry: \(Set(targets).count) island(s), \(Set(roots).count) root(s) → \(out)")
    } else {
        print(code, terminator: "")
    }
} catch {
    fail("\(error)", code: 1)
}

func fail(_ message: String, code: Int32) -> Never {
    FileHandle.standardError.write(Data("motu-ios-registry: \(message)\n".utf8))
    exit(code)
}
