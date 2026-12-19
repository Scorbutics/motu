// The app's own GAME RECORDS, as its tests build them (upstream/SudoSudokuTests): every fixture there loads
// a GameRecord into a SudokuGame, the way the archive opens a saved game. Evidence takes its boards from
// here, in the field names of the app's Codable GameRecord (upstream/SudoSudoku/Models/GameRecord.swift).

/** `struct GameRecord: Codable`, as JSONDecoder reads it (dates: seconds since 2001-01-01). */
export interface GameRecord {
  id: string;
  startTime: number;
  lastPlayedTime: number;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD' | 'MASTER';
  difficultyIndex: number;
  initialBoard: number[];
  solution: number[];
  playerBoard: number[];
  playerNotes: number[][] | null;
  isSolved: boolean;
  ratingChange: number | null;
  isArchived?: boolean;
  isFavorite?: boolean;
  undoCount?: number;
  playDuration?: number;
}

/** The one solved grid every test fixture uses: `(row * 3 + row / 3 + col) % 9 + 1`. */
export const solution: number[] = Array.from({ length: 81 }, (_, index) => {
  const row = Math.floor(index / 9);
  const col = index % 9;
  return ((row * 3 + Math.floor(row / 3) + col) % 9) + 1;
});

const empty = (): number[] => Array.from({ length: 81 }, () => 0);
const noNotes = (): number[][] => Array.from({ length: 81 }, () => []);

// The tests stamp records with Date(); a lagoon state must draw the same frame every time, so one fixed
// date stands for "now" (the day the app's project was created, 2025-12-05 09:30 UTC).
const now = 786619800;

function record(fields: Partial<GameRecord> & Pick<GameRecord, 'id'>): GameRecord {
  return {
    startTime: now,
    lastPlayedTime: now,
    difficulty: 'EASY',
    difficultyIndex: 10,
    initialBoard: empty(),
    solution,
    playerBoard: empty(),
    playerNotes: noNotes(),
    isSolved: false,
    ratingChange: null,
    ...fields,
  };
}

/** SolvedRecordImmutabilityTests / PlayClockTests `makeRecord(emptyIndices:solved:playDuration:)`: the solved
 *  grid with `emptyIndices` left for the player, filled in when solved. */
export function fromSolution(id: string, emptyIndices: number[], solved: boolean, playDuration = 0): GameRecord {
  const initialBoard = [...solution];
  for (const i of emptyIndices) initialBoard[i] = 0;
  const playerBoard = empty();
  if (solved) for (const i of emptyIndices) playerBoard[i] = solution[i];
  return record({ id, initialBoard, playerBoard, isSolved: solved, ratingChange: solved ? 10 : null, playDuration });
}

/** ConflictFeedbackTests / DigitAvailabilityTests `makeGame(givens:playerValues:)`: an almost empty board. */
export function sparse(id: string, givens: Record<number, number>, playerValues: Record<number, number> = {}): GameRecord {
  const initialBoard = empty();
  for (const [i, v] of Object.entries(givens)) initialBoard[Number(i)] = v;
  const playerBoard = empty();
  for (const [i, v] of Object.entries(playerValues)) playerBoard[Number(i)] = v;
  return record({ id, initialBoard, playerBoard });
}

/** AutoClearNotesTests `makeGame(notes:)`: pencil notes on an empty board. */
export function withNotes(id: string, notes: Record<number, number[]>): GameRecord {
  const playerNotes = noNotes();
  for (const [i, v] of Object.entries(notes)) playerNotes[Number(i)] = v;
  return record({ id, playerNotes });
}

/** SolvedRecordImmutabilityTests: a record solved in 300 s, one cell left to the player. */
export const solvedIn300 = fromSolution('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A01', [0], true, 300);
/** PlayClockTests: two cells left, 300 s played (in progress). */
export const twoLeft = fromSolution('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A02', [0, 1], false, 300);
/** ConflictFeedbackTests: a 5 given at index 1, and the player's 5 beside it at index 0 (a conflict). */
export const conflict = sparse('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A03', { 1: 5 }, { 0: 5 });
/** DigitAvailabilityTests `eightFives()`: eight player-placed 5s, index 40 still free. */
export const eightFives = sparse('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A04', {}, { 0: 5, 10: 5, 20: 5, 30: 5, 41: 5, 50: 5, 60: 5, 70: 5 });
/** AutoClearNotesTests: notes on a row peer, a column peer, a box peer and an unrelated cell of index 0. */
export const notes = withNotes('6B1C9E2A-0D4F-4E8B-9A57-2F3C1D0E5A05', { 1: [5, 3], 9: [5], 10: [5], 80: [5] });
