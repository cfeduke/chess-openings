import type { SoundCue } from '../audio/voices.ts';
import type { BoardView } from '../board/board-view.ts';
import type { Orientation } from '../board/geometry.ts';
import type { Color, Square } from '../chess/board.ts';
import type { TimelineMove } from '../chess/timeline.ts';
import type { Player } from '../playback/player.ts';

/**
 * What the board does to help in each round: marks the piece to move and stands a ghost of it
 * where it is to go; marks the piece only; nothing. There are as many rounds as kinds of help.
 */
const HELP = ['ghost', 'piece', 'none'] as const;
export type Help = (typeof HELP)[number];

/** How many times the opening is played through. */
export const ROUNDS = HELP.length;

/** How long the other side takes to reply. */
const REPLY_MS = 650;
/** How long the last move of a round is left to land before the chime. */
const LANDING_MS = 350;
/** How long the finished line is left on the board before the pieces are set up again. */
const BETWEEN_ROUNDS_MS = 1500;

export type PracticeSnapshot =
  | {
      playing: false;
      /** Every round was played through, and nothing has been started or chosen since. */
      completed: boolean;
    }
  | {
      playing: true;
      /** The side the visitor plays. */
      color: Color;
      /** The round being played, from 1. */
      round: number;
      help: Help;
      /** Whose move it is: the visitor's, the other side's, or nobody's — the round is over. */
      turn: 'yours' | 'theirs' | 'over';
      /** The visitor's last try at the move now asked for was not it. */
      missed: boolean;
    };

/**
 * The visitor plays the line themselves: one side is theirs and the other is played for them,
 * for `ROUNDS` rounds with less help in each. A move that is not the line's is refused.
 */
export interface Practice {
  readonly snapshot: PracticeSnapshot;
  /** Calls `listener` whenever the snapshot changes. Returns a function that stops it. */
  subscribe(listener: (snapshot: PracticeSnapshot) => void): () => void;
  /**
   * Hands the board to the visitor, to play the line that is loaded as `color`, from the first
   * round. Does nothing if `color` has no move in the line.
   */
  start(color: Color): void;
  /** Gives the board back, if the visitor has it, and forgets that the rounds were played. */
  cancel(): void;
}

interface PracticeOptions {
  /** The player of the line, which makes the moves and is otherwise kept still. */
  player: Pick<Player, 'snapshot' | 'pause' | 'seek' | 'stepForward'>;
  board: Pick<
    BoardView,
    | 'orientation'
    | 'setOrientation'
    | 'highlight'
    | 'showGhost'
    | 'clearAnnotations'
    | 'shake'
    | 'setInteraction'
  >;
  sound?: (cue: SoundCue) => void;
}

/** Whether `color` has a move to make in a line of `moves`. */
export function canPlay(moves: readonly Pick<TimelineMove, 'piece'>[], color: Color): boolean {
  return moves.some(({ piece }) => piece.color === color);
}

const IDLE: PracticeSnapshot = { playing: false, completed: false };

export function createPractice({ player, board, sound = () => {} }: PracticeOptions): Practice {
  let state: PracticeSnapshot = IDLE;
  /** Which way the board faced before it was turned to the visitor's side. */
  let facing: Orientation | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const listeners = new Set<(snapshot: PracticeSnapshot) => void>();
  const become = (next: PracticeSnapshot) => {
    state = next;
    for (const listener of listeners) listener(state);
  };

  const wait = (ms: number, then: () => void) => {
    clearTimeout(timer);
    timer = setTimeout(then, ms);
  };

  /** Takes the board from the visitor and leaves it as it was found, the position apart. */
  const release = () => {
    clearTimeout(timer);
    board.setInteraction(null);
    board.clearAnnotations();
    if (facing) board.setOrientation(facing);
    facing = undefined;
  };

  /** Whether putting the piece on `from` down on `to` makes `move`. */
  const makes = (move: TimelineMove, from: Square, to: Square) =>
    // Castling is the king's move, or the king put on the rook it castles with.
    from === move.from && (to === move.to || to === move.castle?.from);

  /** Judges a move the visitor has made on the board, and makes it if it is the line's. */
  const attempt = (from: Square, to: Square): boolean => {
    if (!state.playing || state.turn !== 'yours') return false;
    const { moves, ply } = player.snapshot;
    const move = moves[ply];
    if (!move || !makes(move, from, to)) {
      sound('wrong');
      board.shake();
      if (!state.missed) become({ ...state, missed: true });
      return false;
    }
    play();
    return true;
  };

  /** Makes the move of the line that is due, and asks for the one after it. */
  const play = () => {
    player.stepForward();
    next();
  };

  /** Asks for the move that is now due: of the visitor, of the other side, or of nobody. */
  const next = () => {
    if (!state.playing) return;
    const { moves, ply } = player.snapshot;
    const move = moves[ply];

    if (!move) {
      board.setInteraction(null);
      become({ ...state, turn: 'over', missed: false });
      wait(LANDING_MS, endRound);
    } else if (move.piece.color === state.color) {
      if (state.help !== 'none') board.highlight(move.from);
      if (state.help === 'ghost') {
        board.showGhost({ ...move.piece, type: move.promotion ?? move.piece.type }, move.to);
      }
      board.setInteraction({ color: state.color, attempt });
      become({ ...state, turn: 'yours', missed: false });
    } else {
      board.setInteraction(null);
      become({ ...state, turn: 'theirs', missed: false });
      wait(REPLY_MS, play);
    }
  };

  const endRound = () => {
    if (!state.playing) return;
    sound('complete');
    if (state.round === ROUNDS) {
      release();
      become({ playing: false, completed: true });
      return;
    }
    const { color, round } = state;
    wait(BETWEEN_ROUNDS_MS, () => begin(color, round + 1));
  };

  /** Sets the pieces up and starts round `round`. */
  const begin = (color: Color, round: number) => {
    player.seek(0);
    state = {
      playing: true,
      color,
      round,
      help: HELP[round - 1] ?? 'none',
      turn: 'theirs',
      missed: false,
    };
    next();
  };

  return {
    get snapshot() {
      return state;
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start(color) {
      if (!canPlay(player.snapshot.moves, color)) return;
      clearTimeout(timer);
      player.pause();
      facing ??= board.orientation;
      board.setOrientation(color === 'w' ? 'white' : 'black');
      begin(color, 1);
    },

    cancel() {
      if (state.playing) release();
      if (state !== IDLE) become(IDLE);
    },
  };
}
