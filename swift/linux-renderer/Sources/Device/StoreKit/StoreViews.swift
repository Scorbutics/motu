// StoreKit's own shop views, on a device whose store has nothing to sell: each shows that, and never a price. Their
// words and shapes are this file's, not measured against iOS: a frame with one of these is not evidence of a match.
import Foundation
public import SwiftUI

private struct NothingToSell: View {
    var title: String
    var text: String
    var body: some View { ContentUnavailableView(title, systemImage: "cart", description: Text(text)) }
}

public struct ProductView<Icon: View, PlaceholderIcon: View>: View {
    var product: Product?
    var icon: Icon

    public var body: some View {
        HStack(spacing: 12) {
            icon
            VStack(alignment: .leading) {
                Text(product?.displayName ?? "Product Unavailable").font(.headline)
                if let product { Text(product.description).font(.subheadline).foregroundStyle(.secondary) }
            }
            Spacer(minLength: 0)
            if let product { Button(product.displayPrice) {}.buttonStyle(.bordered) }
        }
    }
}
extension ProductView where Icon == EmptyView, PlaceholderIcon == EmptyView {
    public init(id: Product.ID, prefersPromotionalIcon: Bool = false) { self.init(product: nil, icon: EmptyView()) }
    public init(_ product: Product, prefersPromotionalIcon: Bool = false) { self.init(product: product, icon: EmptyView()) }
}
extension ProductView where PlaceholderIcon == EmptyView {
    public init(id: Product.ID, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: () -> Icon) { self.init(product: nil, icon: icon()) }
    public init(_ product: Product, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: () -> Icon) { self.init(product: product, icon: icon()) }
}
extension ProductView {
    public init(id: Product.ID, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: () -> Icon, @ViewBuilder placeholderIcon: () -> PlaceholderIcon) { self.init(product: nil, icon: icon()) }
}

extension ProductView where Icon == ProductViewStyleConfiguration.Icon, PlaceholderIcon == EmptyView {
    public init(_ configuration: ProductViewStyleConfiguration) { self.init(product: configuration.product, icon: configuration.icon) }
}

public struct StoreView<Icon: View, PlaceholderIcon: View>: View {
    public var body: some View { NothingToSell(title: "Store Unavailable", text: "No products are available in the current storefront.") }
}
extension StoreView where Icon == EmptyView, PlaceholderIcon == EmptyView {
    public init(ids: some Collection<Product.ID>, prefersPromotionalIcon: Bool = false) {}
    public init(products: some Collection<Product>, prefersPromotionalIcon: Bool = false) {}
}
extension StoreView where PlaceholderIcon == EmptyView {
    public init(ids: some Collection<Product.ID>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon) {}
    public init(products: some Collection<Product>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon) {}
}
extension StoreView {
    public init(ids: some Collection<Product.ID>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon, @ViewBuilder placeholderIcon: () -> PlaceholderIcon) {}
    public init(products: some Collection<Product>, prefersPromotionalIcon: Bool = false, @ViewBuilder icon: @escaping (Product) -> Icon, @ViewBuilder placeholderIcon: () -> PlaceholderIcon) {}
}

public struct SubscriptionStoreView<Content: View>: View {
    var marketing: Content

    public var body: some View {
        VStack {
            marketing
            NothingToSell(title: "Subscription Unavailable", text: "The subscription is unavailable in the current storefront.")
        }
    }
}
extension SubscriptionStoreView where Content == AutomaticSubscriptionStoreMarketingContent {
    public init(groupID: String, visibleRelationships: Product.SubscriptionRelationship = .all) { marketing = AutomaticSubscriptionStoreMarketingContent() }
    public init(productIDs: some Collection<Product.ID>) { marketing = AutomaticSubscriptionStoreMarketingContent() }
    public init(subscriptions: some Collection<Product>) { marketing = AutomaticSubscriptionStoreMarketingContent() }
}
extension SubscriptionStoreView {
    public init(groupID: String, visibleRelationships: Product.SubscriptionRelationship = .all, @ViewBuilder marketingContent: () -> Content) { marketing = marketingContent() }
    public init(productIDs: some Collection<Product.ID>, @ViewBuilder marketingContent: () -> Content) { marketing = marketingContent() }
    public init(subscriptions: some Collection<Product>, @ViewBuilder marketingContent: () -> Content) { marketing = marketingContent() }
}

public struct AutomaticProductViewStyle: ProductViewStyle { public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
public struct CompactProductViewStyle: ProductViewStyle { public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
public struct RegularProductViewStyle: ProductViewStyle { public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
public struct LargeProductViewStyle: ProductViewStyle { public init() {}; public func makeBody(configuration: Configuration) -> some View { EmptyView() } }
extension ProductViewStyle where Self == AutomaticProductViewStyle { @MainActor public static var automatic: AutomaticProductViewStyle { AutomaticProductViewStyle() } }
extension ProductViewStyle where Self == CompactProductViewStyle { @MainActor public static var compact: CompactProductViewStyle { CompactProductViewStyle() } }
extension ProductViewStyle where Self == RegularProductViewStyle { @MainActor public static var regular: RegularProductViewStyle { RegularProductViewStyle() } }
extension ProductViewStyle where Self == LargeProductViewStyle { @MainActor public static var large: LargeProductViewStyle { LargeProductViewStyle() } }
