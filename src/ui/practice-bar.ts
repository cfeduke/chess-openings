import './practice-bar.css';
import type { Color } from '../chess/board.ts';
import { el } from '../dom.ts';
import type { Player } from '../playback/player.ts';
import {
  canPlay,
  type Help,
  type Practice,
  type PracticeSnapshot,
  ROUNDS,
} from '../practice/practice.ts';

/** What the visitor is to do, for each kind of help the board gives. */
const HINTS: Record<Help, string> = {
  ghost: 'Move the marked piece onto its ghost.',
  piece: 'Move the marked piece.',
  none: 'Play the move from memory.',
};

/** What there is to say of a round, beside its number. */
function hintFor(state: Extract<PracticeSnapshot, { playing: true }>): string {
  if (state.turn === 'over') return 'Played through.';
  // In words too, for whoever neither hears the sound nor sees the board shake.
  return state.missed ? 'That is not the move. Try again.' : HINTS[state.help];
}

/**
 * The bar under the board: the offer to play the opening on it oneself, as White or as Black,
 * and, while it is being played, which round it is, what to do, and a way out. With no opening
 * on the board there is nothing to offer, and the bar is not there.
 */
export function createPracticeBar({
  player,
  practice,
}: {
  player: Pick<Player, 'snapshot' | 'subscribe'>;
  practice: Practice;
}): { element: HTMLElement } {
  const start = el('button', { type: 'button', class: 'practice__start' }, 'Play this Opening');
  const black = el('option', { value: 'b' }, 'As Black');
  const side = el(
    'select',
    { class: 'practice__side', 'aria-label': 'Play as' },
    el('option', { value: 'w' }, 'As White'),
    black,
  );
  const cancel = el('button', { type: 'button', class: 'practice__cancel' }, 'Cancel');
  const status = el('p', { class: 'practice__status', role: 'status' });
  const element = el(
    'div',
    { class: 'practice', role: 'group', 'aria-label': 'Play this opening' },
    start,
    side,
    status,
    cancel,
  );

  start.addEventListener('click', () => practice.start(side.value as Color));
  cancel.addEventListener('click', () => practice.cancel());

  /** What the status says. It is a live region: it is only touched when this changes. */
  let said = '';
  const say = (round: string, rest: string) => {
    if (`${round}|${rest}` === said) return;
    said = `${round}|${rest}`;
    status.replaceChildren(
      ...(round ? [el('strong', { class: 'practice__round' }, round), ' '] : []),
      ...(rest ? [el('span', { class: 'practice__hint' }, rest)] : []),
    );
  };

  const render = () => {
    const state = practice.snapshot;
    const { moves } = player.snapshot;
    // A button that goes takes the focus with it: hand it to the one that comes.
    const focused = document.activeElement;

    element.hidden = !canPlay(moves, 'w');
    start.hidden = side.hidden = state.playing;
    cancel.hidden = !state.playing;
    black.disabled = !canPlay(moves, 'b');
    if (black.disabled && side.value === 'b') side.value = 'w';

    if (state.playing) say(`Round ${state.round} of ${ROUNDS}`, hintFor(state));
    else say('', state.completed ? 'Played three times through. Well done.' : '');

    if (state.playing && (focused === start || focused === side)) cancel.focus();
    if (!state.playing && focused === cancel) start.focus();
  };

  render();
  player.subscribe(render);
  practice.subscribe(render);
  return { element };
}
