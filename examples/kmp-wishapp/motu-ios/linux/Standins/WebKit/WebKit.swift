// A web view that keeps its place and draws no page (../README.md).
import Foundation
@_exported import UIKit
#if canImport(FoundationNetworking)
@_exported import FoundationNetworking // URLRequest, which iOS's Foundation has itself
#endif

open class WKWebView: UIView {
    public private(set) var url: URL?
    public func load(_ request: URLRequest) { url = request.url }
}
