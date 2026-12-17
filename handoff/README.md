# handoff/

What the oracle side hands the implementation side (GOAL.md: "Hand-offs go through `handoff/`"):
case descriptions, oracle bundle extracts, diffs, shrunk failing cases. The implementation side changes
the engine using only these files and public documentation; it never runs or inspects real SwiftUI.

Never here: anything from the held-out set (oracle/coverage/held-out.json: ios-hello). A fix is kept
only if the held-out pass rate does not drop.

- `engine-gaps.md`: APIs the engine stops on, so no case can reach them yet.
- `cases/<case>.md`: a failing stage-3 case: the view, what the oracle measured, what the engine laid out.
