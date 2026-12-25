// SDWebImageSwiftUI (MIT) by its public documentation (SDWebImage.swift says why): its views, over AsyncImage.
@_exported import SDWebImage
import SwiftUI
import UIKit

public enum WebImagePhase {
    case empty, success(Image), failure(Error)
    public var image: Image? { if case let .success(i) = self { i } else { nil } }
    public var error: Error? { if case let .failure(e) = self { e } else { nil } }
}
/// What is seen while a picture comes.
public struct Indicator<T: View> {
    let content: (Binding<Bool>, Binding<Double>) -> T
    public init(@ViewBuilder content: @escaping (Binding<Bool>, Binding<Double>) -> T) { self.content = content }
}
extension Indicator where T == ProgressView<EmptyView, EmptyView> {
    public static var activity: Indicator { Indicator { _, _ in ProgressView() } }
    public static func activity(style: UIActivityIndicatorView.Style) -> Indicator { activity }
    public static var progress: Indicator { activity }
}
extension AnyTransition {
    public static var fade: AnyTransition { fade(duration: 0.25) }
    public static func fade(duration: Double) -> AnyTransition { .opacity.animation(.easeInOut(duration: duration)) }
}

public struct WebImage<Content: View>: View {
    let url: URL?, scale: CGFloat, content: (WebImagePhase) -> Content
    var changes: [(Image) -> Image] = [], waiting: AnyView?, turning: AnyView?, animation: Animation?
    var succeeded: ((UIImage, Data?, SDImageCacheType) -> Void)?, failed: ((Error) -> Void)?

    init(_ url: URL?, _ scale: CGFloat, _ content: @escaping (WebImagePhase) -> Content) { self.url = url; self.scale = scale; self.content = content }
    public init(url: URL?, scale: CGFloat = 1, options: SDWebImageOptions = [], context: [SDWebImageContextOption: Any]? = nil, isAnimating: Binding<Bool> = .constant(true)) where Content == Image { self.init(url, scale) { $0.image ?? Image(uiImage: UIImage()) } }
    public init<I: View, P: View>(url: URL?, scale: CGFloat = 1, options: SDWebImageOptions = [], context: [SDWebImageContextOption: Any]? = nil, isAnimating: Binding<Bool> = .constant(true), @ViewBuilder content: @escaping (Image) -> I, @ViewBuilder placeholder: @escaping () -> P) where Content == _ConditionalContent<I, P> {
        self.init(url, scale) { p in if let i = p.image { ViewBuilder.buildEither(first: content(i)) } else { ViewBuilder.buildEither(second: placeholder()) } }
    }
    public init(url: URL?, scale: CGFloat = 1, options: SDWebImageOptions = [], context: [SDWebImageContextOption: Any]? = nil, isAnimating: Binding<Bool> = .constant(true), transaction: Transaction = Transaction(), @ViewBuilder content: @escaping (WebImagePhase) -> Content) { self.init(url, scale, content) }

    public var body: some View {
        AsyncImage(url: url, scale: scale, transaction: Transaction(animation: animation)) { phase in
            switch phase {
            case let .success(image): content(.success(changes.reduce(image) { $1($0) })).onAppear { succeeded?(UIImage(), nil, .none) }
            case let .failure(error): shown(.failure(error)).onAppear { failed?(error) }
            default: ZStack { shown(.empty); if url != nil { turning } }
            }
        }
    }
    @ViewBuilder private func shown(_ phase: WebImagePhase) -> some View { if let waiting { waiting } else if Content.self == Image.self { Color.clear } else { content(phase) } }
    private func with(_ change: (inout WebImage) -> Void) -> WebImage { var w = self; change(&w); return w }

    public func resizable(capInsets: EdgeInsets = EdgeInsets(), resizingMode: Image.ResizingMode = .stretch) -> WebImage { with { $0.changes.append { $0.resizable(capInsets: capInsets, resizingMode: resizingMode) } } }
    public func renderingMode(_ mode: Image.TemplateRenderingMode?) -> WebImage { with { $0.changes.append { $0.renderingMode(mode) } } }
    public func interpolation(_ i: Image.Interpolation) -> WebImage { with { $0.changes.append { $0.interpolation(i) } } }
    public func antialiased(_ on: Bool) -> WebImage { with { $0.changes.append { $0.antialiased(on) } } }
    public func placeholder<P: View>(@ViewBuilder content: () -> P) -> WebImage { with { $0.waiting = AnyView(content()) } }
    public func placeholder(_ image: Image) -> WebImage { with { w in w.waiting = AnyView(w.changes.reduce(image) { $1($0) }) } }
    public func indicator<T: View>(_ i: Indicator<T>) -> WebImage { with { $0.turning = AnyView(i.content(.constant(true), .constant(0))) } }
    public func indicator<T: View>(@ViewBuilder content: @escaping (Binding<Bool>, Binding<Double>) -> T) -> WebImage { indicator(Indicator(content: content)) }
    public func onSuccess(perform action: @escaping (UIImage, Data?, SDImageCacheType) -> Void) -> WebImage { with { $0.succeeded = action } }
    public func onFailure(perform action: ((Error) -> Void)? = nil) -> WebImage { with { $0.failed = action } }
    public func onProgress(perform action: ((Int, Int) -> Void)? = nil) -> WebImage { self }
    public func retryOnAppear(_ on: Bool) -> WebImage { self }
    public func cancelOnDisappear(_ on: Bool) -> WebImage { self }
    public func purgeable(_ on: Bool) -> WebImage { self }
    public func pausable(_ on: Bool) -> WebImage { self }
    public func customLoopCount(_ n: UInt?) -> WebImage { self }
    public func maxBufferSize(_ n: UInt?) -> WebImage { self }
    public func playbackRate(_ r: Double) -> WebImage { self }
}

/// Its first frame: the engine plays no picture.
public struct AnimatedImage: View {
    private var web: WebImage<Image>?, still: Image?
    public init(url: URL?, options: SDWebImageOptions = [], context: [SDWebImageContextOption: Any]? = nil, isAnimating: Binding<Bool> = .constant(true)) { web = WebImage(url: url, options: options, context: context) }
    public init(name: String, bundle: Bundle? = nil, isAnimating: Binding<Bool> = .constant(true)) { still = Image(name, bundle: bundle) }
    public init(data: Data, scale: CGFloat = 1, isAnimating: Binding<Bool> = .constant(true)) { still = Image(uiImage: UIImage(data: data) ?? UIImage()) }
    public var body: some View { if let web { web } else { still } }
    private func with(_ a: (WebImage<Image>) -> WebImage<Image>, _ b: (Image) -> Image = { $0 }) -> AnimatedImage { var w = self; w.web = web.map(a); w.still = still.map(b); return w }
    public func resizable(capInsets: EdgeInsets = EdgeInsets(), resizingMode: Image.ResizingMode = .stretch) -> AnimatedImage { with({ $0.resizable(capInsets: capInsets, resizingMode: resizingMode) }, { $0.resizable(capInsets: capInsets, resizingMode: resizingMode) }) }
    public func placeholder<P: View>(@ViewBuilder content: () -> P) -> AnimatedImage { with { $0.placeholder(content: content) } }
    public func indicator<T: View>(_ i: Indicator<T>) -> AnimatedImage { with { $0.indicator(i) } }
    public func onSuccess(perform action: @escaping (UIImage, Data?, SDImageCacheType) -> Void) -> AnimatedImage { with { $0.onSuccess(perform: action) } }
    public func onFailure(perform action: @escaping (Error) -> Void) -> AnimatedImage { with { $0.onFailure(perform: action) } }
    public func customLoopCount(_ n: UInt?) -> AnimatedImage { self }
    public func playbackRate(_ r: Double) -> AnimatedImage { self }
}
