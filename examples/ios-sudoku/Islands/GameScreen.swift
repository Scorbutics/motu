// motu's, not the app's: the game region's ROOT and the host that composes it. GameView
// (upstream/SudoSudoku/Views/GameView.swift) puts BoardView over ControlPanelView, both on one SudokuGame, and
// takes no views from its caller; the region needs its two places as places. GameScreen is GameView's
// arrangement of them (its header and overlays left out), and GameHost is what GameView does with them: the
// game the control panel plays is the game the board shows. Nothing here draws anything the app does not.
import SwiftUI
@testable import SudoSudoku

/// GameView's ARRANGEMENT only: the board, then the control panel, on the app's TerminalBackground.
struct GameScreen<Board: View, Controls: View>: View {
    @ViewBuilder var board: () -> Board
    @ViewBuilder var controls: () -> Controls

    init(@ViewBuilder board: @escaping () -> Board, @ViewBuilder controls: @escaping () -> Controls) {
        self.board = board
        self.controls = controls
    }

    var body: some View {
        ZStack {
            TerminalBackground()
            VStack(spacing: 10) {
                Spacer()
                board()
                Spacer()
                controls().padding(.bottom)
            }
        }
    }
}

/// The game screen as GameView runs it, for one saved game: what the control panel plays, the board shows.
struct GameHost: View {
    let record: GameRecord
    var selectedCell: Int? = nil
    @State private var play: GameRecord? = nil

    var body: some View {
        GameScreen {
            Board(record: record, selectedCell: selectedCell, play: play)
        } controls: {
            ControlPanel(record: record, selectedCell: selectedCell, onPlay: { play = $0 })
        }
    }
}
