import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  EXCHANGE_SPANISH,
  firstMoves,
  ITALIAN_GAME,
  ITALIAN_MOVES as italian,
} from '../../tests/support/lines.ts';
import type { BoardInteraction } from '../board/board-view.ts';
import type { Orientation } from '../board/geometry.ts';
import type { Color } from '../chess/board.ts';
import { buildTimeline } from '../chess/timeline.ts';
import { createPlayer, type SoundCue } from '../playback/player.ts';
import { canPlay, createPractice, type PracticeSnapshot, ROUNDS } from './practice.ts';

/** How long the other side takes to reply, and longer than a round takes to give way to the next. */
const REPLY = 1000;
const BETWEEN_ROUNDS = 3000;

type Line = Parameters<typeof buildTimeline>[0];

/** A practice on a real player, with a board that only records what it is asked. */
function setup(line: Line = ITALIAN_GAME, facing: Orientation = 'white') {
  let interaction: BoardInteraction | null = null;
  let orientation = facing;
  const board = {
    setPosition: vi.fn(),
    highlight: vi.fn(),
    showArrow: vi.fn(),
    clearAnnotations: vi.fn(),
    showGhost: vi.fn(),
    shake: vi.fn(),
    setInteraction: vi.fn((next: BoardInteraction | null) => {
      interaction = next;
    }),
    get orientation() {
      return orientation;
    },
    setOrientation: vi.fn((next: Orientation) => {
      orientation = next;
    }),
  };
  const sounds: SoundCue[] = [];
  const sound = (cue: SoundCue) => sounds.push(cue);
  const player = createPlayer({ board, sound });
  player.load(buildTimeline(line));
  const practice = createPractice({ player, board, sound });
  const seen: PracticeSnapshot[] = [];
  practice.subscribe((snapshot) => seen.push(snapshot));

  /** The visitor puts the piece on `from` down on `to`; says whether the board let it stand. */
  const move = (from: string, to: string) => {
    if (!interaction) throw new Error('the board is not the visitor’s to move on');
    return interaction.attempt(
      from as Parameters<BoardInteraction['attempt']>[0],
      to as Parameters<BoardInteraction['attempt']>[1],
    );
  };
  /** Plays every move of the visitor's in the round, right, letting the other side reply. */
  const playRound = (color: Color) => {
    const moves = player.snapshot.moves;
    if (color === 'b') vi.advanceTimersByTime(REPLY);
    for (let ply = color === 'w' ? 0 : 1; ply < moves.length; ply += 2) {
      const { from, to } = moves[ply] as (typeof moves)[number];
      move(from, to);
      vi.advanceTimersByTime(REPLY);
    }
  };

  return {
    board,
    player,
    practice,
    sounds,
    seen,
    move,
    playRound,
    interaction: () => interaction,
    playing: () => {
      const { snapshot } = practice;
      if (!snapshot.playing) throw new Error('nobody is playing');
      return snapshot;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('before anything is played', () => {
  it('nobody is playing, and nothing has been played through', () => {
    const { practice, board } = setup();

    expect(practice.snapshot).toEqual({ playing: false, completed: false });
    expect(board.setInteraction).not.toHaveBeenCalled();
  });

  it('plays the opening three times', () => {
    expect(ROUNDS).toBe(3);
  });
});

describe('starting as White', () => {
  it('stops the demonstration and sets the pieces up again', () => {
    const { player, practice } = setup();
    player.play();
    vi.advanceTimersByTime(3200);
    expect(player.snapshot.ply).toBe(2);

    practice.start('w');

    expect(player.snapshot.playing).toBe(false);
    expect(player.snapshot.ply).toBe(0);
    vi.advanceTimersByTime(10_000);
    expect(player.snapshot.ply).toBe(0);
  });

  it('is the first round of three, with White to move', () => {
    const { practice, playing } = setup();

    practice.start('w');

    expect(playing()).toEqual({
      playing: true,
      color: 'w',
      round: 1,
      help: 'ghost',
      turn: 'yours',
      missed: false,
    });
  });

  it('lets the visitor pick up the white pieces', () => {
    const { practice, interaction } = setup();

    practice.start('w');

    expect(interaction()?.color).toBe('w');
  });

  it('tells whoever is listening', () => {
    const { practice, seen } = setup();

    practice.start('w');

    expect(seen.at(-1)).toMatchObject({ playing: true, round: 1 });
  });

  it('leaves the board facing White', () => {
    const { practice, board } = setup();

    practice.start('w');

    expect(board.orientation).toBe('white');
  });
});

describe('the first round', () => {
  it('marks the piece to move and puts a ghost of it where it is to go', () => {
    const { practice, board } = setup();

    practice.start('w');

    expect(board.highlight).toHaveBeenLastCalledWith('e2');
    expect(board.showGhost).toHaveBeenLastCalledWith(
      expect.objectContaining({ color: 'w', type: 'p' }),
      'e4',
    );
  });

  it('makes the move that is the line’s, with its sound, and lets it stand', () => {
    const { practice, player, move, sounds, board } = setup();
    practice.start('w');

    expect(move('e2', 'e4')).toBe(true);

    expect(player.snapshot.ply).toBe(1);
    expect(sounds).toEqual(['move']);
    expect(board.shake).not.toHaveBeenCalled();
  });

  it('has the other side reply, after a moment, without being asked', () => {
    const { practice, player, move, playing } = setup();
    practice.start('w');

    move('e2', 'e4');
    expect(playing().turn).toBe('theirs');
    expect(player.snapshot.ply).toBe(1);

    vi.advanceTimersByTime(REPLY);
    expect(player.snapshot.ply).toBe(2);
    expect(player.snapshot.moves[1]?.san).toBe('e5');
    expect(playing().turn).toBe('yours');
  });

  it('takes the board away while the other side is thinking', () => {
    const { practice, move, interaction } = setup();
    practice.start('w');

    move('e2', 'e4');
    expect(interaction()).toBeNull();

    vi.advanceTimersByTime(REPLY);
    expect(interaction()?.color).toBe('w');
  });

  it('shows the next move once the reply has been made', () => {
    const { practice, board, move } = setup();
    practice.start('w');

    move('e2', 'e4');
    vi.advanceTimersByTime(REPLY);

    expect(board.highlight).toHaveBeenLastCalledWith('g1');
    expect(board.showGhost).toHaveBeenLastCalledWith(
      expect.objectContaining({ color: 'w', type: 'n' }),
      'f3',
    );
  });
});

describe('a move that is not the line’s', () => {
  it('is refused: an angry sound, a shaken board, and nothing moved', () => {
    const { practice, player, move, sounds, board } = setup();
    practice.start('w');

    expect(move('d2', 'd4')).toBe(false);

    expect(sounds).toEqual(['wrong']);
    expect(board.shake).toHaveBeenCalledTimes(1);
    expect(player.snapshot.ply).toBe(0);
  });

  it('is refused too when it is the right piece on the wrong square', () => {
    const { practice, player, move, board } = setup();
    practice.start('w');

    expect(move('e2', 'e3')).toBe(false);

    expect(board.shake).toHaveBeenCalledTimes(1);
    expect(player.snapshot.ply).toBe(0);
  });

  it('is said to have been missed, until the right move is made', () => {
    const { practice, move, playing } = setup();
    practice.start('w');

    move('d2', 'd4');
    expect(playing()).toMatchObject({ turn: 'yours', missed: true });

    move('e2', 'e4');
    expect(playing().missed).toBe(false);
  });

  it('leaves the help where it was, and the move still to be made', () => {
    const { practice, board, move, interaction } = setup();
    practice.start('w');
    board.clearAnnotations.mockClear();
    board.setPosition.mockClear();

    move('d2', 'd4');

    expect(board.clearAnnotations).not.toHaveBeenCalled();
    expect(board.setPosition).not.toHaveBeenCalled();
    expect(interaction()?.color).toBe('w');
    expect(move('e2', 'e4')).toBe(true);
  });

  it('can be made as often as it takes', () => {
    const { practice, board, move, sounds } = setup();
    practice.start('w');

    move('d2', 'd4');
    move('g1', 'f3');
    move('e2', 'e3');

    expect(board.shake).toHaveBeenCalledTimes(3);
    expect(sounds).toEqual(['wrong', 'wrong', 'wrong']);
  });
});

describe('the end of a round', () => {
  it('rings the closing chime, and the round is over', () => {
    const { practice, playRound, sounds, playing, interaction } = setup();
    practice.start('w');

    playRound('w');

    expect(sounds.at(-1)).toBe('complete');
    expect(playing()).toMatchObject({ round: 1, turn: 'over' });
    expect(interaction()).toBeNull();
  });

  it('sets the pieces up again after a pause, for the next round', () => {
    const { practice, player, playRound, playing } = setup();
    practice.start('w');
    playRound('w');
    expect(player.snapshot.ply).toBe(italian.length);

    vi.advanceTimersByTime(BETWEEN_ROUNDS);

    expect(player.snapshot.ply).toBe(0);
    expect(playing()).toMatchObject({ round: 2, turn: 'yours', missed: false });
  });

  it('comes after the other side’s move when that is the last of the line', () => {
    const { practice, player, playRound, playing } = setup(firstMoves(ITALIAN_GAME, 4));
    practice.start('w');

    playRound('w');

    expect(player.snapshot.ply).toBe(4);
    expect(playing().turn).toBe('over');
  });
});

describe('the second round', () => {
  it('marks the piece to move, and no more', () => {
    const { practice, board, playRound, playing } = setup();
    practice.start('w');
    playRound('w');
    board.showGhost.mockClear();

    vi.advanceTimersByTime(BETWEEN_ROUNDS);

    expect(playing().help).toBe('piece');
    expect(board.highlight).toHaveBeenLastCalledWith('e2');
    expect(board.showGhost).not.toHaveBeenCalled();
  });

  it('refuses a wrong move as the first did', () => {
    const { practice, board, playRound, move, sounds } = setup();
    practice.start('w');
    playRound('w');
    vi.advanceTimersByTime(BETWEEN_ROUNDS);

    expect(move('e2', 'e3')).toBe(false);

    expect(board.shake).toHaveBeenCalledTimes(1);
    expect(sounds.at(-1)).toBe('wrong');
  });
});

describe('the third round', () => {
  const toRoundThree = () => {
    const made = setup();
    made.practice.start('w');
    made.playRound('w');
    vi.advanceTimersByTime(BETWEEN_ROUNDS);
    made.playRound('w');
    made.board.highlight.mockClear();
    made.board.showGhost.mockClear();
    vi.advanceTimersByTime(BETWEEN_ROUNDS);
    return made;
  };

  it('marks nothing: the move is the visitor’s to remember', () => {
    const { board, playing } = toRoundThree();

    expect(playing()).toMatchObject({ round: 3, help: 'none', turn: 'yours' });
    expect(board.highlight).not.toHaveBeenCalled();
    expect(board.showGhost).not.toHaveBeenCalled();
  });

  it('still marks nothing after the other side has replied', () => {
    const { board, move } = toRoundThree();

    move('e2', 'e4');
    vi.advanceTimersByTime(REPLY);

    expect(board.highlight).not.toHaveBeenCalled();
    expect(board.showGhost).not.toHaveBeenCalled();
  });

  it('refuses a wrong move as the others did', () => {
    const { board, move, sounds } = toRoundThree();

    expect(move('g1', 'f3')).toBe(false);

    expect(board.shake).toHaveBeenCalledTimes(1);
    expect(sounds.at(-1)).toBe('wrong');
  });

  it('is the last: the board is given back, with the opening played through', () => {
    const { practice, player, playRound, sounds, interaction, seen } = toRoundThree();

    playRound('w');
    vi.advanceTimersByTime(BETWEEN_ROUNDS);

    expect(practice.snapshot).toEqual({ playing: false, completed: true });
    expect(seen.at(-1)).toEqual({ playing: false, completed: true });
    expect(interaction()).toBeNull();
    expect(sounds.filter((cue) => cue === 'complete')).toHaveLength(3);
    // The last position stays on the board, and nothing more happens.
    expect(player.snapshot.ply).toBe(italian.length);
    vi.advanceTimersByTime(60_000);
    expect(player.snapshot.ply).toBe(italian.length);
  });
});

describe('playing as Black', () => {
  it('turns the board to face Black', () => {
    const { practice, board } = setup();

    practice.start('b');

    expect(board.orientation).toBe('black');
  });

  it('has White move first, and then asks for Black’s reply', () => {
    const { practice, player, board, playing, interaction } = setup();

    practice.start('b');
    expect(playing()).toMatchObject({ color: 'b', turn: 'theirs' });
    expect(interaction()).toBeNull();
    expect(board.highlight).not.toHaveBeenCalled();

    vi.advanceTimersByTime(REPLY);
    expect(player.snapshot.ply).toBe(1);
    expect(playing().turn).toBe('yours');
    expect(interaction()?.color).toBe('b');
    expect(board.highlight).toHaveBeenLastCalledWith('e7');
    expect(board.showGhost).toHaveBeenLastCalledWith(
      expect.objectContaining({ color: 'b', type: 'p' }),
      'e5',
    );
  });

  it('refuses White’s move made for it', () => {
    const { practice, move, board } = setup();
    practice.start('b');
    vi.advanceTimersByTime(REPLY);

    expect(move('g8', 'f6')).toBe(false);
    expect(board.shake).toHaveBeenCalledTimes(1);
  });

  it('goes three rounds, and turns the board back when they are over', () => {
    const { practice, board, playRound } = setup();
    practice.start('b');

    for (let round = 0; round < ROUNDS; round++) {
      playRound('b');
      vi.advanceTimersByTime(BETWEEN_ROUNDS);
    }

    expect(practice.snapshot).toEqual({ playing: false, completed: true });
    expect(board.orientation).toBe('white');
  });

  it('leaves a board that faced Black already as it was, afterwards too', () => {
    const { practice, board } = setup(ITALIAN_GAME, 'black');

    practice.start('b');
    practice.cancel();

    expect(board.orientation).toBe('black');
  });

  it('turns a board that faced Black to White for whoever plays White, and back', () => {
    const { practice, board } = setup(ITALIAN_GAME, 'black');

    practice.start('w');
    expect(board.orientation).toBe('white');

    practice.cancel();
    expect(board.orientation).toBe('black');
  });
});

describe('cancelling', () => {
  it('gives the board back at once', () => {
    const { practice, board, interaction, move } = setup();
    practice.start('w');
    move('e2', 'e4');
    board.clearAnnotations.mockClear();

    practice.cancel();

    expect(practice.snapshot).toEqual({ playing: false, completed: false });
    expect(interaction()).toBeNull();
    expect(board.clearAnnotations).toHaveBeenCalled();
  });

  it('stops the other side’s reply that was on its way', () => {
    const { practice, player, move } = setup();
    practice.start('w');
    move('e2', 'e4');

    practice.cancel();
    vi.advanceTimersByTime(60_000);

    expect(player.snapshot.ply).toBe(1);
  });

  it('stops the next round that was on its way', () => {
    const { practice, player, playRound } = setup();
    practice.start('w');
    playRound('w');

    practice.cancel();
    vi.advanceTimersByTime(60_000);

    expect(player.snapshot.ply).toBe(italian.length);
    expect(practice.snapshot.playing).toBe(false);
  });

  it('tells whoever is listening', () => {
    const { practice, seen } = setup();
    practice.start('w');

    practice.cancel();

    expect(seen.at(-1)).toEqual({ playing: false, completed: false });
  });

  it('forgets that the opening was played through', () => {
    const { practice, playRound } = setup();
    practice.start('w');
    for (let round = 0; round < ROUNDS; round++) {
      playRound('w');
      vi.advanceTimersByTime(BETWEEN_ROUNDS);
    }
    expect(practice.snapshot).toEqual({ playing: false, completed: true });

    practice.cancel();

    expect(practice.snapshot).toEqual({ playing: false, completed: false });
  });

  it('is nothing to someone who is not playing', () => {
    const { practice, board, seen } = setup();

    practice.cancel();

    expect(seen).toEqual([]);
    expect(board.setOrientation).not.toHaveBeenCalled();
  });
});

describe('starting again', () => {
  it('begins at the first round, whatever round was being played', () => {
    const { practice, player, playRound, playing } = setup();
    practice.start('w');
    playRound('w');
    vi.advanceTimersByTime(BETWEEN_ROUNDS);
    expect(playing().round).toBe(2);

    practice.start('b');

    expect(playing()).toMatchObject({ color: 'b', round: 1, help: 'ghost' });
    expect(player.snapshot.ply).toBe(0);
  });

  it('remembers which way the board faced before the first start, not the second', () => {
    const { practice, board } = setup();

    practice.start('b');
    practice.start('b');
    practice.cancel();

    expect(board.orientation).toBe('white');
  });
});

describe('castling', () => {
  /** The Exchange Spanish, at White's 5. O-O. */
  const toCastling = () => {
    const made = setup(firstMoves(EXCHANGE_SPANISH, 9));
    made.practice.start('w');
    for (const [from, to] of [
      ['e2', 'e4'],
      ['g1', 'f3'],
      ['f1', 'b5'],
      ['b5', 'c6'],
    ] as const) {
      made.move(from, to);
      vi.advanceTimersByTime(REPLY);
    }
    return made;
  };

  it('is the king’s move of two squares', () => {
    const { player, move } = toCastling();

    expect(move('e1', 'g1')).toBe(true);
    expect(player.snapshot.ply).toBe(9);
  });

  it('can also be made by putting the king on its rook', () => {
    const { player, move } = toCastling();

    expect(move('e1', 'h1')).toBe(true);
    expect(player.snapshot.ply).toBe(9);
  });

  it('is not made by moving the rook', () => {
    const { move, board } = toCastling();

    expect(move('h1', 'f1')).toBe(false);
    expect(board.shake).toHaveBeenCalledTimes(1);
  });
});

describe('with nothing to play', () => {
  it('does not start without a line', () => {
    const { practice, board } = setup({ san: [], uci: [] });

    practice.start('w');

    expect(practice.snapshot.playing).toBe(false);
    expect(board.setInteraction).not.toHaveBeenCalled();
  });

  it('does not start as Black on a line that is one move of White’s', () => {
    const { practice, board } = setup(firstMoves(ITALIAN_GAME, 1));

    practice.start('b');

    expect(practice.snapshot.playing).toBe(false);
    expect(board.setOrientation).not.toHaveBeenCalled();
  });

  it('says which side has a move in a line', () => {
    expect(canPlay([], 'w')).toBe(false);
    expect(canPlay(italian.slice(0, 1), 'w')).toBe(true);
    expect(canPlay(italian.slice(0, 1), 'b')).toBe(false);
    expect(canPlay(italian.slice(0, 2), 'b')).toBe(true);
  });
});

describe('listening', () => {
  it('stops when asked to', () => {
    const { practice } = setup();
    const listener = vi.fn();
    const stop = practice.subscribe(listener);

    stop();
    practice.start('w');

    expect(listener).not.toHaveBeenCalled();
  });
});
