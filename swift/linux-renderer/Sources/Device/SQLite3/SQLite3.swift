// The names of SQLite's C interface apps use beside Core Data, for a device whose files hold no database: a
// database does not open (SQLITE_CANTOPEN). A library that stores in SQLite brings its own.
public let SQLITE_OK: Int32 = 0, SQLITE_ERROR: Int32 = 1, SQLITE_BUSY: Int32 = 5, SQLITE_LOCKED: Int32 = 6, SQLITE_MISUSE: Int32 = 21, SQLITE_CANTOPEN: Int32 = 14, SQLITE_ROW: Int32 = 100, SQLITE_DONE: Int32 = 101
public let SQLITE_OPEN_READONLY: Int32 = 1, SQLITE_OPEN_READWRITE: Int32 = 2, SQLITE_OPEN_CREATE: Int32 = 4, SQLITE_OPEN_NOMUTEX: Int32 = 0x8000, SQLITE_OPEN_FULLMUTEX: Int32 = 0x10000
public let SQLITE_INTEGER: Int32 = 1, SQLITE_FLOAT: Int32 = 2, SQLITE_TEXT: Int32 = 3, SQLITE_BLOB: Int32 = 4, SQLITE_NULL: Int32 = 5

public func sqlite3_open_v2(_ filename: UnsafePointer<CChar>!, _ database: UnsafeMutablePointer<OpaquePointer?>!, _ flags: Int32, _ vfs: UnsafePointer<CChar>!) -> Int32 { database?.pointee = nil; return SQLITE_CANTOPEN }
public func sqlite3_open(_ filename: UnsafePointer<CChar>!, _ database: UnsafeMutablePointer<OpaquePointer?>!) -> Int32 { database?.pointee = nil; return SQLITE_CANTOPEN }
@discardableResult public func sqlite3_close(_ database: OpaquePointer!) -> Int32 { SQLITE_OK }
@discardableResult public func sqlite3_close_v2(_ database: OpaquePointer!) -> Int32 { SQLITE_OK }
public func sqlite3_errcode(_ database: OpaquePointer!) -> Int32 { SQLITE_CANTOPEN }
public func sqlite3_errmsg(_ database: OpaquePointer!) -> UnsafePointer<CChar>! { nil }
@discardableResult public func sqlite3_exec(_ database: OpaquePointer!, _ sql: UnsafePointer<CChar>!, _ callback: ((UnsafeMutableRawPointer?, Int32, UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?, UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>?) -> Int32)!, _ context: UnsafeMutableRawPointer!, _ message: UnsafeMutablePointer<UnsafeMutablePointer<CChar>?>!) -> Int32 { SQLITE_MISUSE }
public func sqlite3_prepare_v2(_ database: OpaquePointer!, _ sql: UnsafePointer<CChar>!, _ length: Int32, _ statement: UnsafeMutablePointer<OpaquePointer?>!, _ tail: UnsafeMutablePointer<UnsafePointer<CChar>?>!) -> Int32 { statement?.pointee = nil; return SQLITE_MISUSE }
@discardableResult public func sqlite3_step(_ statement: OpaquePointer!) -> Int32 { SQLITE_MISUSE }
@discardableResult public func sqlite3_finalize(_ statement: OpaquePointer!) -> Int32 { SQLITE_OK }
public func sqlite3_column_int(_ statement: OpaquePointer!, _ column: Int32) -> Int32 { 0 }
public func sqlite3_column_int64(_ statement: OpaquePointer!, _ column: Int32) -> Int64 { 0 }
public func sqlite3_column_double(_ statement: OpaquePointer!, _ column: Int32) -> Double { 0 }
public func sqlite3_column_text(_ statement: OpaquePointer!, _ column: Int32) -> UnsafePointer<UInt8>! { nil }
public func sqlite3_backup_init(_ destination: OpaquePointer!, _ destinationName: UnsafePointer<CChar>!, _ source: OpaquePointer!, _ sourceName: UnsafePointer<CChar>!) -> OpaquePointer! { nil }
@discardableResult public func sqlite3_backup_step(_ backup: OpaquePointer!, _ pages: Int32) -> Int32 { SQLITE_MISUSE }
@discardableResult public func sqlite3_backup_finish(_ backup: OpaquePointer!) -> Int32 { SQLITE_OK }
