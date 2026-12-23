// StoreKit's streams, which end at once: there are no purchases here.
extension Transaction.Transactions.AsyncIterator: AsyncIteratorProtocol {}
extension Transaction.Transactions: AsyncSequence {}
