// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
import AppleAdditions
import Foundation
import SwiftUI
extension PurchaseIntent.PurchaseIntents.AsyncIterator: AsyncIteratorProtocol {}
extension Message.Messages.AsyncIterator: AsyncIteratorProtocol {}
extension Storefront.Storefronts.AsyncIterator: AsyncIteratorProtocol {}
extension Product.SubscriptionInfo.Status.Statuses.AsyncIterator: AsyncIteratorProtocol {}
extension PurchaseIntent.PurchaseIntents: AsyncSequence {}
extension Message.Messages: AsyncSequence {}
extension Storefront.Storefronts: AsyncSequence {}
extension Product.SubscriptionInfo.Status.Statuses: AsyncSequence {}
extension SKANError: NSErrorBridged {}
extension SKError: NSErrorBridged {}
extension AutomaticProductPlaceholderIcon: View {}
extension AutomaticSubscriptionOptionGroupLabel: View {}
extension AutomaticSubscriptionStoreMarketingContent: View {}
extension AutomaticSubscriptionStorePickerOptionLabel: View {}
extension ProductViewStyleConfiguration.Icon: View {}
extension SubscriptionStoreButton: View {}
extension SubscriptionStoreControlStyleConfiguration.Icon: View {}
extension SubscriptionStoreControlStyleConfiguration.Section.Header: View {}
extension SubscriptionStoreControlStyleConfiguration.Section.Footer: View {}
