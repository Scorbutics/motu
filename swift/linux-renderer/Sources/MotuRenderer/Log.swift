import Foundation

enum Log {
    /// One line on stdout, which run-renderer.sh and `motu renderer` read (MOTU_RENDERER_READY).
    static func say(_ line: String) {
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }

    static func err(_ line: String) {
        FileHandle.standardError.write(Data((line + "\n").utf8))
    }
}
