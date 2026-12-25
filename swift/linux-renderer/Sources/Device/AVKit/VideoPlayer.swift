import AVFoundation
import SwiftUI

/// A video's place: black, as iOS draws a player before its first frame. No video is decoded here.
@MainActor @preconcurrency public struct VideoPlayer<VideoOverlay: View>: View {
    let player: AVPlayer?
    let overlay: VideoOverlay
    public init(player: AVPlayer?, @ViewBuilder videoOverlay: () -> VideoOverlay) { self.player = player; overlay = videoOverlay() }
    public var body: some View {
        Color.black.overlay { overlay }
    }
}
extension VideoPlayer where VideoOverlay == EmptyView { public init(player: AVPlayer?) { self.init(player: player) { EmptyView() } } }
extension VideoPlayer: Sendable {}
