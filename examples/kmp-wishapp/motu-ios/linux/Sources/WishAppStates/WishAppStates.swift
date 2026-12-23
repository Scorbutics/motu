import KMPNativeCoroutinesCore
import shared

/// The states the lagoon can start WishApp in besides a fresh install (../../../src/screens/screens.ts names
/// them), each written through the app's own repository: the screens read it back as they do a person's.
public let wishAppStates: [String: @MainActor () -> Void] = [
    "sample-wishes": {
        Task {
            do { try await sampleWishes() } catch { print("WishApp's sample wishes were not all stored: \(error)") }
        }
    },
]

/// The app's own English sample (SampleDataGenerator), labelled as on the author's screenshots of the iOS app
/// (upstream's README): the sample itself has no labels on its wishes.
private let labels = [
    "Macbook Pro 14″": ["Technics"],
    "Garmin Forerunner 955": ["Birthday"],
    "Robotic Vacuum": ["Birthday", "Technics"],
    "Scarf": ["Birthday"],
]

private func sampleWishes() async throws {
    let repository = WishAppSdkDiHelper().wishAppSdk.getDatabaseRepository()
    // On Linux an app launched again finds the data of the launch before it.
    var old: [String] = []
    for completed in [false, true] {
        old += try await result(repository.getAllWishes(isCompleted: completed)).map(\.id)
    }
    _ = try await result(repository.deleteWishesByIds(ids: old))
    _ = try await result(repository.deleteTagsByIds(ids: result(repository.getAllTags()).map(\.id)))

    var tags: [String: String] = [:]
    for title in Set(labels.values.joined()).sorted() {
        tags[title] = try await result(repository.insertTag(title: title))
    }
    // The last one made is first in the list.
    for wish in SampleDataGenerator.shared.createEnWishes().reversed() {
        _ = try await result(repository.createWish(newWish: NewWish(
            title: wish.title, comment: wish.comment, links: wish.links,
            tagIds: labels[wish.title, default: []].compactMap { tags[$0] }, images: []
        )))
    }
}

/// What one of the Kotlin's `suspend` functions answers.
private func result<Value>(_ call: @escaping NativeSuspend<Value, Error, KotlinUnit>) async throws -> Value {
    try await withCheckedThrowingContinuation { next in
        _ = call({ value, unit in next.resume(returning: value); return unit },
                 { error, unit in next.resume(throwing: error); return unit },
                 { error, unit in next.resume(throwing: error); return unit })
    }
}
