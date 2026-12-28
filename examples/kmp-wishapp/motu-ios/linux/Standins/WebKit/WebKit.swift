// A web view that keeps its place and draws no page (../README.md).
import Foundation
@_exported import UIKit
#if canImport(FoundationNetworking)
@_exported import FoundationNetworking // URLRequest, which iOS's Foundation has itself
#elseif os(WASI)
/// What Foundation has nowhere on WebAssembly, as far as a web view needs it.
public struct URLRequest {
    public var url: URL?
    public init(url: URL) { self.url = url }
}
#endif

open class WKWebView: UIView {
    public private(set) var url: URL?
    public func load(_ request: URLRequest) { url = request.url }
}
