// What the generated file leaves out of Intents: the objects a custom intent's classes derive from.
import AppleStubs
import Foundation

public protocol INSpeakable: AnyObject {
    var spokenPhrase: String { get }
    var pronunciationHint: String? { get }
    var identifier: String? { get }
}

open class INSpeakableString: NSObject, INSpeakable {
    public let vocabularyIdentifier: String, spokenPhrase: String, pronunciationHint: String?
    public var identifier: String? { vocabularyIdentifier }
    public init(vocabularyIdentifier: String, spokenPhrase: String, pronunciationHint: String?) {
        self.vocabularyIdentifier = vocabularyIdentifier; self.spokenPhrase = spokenPhrase; self.pronunciationHint = pronunciationHint
    }
    public convenience init(spokenPhrase: String) { self.init(vocabularyIdentifier: "", spokenPhrase: spokenPhrase, pronunciationHint: nil) }
}

open class INObject: NSObject, INSpeakable, @unchecked Sendable {
    public let identifier: String?, displayString: String, pronunciationHint: String?
    open var subtitleString: String?
    open var alternativeSpeakableMatches: [INSpeakableString]?
    public var spokenPhrase: String { displayString }
    public init(identifier: String?, display displayString: String, pronunciationHint: String? = nil) {
        self.identifier = identifier; self.displayString = displayString; self.pronunciationHint = pronunciationHint
    }
    public convenience init(identifier: String?, display displayString: String, subtitle: String?, image: INImage?) {
        self.init(identifier: identifier, display: displayString); subtitleString = subtitle
    }
}
