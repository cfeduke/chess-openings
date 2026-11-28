// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { fakePlayer } from '../../tests/support/fake-player.ts';
import { fakePractice } from '../../tests/support/fake-practice.ts';
import { ITALIAN_MOVES as italian } from '../../tests/support/lines.ts';
import type { PracticeSnapshot } from '../practice/practice.ts';
import { createPracticeBar } from './practice-bar.ts';

type Playing = Extract<PracticeSnapshot, { playing: true }>;

/** The first round as White, with White to move, unless `change` says otherwise. */
const playing = (change: Partial<Playing> = {}): Playing => ({
  playing: true,
  color: 'w',
  round: 1,
  help: 'ghost',
  turn: 'yours',
  missed: false,
  ...change,
});

function setup(initial: Parameters<typeof fakePlayer>[0] = { moves: italian }) {
  const { player, emit: emitPlayer } = fakePlayer(initial);
  const { practice, emit } = fakePractice();
  const { element } = createPracticeBar({ player, practice });
  document.body.append(element);
  const find = <T extends HTMLElement>(selector: string) => {
    const found = element.querySelector<T>(selector);
    if (!found) throw new Error(`nothing matches ${selector}`);
    return found;
  };
  return {
    practice,
    emit,
    emitPlayer,
    element,
    start: find<HTMLButtonElement>('.practice__start'),
    side: find<HTMLSelectElement>('.practice__side'),
    cancel: find<HTMLButtonElement>('.practice__cancel'),
    status: find<HTMLElement>('.practice__status'),
    round: () => element.querySelector('.practice__round')?.textContent,
    hint: () => element.querySelector('.practice__hint')?.textContent,
  };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the bar under the board', () => {
  it('is a group of controls, named for what they do', () => {
    const { element } = setup();

    expect(element.getAttribute('role')).toBe('group');
    expect(element.getAttribute('aria-label')).toBe('Play this opening');
  });

  it('offers to play the opening, as White or as Black', () => {
    const { start, side, cancel } = setup();

    expect(start.textContent).toBe('Play this Opening');
    expect(start.type).toBe('button');
    expect(start.hidden).toBe(false);
    expect(start.disabled).toBe(false);
    expect(side.getAttribute('aria-label')).toBe('Play as');
    expect([...side.options].map((option) => [option.value, option.textContent])).toEqual([
      ['w', 'As White'],
      ['b', 'As Black'],
    ]);
    expect(side.value).toBe('w');
    expect(cancel.hidden).toBe(true);
  });

  it('starts as White unless Black is chosen', () => {
    const { practice, start, side } = setup();

    start.click();
    expect(practice.start).toHaveBeenLastCalledWith('w');

    side.value = 'b';
    start.click();
    expect(practice.start).toHaveBeenLastCalledWith('b');
  });

  it('says nothing until there is something to say', () => {
    const { status } = setup();

    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('');
  });
});

describe('with no opening on the board', () => {
  it('is not there: it has nothing to offer, and the board can have its room', () => {
    const { element } = setup({ moves: [] });

    expect(element.hidden).toBe(true);
  });

  it('is there as soon as one arrives, and goes when it goes', () => {
    const { element, emitPlayer } = setup({ moves: [] });

    emitPlayer({ moves: italian });
    expect(element.hidden).toBe(false);

    emitPlayer({ moves: [] });
    expect(element.hidden).toBe(true);
  });
});

describe('with a line that is a single move of White’s', () => {
  it('does not offer Black, who has nothing to play', () => {
    const { side } = setup({ moves: italian.slice(0, 1) });

    expect(side.options[1]?.disabled).toBe(true);
    expect(side.options[0]?.disabled).toBe(false);
  });

  it('goes back to White if Black had been chosen', () => {
    const { side, emitPlayer } = setup();
    side.value = 'b';

    emitPlayer({ moves: italian.slice(0, 1) });
    expect(side.value).toBe('w');

    emitPlayer({ moves: italian });
    expect(side.options[1]?.disabled).toBe(false);
  });
});

describe('while the opening is being played', () => {
  it('offers only to cancel', () => {
    const { emit, start, side, cancel } = setup();

    emit(playing());

    expect(start.hidden).toBe(true);
    expect(side.hidden).toBe(true);
    expect(cancel.hidden).toBe(false);
    expect(cancel.textContent).toBe('Cancel');
    expect(cancel.type).toBe('button');
  });

  it('cancels when asked to', () => {
    const { practice, emit, cancel } = setup();
    emit(playing());

    cancel.click();

    expect(practice.cancel).toHaveBeenCalledTimes(1);
  });

  it.each([
    [1, 'ghost', 'Move the marked piece onto its ghost.'],
    [2, 'piece', 'Move the marked piece.'],
    [3, 'none', 'Play the move from memory.'],
  ] as const)('says which round it is and what help there is: round %i', (round, help, hint) => {
    const made = setup();

    made.emit(playing({ round, help }));

    expect(made.round()).toBe(`Round ${round} of 3`);
    expect(made.hint()).toBe(hint);
  });

  it('says the same while the other side replies, rather than flickering', () => {
    const { emit, status } = setup();
    emit(playing());
    const said = status.textContent;

    emit(playing({ turn: 'theirs' }));

    expect(status.textContent).toBe(said);
  });

  it('says in words that a move was wrong, for those who neither hear nor see the shake', () => {
    const { emit, round, hint } = setup();

    emit(playing({ round: 2, help: 'piece', missed: true }));

    expect(round()).toBe('Round 2 of 3');
    expect(hint()).toBe('That is not the move. Try again.');
  });

  it('says when a round has been played through', () => {
    const { emit, round, hint } = setup();

    emit(playing({ turn: 'over' }));

    expect(round()).toBe('Round 1 of 3');
    expect(hint()).toBe('Played through.');
  });

  it('moves the keyboard from the button that went to the one that came', () => {
    const { emit, start, cancel } = setup();
    start.focus();

    emit(playing());
    expect(document.activeElement).toBe(cancel);

    emit({ playing: false, completed: false });
    expect(document.activeElement).toBe(start);
  });

  it('leaves the focus alone when it is somewhere else', () => {
    const { emit, cancel, start } = setup();
    const elsewhere = document.createElement('button');
    document.body.append(elsewhere);
    elsewhere.focus();

    emit(playing());
    expect(document.activeElement).toBe(elsewhere);

    emit({ playing: false, completed: false });
    expect(document.activeElement).toBe(elsewhere);
    expect(document.activeElement).not.toBe(cancel);
    expect(document.activeElement).not.toBe(start);
  });
});

describe('when it is over', () => {
  it('offers to play again, and says the opening was played three times', () => {
    const { emit, start, side, cancel, status } = setup();
    emit(playing({ round: 3, help: 'none', turn: 'over' }));

    emit({ playing: false, completed: true });

    expect(start.hidden).toBe(false);
    expect(side.hidden).toBe(false);
    expect(cancel.hidden).toBe(true);
    expect(status.textContent).toBe('Played three times through. Well done.');
  });

  it('says nothing after a cancel', () => {
    const { emit, start, status } = setup();
    emit(playing({ round: 2, help: 'piece' }));

    emit({ playing: false, completed: false });

    expect(start.hidden).toBe(false);
    expect(status.textContent).toBe('');
  });
});
