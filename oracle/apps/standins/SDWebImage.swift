// SDWebImage (MIT), whose loader is Objective-C: the names its SwiftUI half is asked by, as its public documentation gives them.
// Pictures come by the engine's AsyncImage, and only Foundation's cache keeps them.
import Foundation
import UIKit

public struct SDWebImageOptions: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let retryFailed = Self(rawValue: 1), lowPriority = Self(rawValue: 2), progressiveLoad = Self(rawValue: 4), refreshCached = Self(rawValue: 8), continueInBackground = Self(rawValue: 16), handleCookies = Self(rawValue: 32), allowInvalidSSLCertificates = Self(rawValue: 64)
    public static let highPriority = Self(rawValue: 128), delayPlaceholder = Self(rawValue: 256), transformAnimatedImage = Self(rawValue: 512), avoidAutoSetImage = Self(rawValue: 1024), scaleDownLargeImages = Self(rawValue: 2048), fromCacheOnly = Self(rawValue: 65536), fromLoaderOnly = Self(rawValue: 131072), forceTransition = Self(rawValue: 262144), delayFailPlaceholder = Self(rawValue: 1 << 20), decodeFirstFrameOnly = Self(rawValue: 1 << 21), queryMemoryData = Self(rawValue: 1 << 22)
}
public struct SDWebImageContextOption: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let imageThumbnailPixelSize = Self(rawValue: "imageThumbnailPixelSize"), imagePreserveAspectRatio = Self(rawValue: "imagePreserveAspectRatio"), imageTransformer = Self(rawValue: "imageTransformer"), storeCacheType = Self(rawValue: "storeCacheType"), imageScaleFactor = Self(rawValue: "imageScaleFactor"), downloadRequestModifier = Self(rawValue: "downloadRequestModifier"), customManager = Self(rawValue: "customManager"), imageCache = Self(rawValue: "imageCache")
}
public enum SDImageCacheType: Int, Sendable { case none, disk, memory, all }
public final class SDImageCacheConfig: NSObject, @unchecked Sendable { public var maxDiskAge: TimeInterval = 604_800, maxDiskSize: UInt = 0, maxMemoryCost: UInt = 0, maxMemoryCount: UInt = 0, shouldCacheImagesInMemory = true, shouldUseWeakMemoryCache = false }
public final class SDImageCache: NSObject, @unchecked Sendable {
    public static let shared = SDImageCache()
    public let config = SDImageCacheConfig()
    public func clearMemory() { URLCache.shared.removeAllCachedResponses() }
    public func clearDisk(onCompletion done: (() -> Void)? = nil) { URLCache.shared.removeAllCachedResponses(); done?() }
    public func clear(with type: SDImageCacheType, completion: (() -> Void)? = nil) { clearDisk(onCompletion: completion) }
    public func totalDiskSize() -> UInt { UInt(URLCache.shared.currentDiskUsage) }
    public func totalDiskCount() -> UInt { 0 }
    public func deleteOldFiles(completionBlock done: (() -> Void)? = nil) { done?() }
    public func imageFromCache(forKey key: String?) -> UIImage? { nil }
}
public final class SDWebImageDownloader: NSObject, @unchecked Sendable {
    public static let shared = SDWebImageDownloader()
    public func setValue(_ value: String?, forHTTPHeaderField field: String?) {}
}
public final class SDWebImageManager: NSObject, @unchecked Sendable {
    public static let shared = SDWebImageManager()
    public func cacheKey(for url: URL?) -> String? { url?.absoluteString }
    public func loadImage(with url: URL?, options: SDWebImageOptions = [], progress: ((Int, Int, URL?) -> Void)?, completed: @escaping (UIImage?, Data?, Error?, SDImageCacheType, Bool, URL?) -> Void) {
        guard let url else { completed(nil, nil, URLError(.badURL), .none, true, nil); return }
        URLSession.shared.dataTask(with: url) { data, _, error in DispatchQueue.main.async { completed(data.flatMap(UIImage.init(data:)), data, error, .none, true, url) } }.resume()
    }
}
public final class SDWebImagePrefetcher: NSObject, @unchecked Sendable { public static let shared = SDWebImagePrefetcher(); public func prefetchURLs(_ urls: [URL]?) {} }
/// The engine reads what pictures it reads: a coder adds none.
public protocol SDImageCoder: AnyObject {}
public final class SDImageCodersManager: NSObject, @unchecked Sendable { public static let shared = SDImageCodersManager(); public func addCoder(_ coder: any SDImageCoder) {} }
