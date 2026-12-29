// What the interface says a type is, and the generated file leaves out: streams (each ends at once), views (empty ones), and errors that are NSError's.
extension TranslationSession.BatchResponse.AsyncIterator: AsyncIteratorProtocol {}
extension TranslationSession.BatchResponse: AsyncSequence {}
