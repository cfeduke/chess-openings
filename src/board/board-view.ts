import './board.css';
import {
  type Color,
  FILES,
  type Move,
  type Piece,
  type Position,
  RANKS,
  type Square,
} from '../chess/board.ts';
import { el, exclusiveClass, setAttributes } from '../dom.ts';
import { type Appearance, DEFAULT_APPEARANCE } from './appearance.ts';
import { arrowGeometry, type Cell, cellSquare, type Orientation, squareCell } from './geometry.ts';

/** How a visitor is let to move the pieces themselves. */
export interface BoardInteraction {
  /** Whose pieces can be picked up. */
  readonly color: Color;
  /**
   * Called when one of them has been put down on another square: dragged there, or clicked and
   * then the square clicked. Says whether the move stands. If it does, the position it leads to
   * is for whoever said so to show; if it does not, the piece is sent back where it came from.
   */
  attempt(from: Square, to: Square): boolean;
}

/** The chess board on screen. */
export interface BoardView {
  readonly element: HTMLElement;
  readonly orientation: Orientation;
  /**
   * Shows `position`, tinting the squares of `lastMove`, the move that led to it. Pieces that
   * were already on the board slide to their new squares over `durationMs` and pieces that are
   * gone fade out; without a duration the change is immediate.
   *
   * The highlight and the arrow are about the move to come, so a new position clears them.
   */
  setPosition(
    position: Position,
    options?: { lastMove?: Pick<Move, 'from' | 'to'>; durationMs?: number },
  ): void;
  /** Marks the square of the piece that is about to move, and lifts the piece. */
  highlight(square: Square): void;
  /** Draws an arrow from one square to another over `durationMs`, replacing any other. */
  showArrow(from: Square, to: Square, options?: { durationMs?: number }): void;
  /** Stands a faint `piece` on `square` — where a piece is to go — replacing any other. */
  showGhost(piece: Pick<Piece, 'color' | 'type'>, square: Square): void;
  /** Removes the highlight, the arrow and the ghost. */
  clearAnnotations(): void;
  /** Shakes the board, as at a move that will not do. */
  shake(): void;
  /**
   * Lets the visitor move pieces by hand, or with `null` stops letting them: a piece in the
   * hand is put back. Nothing is moved for good by this: see `BoardInteraction.attempt`.
   */
  setInteraction(interaction: BoardInteraction | null): void;
  setOrientation(orientation: Orientation): void;
  /** Changes the pieces' artwork and the board's colours. What is on the board stays as it is. */
  setAppearance(appearance: Appearance): void;
}

function svg(name: string, attributes: Record<string, string | number> = {}): SVGElement {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  setAttributes(element, attributes);
  return element;
}

const div = (className: string) => el('div', { class: className });

/** Board units with float noise rounded away, for SVG attributes. */
const unit = (value: number) => Number(value.toFixed(3));

/** How far the pointer must carry a piece, in pixels, before a press on it becomes a drag. */
const DRAG_SLOP = 4;
/** How long a piece put down by hand takes to settle on its square, or to go back to its own. */
const HAND_MS = 160;
/** How long a piece that may not stay is left where it was put, to be seen there. */
const REFUSED_FOR_MS = 140;

/** A piece as the view keeps it: its element, where it stands and whose it is. */
interface PieceOnBoard {
  readonly element: HTMLElement;
  square: Square;
  readonly color: Color;
}

export function createBoardView(
  options: { orientation?: Orientation; appearance?: Appearance } = {},
): BoardView {
  let orientation = options.orientation ?? 'white';

  const element = div('board');
  setAttributes(element, { role: 'img', 'aria-label': 'Chess board' });

  const squaresLayer = div('board__squares');
  const piecesLayer = div('board__pieces');
  const arrowsLayer = svg('svg', { class: 'board__arrows', viewBox: '0 0 8 8' });
  for (const layer of [squaresLayer, piecesLayer, arrowsLayer])
    layer.setAttribute('aria-hidden', 'true');
  element.append(squaresLayer, piecesLayer, arrowsLayer);

  const squares = new Map<Square, HTMLElement>();
  FILES.forEach((file, fileIndex) => {
    RANKS.forEach((rank, rankIndex) => {
      const square = div(`square square--${(fileIndex + rankIndex) % 2 === 0 ? 'dark' : 'light'}`);
      square.dataset.square = `${file}${rank}`;
      squares.set(`${file}${rank}`, square);
      squaresLayer.append(square);
    });
  });

  // What is on the board. This is the state; classes and data attributes only reflect it.
  /** One element follows one piece for as long as it is on the board. */
  const pieces = new Map<Piece['id'], PieceOnBoard>();
  /** Captured pieces that are still fading out. */
  let leaving: HTMLElement[] = [];
  let settling: ReturnType<typeof setTimeout> | undefined;
  let arrow: { from: Square; to: Square; shaft: SVGElement; head: SVGElement } | undefined;
  let ghost: { element: HTMLElement; square: Square } | undefined;

  // What the visitor is doing with the pieces, while they are let to move them.
  let interaction: BoardInteraction | null = null;
  /** The piece picked up by a click: the next click says where it goes. */
  let chosen: PieceOnBoard | undefined;
  /** The press under way on a piece, which is a drag once the pointer has carried it. */
  let press:
    | {
        piece: PieceOnBoard;
        x: number;
        y: number;
        dragging: boolean;
        wasChosen: boolean;
        over: AbortController;
      }
    | undefined;
  /** A piece standing where it was put though it may not stay, and when it is to go back. */
  let astray: PieceOnBoard | undefined;
  let returning: ReturnType<typeof setTimeout> | undefined;

  const holdHighlight = exclusiveClass('square--highlight');
  const holdLastMove = exclusiveClass('square--last-move');
  const holdLifted = exclusiveClass('piece--lifted');
  const holdMoving = exclusiveClass('piece--moving');
  const holdSelected = exclusiveClass('square--selected');
  const holdHeld = exclusiveClass('piece--held');
  const holdDragging = exclusiveClass('piece--dragging');

  const pieceOn = (square: Square) => [...pieces.values()].find((piece) => piece.square === square);

  // Placement uses the `translate` property rather than `transform`, so that the stylesheet's
  // `scale` (a lifted or captured piece) grows a piece where it stands instead of flinging it.
  const place = (target: HTMLElement, square: Square): Cell => {
    const cell = squareCell(square, orientation);
    target.style.translate = `${cell.column * 100}% ${cell.row * 100}%`;
    return cell;
  };

  /** Aims the arrow's existing shapes, so that re-aiming it does not draw it afresh. */
  const aimArrow = () => {
    if (!arrow) return;
    const { shaft, head } = arrowGeometry(arrow.from, arrow.to, orientation);
    setAttributes(arrow.shaft, {
      x1: unit(shaft.x1),
      y1: unit(shaft.y1),
      x2: unit(shaft.x2),
      y2: unit(shaft.y2),
    });
    setAttributes(arrow.head, {
      points: head.map(({ x, y }) => `${unit(x)},${unit(y)}`).join(' '),
    });
  };

  /** Puts everything where the current orientation says it goes. */
  const layOut = () => {
    for (const [name, square] of squares) {
      const { column, row } = place(square, name);
      // Coordinates run along the bottom and left edges, whichever way the board faces.
      if (row === 7) square.dataset.file = name[0];
      else delete square.dataset.file;
      if (column === 0) square.dataset.rank = name[1];
      else delete square.dataset.rank;
    }
    for (const piece of pieces.values()) place(piece.element, piece.square);
    if (ghost) place(ghost.element, ghost.square);
    aimArrow();
  };

  /**
   * Finishes the last animated change: captured pieces go, moving pieces settle. Whoever calls
   * this goes on to put every piece where it belongs, a piece that was astray among them.
   */
  const settle = () => {
    clearTimeout(settling);
    clearTimeout(returning);
    astray = undefined;
    for (const captured of leaving) captured.remove();
    leaving = [];
    holdMoving([]);
  };

  const clearAnnotations = () => {
    holdHighlight([]);
    holdLifted([]);
    arrow = undefined;
    arrowsLayer.replaceChildren();
    ghost?.element.remove();
    ghost = undefined;
  };

  // Moving the pieces by hand ---------------------------------------------------------------

  /** Picks `piece` up, for its next click to say where it goes; with none, puts it down. */
  const choose = (piece?: PieceOnBoard) => {
    chosen = piece;
    holdSelected([piece && squares.get(piece.square)]);
    holdHeld([piece?.element]);
  };

  /** Slides `piece` onto `square` at the pace of a hand, not that of the demonstration. */
  const put = (piece: PieceOnBoard, square: Square) => {
    element.style.setProperty('--move-ms', `${HAND_MS}ms`);
    place(piece.element, square);
  };

  /** Sends the piece that may not stay where it was put back to its own square. */
  const sendBack = () => {
    clearTimeout(returning);
    if (astray) put(astray, astray.square);
    astray = undefined;
  };

  /** Puts `piece` down on `to` and asks whether it may stay there. */
  const tryMove = (piece: PieceOnBoard, to: Square) => {
    const from = piece.square;
    sendBack();
    choose();
    put(piece, to);
    if (interaction?.attempt(from, to)) return;
    // It is seen to land where it was put before it goes back.
    astray = piece;
    returning = setTimeout(sendBack, REFUSED_FOR_MS);
  };

  /** The square under the pointer, if the pointer is over the board. */
  const squareUnder = ({ clientX, clientY }: PointerEvent): Square | undefined => {
    const { left, top, width } = element.getBoundingClientRect();
    const side = width / 8;
    return cellSquare(
      { column: Math.floor((clientX - left) / side), row: Math.floor((clientY - top) / side) },
      orientation,
    );
  };

  /** Ends the press under way, wherever the pointer is. */
  const letGo = () => {
    press?.over.abort();
    press = undefined;
    holdDragging([]);
  };

  const onDrag = (event: PointerEvent) => {
    if (!press) return;
    const carried = Math.hypot(event.clientX - press.x, event.clientY - press.y);
    if (!press.dragging && carried < DRAG_SLOP) return;
    press.dragging = true;
    holdDragging([press.piece.element]);
    // Under the pointer by its middle, measured in pixels from the board's corner.
    const { left, top, width } = element.getBoundingClientRect();
    const half = width / 16;
    press.piece.element.style.translate = `${event.clientX - left - half}px ${event.clientY - top - half}px`;
  };

  const onRelease = (event: PointerEvent) => {
    if (!press) return;
    const { piece, dragging, wasChosen } = press;
    letGo();
    if (!dragging) {
      // A click: it picked the piece up, unless it was picked up already, when it puts it down.
      if (wasChosen) choose();
      return;
    }
    const to = event.type === 'pointerup' ? squareUnder(event) : undefined;
    if (to && to !== piece.square) {
      tryMove(piece, to);
    } else {
      choose();
      put(piece, piece.square);
    }
  };

  element.addEventListener('pointerdown', (event) => {
    if (!interaction || press || event.button !== 0) return;
    const square = squareUnder(event);
    const piece = square && pieceOn(square);
    if (piece?.color === interaction.color) {
      const over = new AbortController();
      press = {
        piece,
        x: event.clientX,
        y: event.clientY,
        dragging: false,
        wasChosen: piece === chosen,
        over,
      };
      choose(piece);
      // The pointer may leave the board with the piece: the window hears where it goes.
      window.addEventListener('pointermove', onDrag, { signal: over.signal });
      window.addEventListener('pointerup', onRelease, { signal: over.signal });
      window.addEventListener('pointercancel', onRelease, { signal: over.signal });
    } else if (chosen && square) {
      tryMove(chosen, square);
    } else {
      choose();
    }
  });

  // The shake is over when its animation is — not when one on a square or an arrow is.
  element.addEventListener('animationend', (event) => {
    if (event.target === element) element.classList.remove('board--shaking');
  });

  /**
   * Hands the stylesheet the look to draw: `--piece-wk` and the rest for the artwork,
   * `--board-light` and the rest for the colours. It names no file and no colour of its own.
   */
  const dress = ({ pieces, board }: Appearance) => {
    // Named on the element for whoever inspects the page; nothing is styled by these.
    element.dataset.pieces = pieces.id;
    element.dataset.theme = board.id;
    for (const [kind, image] of Object.entries(pieces.artwork)) {
      element.style.setProperty(`--piece-${kind}`, `url(${JSON.stringify(image)})`);
    }
    for (const [name, color] of Object.entries(board.colors)) {
      element.style.setProperty(`--board-${name}`, color);
    }
  };

  layOut();
  dress(options.appearance ?? DEFAULT_APPEARANCE);

  return {
    element,

    get orientation() {
      return orientation;
    },

    setPosition(position, { lastMove, durationMs = 0 } = {}) {
      settle();
      clearAnnotations();
      element.style.setProperty('--move-ms', `${durationMs}ms`);
      const animated = durationMs > 0;

      const moving: HTMLElement[] = [];
      const present = new Set<Piece['id']>();
      for (const [square, { id, color, type }] of position) {
        present.add(id);
        let piece = pieces.get(id);
        if (!piece) {
          piece = { element: div('piece'), square, color };
          piece.element.dataset.piece = id;
          piece.element.dataset.color = color;
          pieces.set(id, piece);
          piecesLayer.append(piece.element);
        } else if (animated && piece.square !== square) {
          moving.push(piece.element);
        }
        piece.square = square;
        // One class per kind — `wk`, `bb` — since `b` alone is both "black" and "bishop".
        piece.element.className = `piece piece--${color}${type}`;
        piece.element.dataset.square = square;
        place(piece.element, square);
      }

      for (const [id, piece] of pieces) {
        if (present.has(id)) continue;
        pieces.delete(id);
        if (!animated) {
          piece.element.remove();
          continue;
        }
        // It fades where it was taken, but no longer stands there: the capturing piece does.
        delete piece.element.dataset.square;
        piece.element.classList.add('piece--captured');
        leaving.push(piece.element);
      }

      holdMoving(moving);
      holdLastMove(lastMove ? [squares.get(lastMove.from), squares.get(lastMove.to)] : []);
      if (animated) settling = setTimeout(settle, durationMs);
    },

    highlight(square) {
      holdHighlight([squares.get(square)]);
      holdLifted([pieceOn(square)?.element]);
    },

    showArrow(from, to, { durationMs = 0 } = {}) {
      element.style.setProperty('--arrow-ms', `${durationMs}ms`);
      const shaft = svg('line', { class: 'arrow__shaft', pathLength: 1 });
      const head = svg('polygon', { class: 'arrow__head' });
      const group = svg('g', { class: 'arrow', 'data-from': from, 'data-to': to });
      group.append(shaft, head);
      arrow = { from, to, shaft, head };
      aimArrow();
      arrowsLayer.replaceChildren(group);
    },

    showGhost({ color, type }, square) {
      const shade = div(`ghost piece--${color}${type}`);
      shade.dataset.square = square;
      place(shade, square);
      ghost?.element.remove();
      ghost = { element: shade, square };
      piecesLayer.append(shade);
    },

    clearAnnotations,

    shake() {
      // Taking the class away and having the browser look lets the same shake start afresh.
      element.classList.remove('board--shaking');
      void element.offsetWidth;
      element.classList.add('board--shaking');
    },

    setInteraction(next) {
      // Whatever the visitor had in hand goes back where it stood.
      const dragged = press?.dragging ? press.piece : undefined;
      letGo();
      choose();
      sendBack();
      if (dragged) put(dragged, dragged.square);

      interaction = next;
      if (next) element.dataset.movable = next.color;
      else delete element.dataset.movable;
    },

    setOrientation(next) {
      if (next === orientation) return;
      orientation = next;
      // A turn is not a move: nothing slides, and anything mid-slide arrives at once.
      settle();
      element.style.setProperty('--move-ms', '0ms');
      layOut();
    },

    setAppearance: dress,
  };
}
