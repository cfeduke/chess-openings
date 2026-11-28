import { afterEach, describe, expect, it, vi } from 'vitest';
import { STUDY } from '../../tests/support/appearances.ts';
import { positionAfter } from '../../tests/support/positions.ts';
import { type Color, type Square, startingPosition } from '../chess/board.ts';
import { APPEARANCES } from './appearance.ts';
import { type BoardView, createBoardView } from './board-view.ts';
import type { Orientation } from './geometry.ts';

const BOARD_SIZE = 480;
const SQUARE_SIZE = BOARD_SIZE / 8;

function mount(orientation?: Orientation) {
  const host = document.createElement('div');
  host.style.width = `${BOARD_SIZE}px`;
  document.body.append(host);

  const view: BoardView = createBoardView({ orientation });
  host.append(view.element);

  const find = <T extends Element>(selector: string) => {
    const found = view.element.querySelector<T>(selector);
    if (!found) throw new Error(`nothing matches ${selector}`);
    return found;
  };
  return {
    view,
    square: (name: Square) => find<HTMLElement>(`.square[data-square="${name}"]`),
    piece: (id: string) => find<HTMLElement>(`.piece[data-piece="${id}"]`),
    arrow: () => find<SVGGraphicsElement>('.arrow'),
    ghost: () => find<HTMLElement>('.ghost'),
  };
}

/**
 * Lets the browser draw what is there, as it would have before anything changes on screen.
 * A frame callback runs before that frame is styled, so wait for the one after it.
 */
const painted = () =>
  new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

const centre = (element: Element) => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2 };
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('the board in a real browser', () => {
  it('draws twelve different pieces', () => {
    const { view, piece } = mount();
    view.setPosition(startingPosition());

    const artwork = new Map<string, string>();
    for (const { id, color, type } of startingPosition().values()) {
      artwork.set(`${color}${type}`, getComputedStyle(piece(id)).backgroundImage);
    }

    expect(artwork.size).toBe(12);
    expect(new Set(artwork.values()).size).toBe(12);
    expect([...artwork.values()].every((image) => image.includes('svg'))).toBe(true);
  });

  it('lifts the highlighted piece without taking it off its square', async () => {
    const { view, piece, square } = mount();
    view.setPosition(startingPosition());

    view.highlight('g1');

    // Lifted means bigger — and still centred where it stood.
    await expect
      .poll(() => piece('g1').getBoundingClientRect().width)
      .toBeGreaterThan(SQUARE_SIZE * 1.1);
    expect(centre(piece('g1')).x).toBeCloseTo(centre(square('g1')).x, 0);
    expect(centre(piece('g1')).y).toBeCloseTo(centre(square('g1')).y, 0);
  });

  it('slides a piece from its old square onto its new one', async () => {
    const { view, piece, square } = mount();
    view.setPosition(startingPosition());
    await painted();

    view.setPosition(positionAfter('e2e4'), { durationMs: 200 });

    // It sets off from e2 …
    expect(centre(piece('e2')).y).toBeGreaterThan(centre(square('e3')).y);
    // … and comes to rest on e4.
    await expect.poll(() => centre(piece('e2')).y).toBeCloseTo(centre(square('e4')).y, 0);
    expect(centre(piece('e2')).x).toBeCloseTo(centre(square('e4')).x, 0);
  });

  it('fades a captured piece out while the capturing piece arrives', async () => {
    const { view, piece, square } = mount();
    view.setPosition(positionAfter('e2e4', 'd7d5'));
    const captured = piece('d7');
    await painted();

    view.setPosition(positionAfter('e2e4', 'd7d5', 'e4d5'), { durationMs: 200 });

    // The captured pawn stays where it was taken, rather than drifting off as it shrinks.
    expect(centre(captured).x).toBeCloseTo(centre(square('d5')).x, 0);
    expect(centre(captured).y).toBeCloseTo(centre(square('d5')).y, 0);
    await expect.poll(() => Number(getComputedStyle(captured).opacity)).toBeLessThan(0.5);
    await expect.poll(() => captured.isConnected).toBe(false);
    expect(centre(piece('e2')).x).toBeCloseTo(centre(square('d5')).x, 0);
  });

  it('draws the arrow from the piece to the middle of its destination', async () => {
    const { view, arrow, square } = mount();
    view.setPosition(startingPosition());

    view.showArrow('e2', 'e4', { durationMs: 300 });

    // It takes its time …
    const shaft = arrow().querySelector('.arrow__shaft') as SVGGraphicsElement;
    expect(getComputedStyle(shaft).strokeDashoffset).not.toBe('0px');
    await expect.poll(() => getComputedStyle(shaft).strokeDashoffset).toBe('0px');
    // … and ends with its tip at the centre of e4, having started inside e2, up the e-file.
    const drawn = arrow().getBoundingClientRect();
    expect(drawn.top).toBeCloseTo(centre(square('e4')).y, 0);
    expect(drawn.bottom).toBeGreaterThan(square('e2').getBoundingClientRect().top);
    expect(drawn.bottom).toBeLessThan(centre(square('e2')).y);
    expect(drawn.left + drawn.width / 2).toBeCloseTo(centre(square('e4')).x, 0);
  });

  it('shows the whole arrow at once when it is given no time to draw', () => {
    const { view, arrow } = mount();

    view.showArrow('g1', 'f3');

    const shaft = arrow().querySelector('.arrow__shaft') as SVGGraphicsElement;
    const head = arrow().querySelector('.arrow__head') as SVGGraphicsElement;
    expect(getComputedStyle(shaft).strokeDashoffset).toBe('0px');
    expect(getComputedStyle(head).opacity).toBe('1');
  });

  it('turns around for Black at once, even with a slide in flight', async () => {
    const { view, piece, square } = mount();
    view.setPosition(startingPosition());
    await painted();
    view.setPosition(positionAfter('e2e4'), { durationMs: 300 });

    view.setOrientation('black');

    const board = view.element.getBoundingClientRect();
    const a1 = square('a1').getBoundingClientRect();
    expect(a1.right).toBeCloseTo(board.right, 0);
    expect(a1.top).toBeCloseTo(board.top, 0);
    for (const [id, name] of [
      ['a1', 'a1'],
      ['e2', 'e4'],
    ] as const) {
      expect(centre(piece(id)).x, id).toBeCloseTo(centre(square(name)).x, 0);
      expect(centre(piece(id)).y, id).toBeCloseTo(centre(square(name)).y, 0);
    }
  });

  it('keeps a drawn arrow drawn when the board turns, rather than drawing it again', async () => {
    const { view, arrow, square } = mount();
    view.showArrow('e2', 'e4', { durationMs: 150 });
    const shaft = arrow().querySelector('.arrow__shaft') as SVGGraphicsElement;
    await expect.poll(() => getComputedStyle(shaft).strokeDashoffset).toBe('0px');

    view.setOrientation('black');

    expect(getComputedStyle(shaft).strokeDashoffset).toBe('0px');
    expect(arrow().getBoundingClientRect().bottom).toBeCloseTo(centre(square('e4')).y, 0);
  });
});

describe('the ghost of a piece in a real browser', () => {
  it('stands on its square, the size of a piece and in its artwork, but faint', () => {
    const { view, ghost, piece, square } = mount();
    view.setPosition(startingPosition());

    view.showGhost({ color: 'w', type: 'n' }, 'f3');

    expect(centre(ghost()).x).toBeCloseTo(centre(square('f3')).x, 0);
    expect(centre(ghost()).y).toBeCloseTo(centre(square('f3')).y, 0);
    expect(ghost().getBoundingClientRect().width).toBeCloseTo(SQUARE_SIZE, 0);
    expect(getComputedStyle(ghost()).backgroundImage).toBe(
      getComputedStyle(piece('g1')).backgroundImage,
    );
    const opacity = Number(getComputedStyle(ghost()).opacity);
    expect(opacity).toBeGreaterThan(0.2);
    expect(opacity).toBeLessThan(0.7);
  });

  it('stands on its square from Black’s side too', () => {
    const { view, ghost, square } = mount('black');

    view.showGhost({ color: 'b', type: 'p' }, 'e5');

    expect(centre(ghost()).x).toBeCloseTo(centre(square('e5')).x, 0);
    expect(centre(ghost()).y).toBeCloseTo(centre(square('e5')).y, 0);
  });
});

describe('shaking the board in a real browser', () => {
  it('moves it from side to side, and leaves it where it was', async () => {
    const { view } = mount();
    const left = () => view.element.getBoundingClientRect().left;
    const home = left();

    view.shake();

    await expect.poll(() => Math.abs(left() - home)).toBeGreaterThan(2);
    await expect.poll(() => view.element.classList.contains('board--shaking')).toBe(false);
    expect(left()).toBeCloseTo(home, 0);
  });

  it('shakes again when it is shaken while still shaking', async () => {
    const { view } = mount();
    const started = vi.fn();
    view.element.addEventListener('animationstart', (event) => {
      if (event.animationName === 'board-shake') started();
    });

    view.shake();
    await expect.poll(() => started.mock.calls.length).toBe(1);
    view.shake();

    await expect.poll(() => started.mock.calls.length).toBe(2);
  });
});

describe('moving a piece by hand, in a real browser', () => {
  type Point = { x: number; y: number };

  /** A board set up for a new game, on which the visitor may move the pieces of `color`. */
  function playable(color: Color = 'w', verdict = true, orientation?: Orientation) {
    const mounted = mount(orientation);
    const { view, square } = mounted;
    view.setPosition(startingPosition());
    const attempt = vi.fn((_from: Square, _to: Square) => verdict);
    view.setInteraction({ color, attempt });

    // The press lands on the board; where the pointer goes next is the window's to hear, as
    // it is with a real mouse that has wandered off the board.
    const send = (type: string, target: EventTarget, { x, y }: Point) =>
      target.dispatchEvent(
        new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true }),
      );
    const press = (at: Point) => send('pointerdown', view.element, at);
    const moveTo = (at: Point) => send('pointermove', document.body, at);
    const release = (at: Point) => send('pointerup', document.body, at);
    const on = (name: Square) => centre(square(name));

    return {
      ...mounted,
      attempt,
      on,
      press,
      moveTo,
      release,
      click(at: Point) {
        press(at);
        release(at);
      },
      drag(from: Point, to: Point) {
        press(from);
        moveTo({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 });
        moveTo(to);
        release(to);
      },
    };
  }

  const expectOn = (piece: Element, square: Element) => {
    expect(centre(piece).x).toBeCloseTo(centre(square).x, 0);
    expect(centre(piece).y).toBeCloseTo(centre(square).y, 0);
  };

  it('shows a hand over the pieces that can be picked up, and only over those', () => {
    const { piece } = playable('w');

    expect(getComputedStyle(piece('e2')).cursor).toBe('grab');
    expect(getComputedStyle(piece('e7')).cursor).not.toBe('grab');
    // A finger on one of them moves the piece, not the page.
    expect(getComputedStyle(piece('e2')).touchAction).toBe('none');
    expect(getComputedStyle(piece('e7')).touchAction).not.toBe('none');
  });

  it('keeps a dragged piece under the pointer', () => {
    const { piece, press, moveTo, on } = playable();
    const somewhere = { x: on('c5').x + 11, y: on('c5').y - 7 };

    press(on('e2'));
    moveTo(on('e3'));
    moveTo(somewhere);

    expect(centre(piece('e2')).x).toBeCloseTo(somewhere.x, 0);
    expect(centre(piece('e2')).y).toBeCloseTo(somewhere.y, 0);
  });

  it('asks whether a piece dropped on another square may stay there', () => {
    const { attempt, drag, on } = playable();

    drag(on('e2'), on('e4'));

    expect(attempt).toHaveBeenCalledExactlyOnceWith('e2', 'e4');
  });

  it('centres a piece that may stay on the square it was dropped on', async () => {
    const { piece, square, drag, on } = playable();
    const nearTheEdge = { x: on('e4').x + SQUARE_SIZE * 0.4, y: on('e4').y - SQUARE_SIZE * 0.4 };

    drag(on('e2'), nearTheEdge);

    await expect.poll(() => centre(piece('e2')).x).toBeCloseTo(centre(square('e4')).x, 0);
    expectOn(piece('e2'), square('e4'));
  });

  it('lets a refused piece be seen to land, then sends it back where it was picked up', async () => {
    const { piece, square, drag, on } = playable('w', false);

    drag(on('e2'), on('e4'));

    expectOn(piece('e2'), square('e4'));
    await expect.poll(() => centre(piece('e2')).y).toBeCloseTo(centre(square('e2')).y, 0);
    expectOn(piece('e2'), square('e2'));
  });

  it('moves a piece that is clicked to the square that is clicked next', async () => {
    const { attempt, piece, square, click, on } = playable();

    click(on('g1'));
    expect(attempt).not.toHaveBeenCalled();
    click(on('f3'));

    expect(attempt).toHaveBeenCalledExactlyOnceWith('g1', 'f3');
    await expect.poll(() => centre(piece('g1')).y).toBeCloseTo(centre(square('f3')).y, 0);
    expectOn(piece('g1'), square('f3'));
  });

  it('marks the piece that was clicked, until it is clicked again', async () => {
    const { view, piece, click, on } = playable();
    const marked = () => view.element.querySelector<HTMLElement>('.square--selected');

    click(on('g1'));
    expect(marked()?.dataset.square).toBe('g1');
    await expect
      .poll(() => piece('g1').getBoundingClientRect().width)
      .toBeGreaterThan(SQUARE_SIZE * 1.1);

    click(on('g1'));
    expect(marked()).toBeNull();
  });

  it('takes a click on another piece of the same side as a change of mind', () => {
    const { attempt, click, on } = playable();

    click(on('e2'));
    click(on('g1'));
    expect(attempt).not.toHaveBeenCalled();
    click(on('f3'));

    expect(attempt).toHaveBeenCalledExactlyOnceWith('g1', 'f3');
  });

  it('takes a click on a piece of the other side as a move onto its square', () => {
    const { attempt, click, on } = playable();

    click(on('d1'));
    click(on('d8'));

    expect(attempt).toHaveBeenCalledExactlyOnceWith('d1', 'd8');
  });

  it('forgets the piece that was clicked once it has been moved', () => {
    const { view, attempt, click, on } = playable('w', false);

    click(on('e2'));
    click(on('e4'));
    click(on('e5'));

    expect(attempt).toHaveBeenCalledTimes(1);
    expect(view.element.querySelector('.square--selected')).toBeNull();
  });

  it('does not pick up a piece of the other side', () => {
    const { attempt, piece, square, drag, on } = playable('w');

    drag(on('e7'), on('e5'));

    expect(attempt).not.toHaveBeenCalled();
    expectOn(piece('e7'), square('e7'));
  });

  it('puts back a piece dropped off the board, without asking', async () => {
    const { view, attempt, piece, square, drag, on } = playable();
    const { right, top } = view.element.getBoundingClientRect();

    drag(on('h2'), { x: right + 40, y: top + 200 });

    expect(attempt).not.toHaveBeenCalled();
    await expect.poll(() => centre(piece('h2')).x).toBeCloseTo(centre(square('h2')).x, 0);
    expectOn(piece('h2'), square('h2'));
  });

  it('puts back a piece dropped where it stood, without asking', async () => {
    const { attempt, piece, square, press, moveTo, release, on } = playable();

    press(on('e2'));
    moveTo(on('e4'));
    moveTo(on('e2'));
    release(on('e2'));

    expect(attempt).not.toHaveBeenCalled();
    await expect.poll(() => centre(piece('e2')).y).toBeCloseTo(centre(square('e2')).y, 0);
  });

  it('reads the squares the way the board faces', () => {
    const { attempt, drag, on } = playable('b', true, 'black');

    drag(on('e7'), on('e5'));

    expect(attempt).toHaveBeenCalledExactlyOnceWith('e7', 'e5');
  });

  it('lets nothing be moved once the board has been taken back', () => {
    const { view, attempt, piece, square, drag, on } = playable();

    view.setInteraction(null);
    drag(on('e2'), on('e4'));

    expect(attempt).not.toHaveBeenCalled();
    expectOn(piece('e2'), square('e2'));
    expect(getComputedStyle(piece('e2')).cursor).not.toBe('grab');
  });

  it('puts down a piece in the hand when the board is taken back', async () => {
    const { view, attempt, piece, square, press, moveTo, release, on } = playable();
    press(on('e2'));
    moveTo(on('e3'));
    moveTo(on('e4'));

    view.setInteraction(null);
    release(on('e4'));

    expect(attempt).not.toHaveBeenCalled();
    await expect.poll(() => centre(piece('e2')).y).toBeCloseTo(centre(square('e2')).y, 0);
  });

  it('puts the piece where a move that stands says it goes', async () => {
    const mounted = mount();
    const { view, piece, square } = mounted;
    view.setPosition(startingPosition());
    // As the practice does: a move that is right is made on the board there and then.
    view.setInteraction({
      color: 'w',
      attempt(from, to) {
        view.setPosition(positionAfter(`${from}${to}`), { durationMs: 150 });
        return true;
      },
    });
    const from = centre(square('e2'));
    const to = centre(square('e4'));
    const event = (type: string, { x, y }: Point) =>
      new PointerEvent(type, { clientX: x, clientY: y, bubbles: true });

    view.element.dispatchEvent(event('pointerdown', from));
    document.body.dispatchEvent(event('pointermove', to));
    document.body.dispatchEvent(event('pointerup', to));

    expect(piece('e2').dataset.square).toBe('e4');
    await expect.poll(() => centre(piece('e2')).y).toBeCloseTo(to.y, 0);
    await new Promise((resolve) => setTimeout(resolve, 500));
    expectOn(piece('e2'), square('e4'));
  });
});

describe('the board’s appearance in a real browser', () => {
  /** What is drawn for each kind of piece in the starting position. */
  const artworkDrawn = (piece: (id: string) => HTMLElement) =>
    new Map(
      [...startingPosition().values()].map(({ id, color, type }) => [
        `${color}${type}` as const,
        getComputedStyle(piece(id)).backgroundImage,
      ]),
    );

  it('draws the pieces of the set it was given', () => {
    const { view, piece } = mount();
    view.setPosition(startingPosition());
    const before = artworkDrawn(piece);

    view.setAppearance(STUDY);

    const after = artworkDrawn(piece);
    expect(new Set(after.values()).size).toBe(12);
    for (const [kind, image] of after) {
      expect(image, kind).not.toBe(before.get(kind));
      expect(image, kind).toBe(`url("${STUDY.pieces.artwork[kind]}")`);
    }
  });

  it('paints the squares, the highlight and the arrow in the colours of its theme', () => {
    const { view, square, arrow } = mount();
    const { colors } = STUDY.board;
    view.setPosition(positionAfter('e2e4'), { lastMove: { from: 'e2', to: 'e4' } });

    view.setAppearance(STUDY);
    view.highlight('e7');
    view.showArrow('e7', 'e5');

    expect(getComputedStyle(square('a1')).backgroundColor).toBe(colors.dark);
    expect(getComputedStyle(square('h1')).backgroundColor).toBe(colors.light);
    // The coordinates are written in the colour of the other kind of square.
    expect(getComputedStyle(square('a1')).color).toBe(colors.light);
    expect(getComputedStyle(square('e4')).backgroundImage).toContain(colors['last-move']);
    expect(getComputedStyle(square('e7')).backgroundImage).toContain(colors.highlight);
    const shaft = arrow().querySelector('.arrow__shaft') as SVGGraphicsElement;
    expect(getComputedStyle(shaft).stroke).toBe(colors.arrow);
  });

  it('draws a board without being told how to look', () => {
    const { view, square, piece } = mount();
    view.setPosition(startingPosition());

    expect(getComputedStyle(square('a1')).backgroundColor).toBe('rgb(181, 136, 99)');
    expect(getComputedStyle(square('h1')).backgroundColor).toBe('rgb(240, 217, 181)');
    expect(getComputedStyle(piece('e1')).backgroundImage).toContain('svg');
  });
});

describe.each(APPEARANCES)('the $name appearance in a real browser', (appearance) => {
  it('has artwork the browser can draw, on a square canvas, for every piece', async () => {
    for (const [kind, source] of Object.entries(appearance.pieces.artwork)) {
      const image = new Image();
      image.src = source;
      await image.decode();

      expect(image.naturalWidth, kind).toBeGreaterThan(0);
      expect(image.naturalWidth, kind).toBe(image.naturalHeight);
    }
  });

  it('has light and dark squares that can be told apart', () => {
    const { view, square } = mount();

    view.setAppearance(appearance);

    const { backgroundColor: light } = getComputedStyle(square('h1'));
    const { backgroundColor: dark } = getComputedStyle(square('a1'));
    expect(light).toMatch(/^rgb\(/);
    expect(dark).toMatch(/^rgb\(/);
    expect(light).not.toBe(dark);
  });
});
