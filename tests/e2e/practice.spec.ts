import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import {
  arriveAt,
  boardOn,
  box,
  centre,
  controlsOn,
  ITALIAN_GAME,
  movesOn,
  PHONE,
  pieceFrom,
  squareOn,
} from './support.ts';

declare global {
  interface Window {
    /** Set by `countShakes`: how many times the board has started to shake. */
    shakes: number;
  }
}

const practiceOn = (page: Page) => page.getByRole('group', { name: 'Play this opening' });
const startOn = (page: Page) => practiceOn(page).getByRole('button', { name: 'Play this Opening' });
const cancelOn = (page: Page) => practiceOn(page).getByRole('button', { name: 'Cancel' });
const statusOn = (page: Page) => practiceOn(page).getByRole('status');
const ghostOn = (page: Page) => boardOn(page).locator('.ghost');
const markedOn = (page: Page) => boardOn(page).locator('.square--highlight');

/** Opens the Italian Game and starts to play it, as White unless told otherwise. */
async function startPlaying(page: Page, as: 'As White' | 'As Black' = 'As White') {
  await arriveAt(page, ITALIAN_GAME);
  await practiceOn(page).getByRole('combobox', { name: 'Play as' }).selectOption({ label: as });
  await startOn(page).click();
  await expect(statusOn(page)).toContainText('Round 1 of 3');
}

/** Picks the piece on `from` up with the mouse and puts it down on `to`. */
async function drag(page: Page, from: string, to: string) {
  const start = await centre(squareOn(page, from));
  const end = await centre(squareOn(page, to));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await page.mouse.up();
}

/** Clicks the piece on `from`, then the square `to`. */
async function clickMove(page: Page, from: string, to: string) {
  for (const name of [from, to]) {
    const { x, y } = await centre(squareOn(page, name));
    await page.mouse.click(x, y);
  }
}

/** White's three moves of the Italian Game, each made with `make` once Black has replied. */
async function playWhite(
  page: Page,
  make: (page: Page, from: string, to: string) => Promise<void>,
) {
  await make(page, 'e2', 'e4');
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  await make(page, 'g1', 'f3');
  await expect(pieceFrom(page, 'b8')).toHaveAttribute('data-square', 'c6');
  await make(page, 'f1', 'c4');
  await expect(pieceFrom(page, 'f1')).toHaveAttribute('data-square', 'c4');
}

/** Counts, inside the page, every time the board starts to shake. */
async function countShakes(page: Page) {
  await page.evaluate(() => {
    window.shakes = 0;
    const board = document.querySelector('.board');
    board?.addEventListener('animationstart', (event) => {
      // A refusal is two animations at once, of which one is the shake.
      if (event.target === board && (event as AnimationEvent).animationName === 'board-shake') {
        window.shakes += 1;
      }
    });
  });
}

test('the bar sits right under the board, as wide as the board', async ({ page }) => {
  await arriveAt(page, ITALIAN_GAME);

  const board = await box(boardOn(page));
  const bar = await box(practiceOn(page));

  expect(bar.x).toBeCloseTo(board.x, 0);
  expect(bar.width).toBeCloseTo(board.width, 0);
  expect(bar.y).toBeGreaterThanOrEqual(board.y + board.height);
  expect(bar.y - (board.y + board.height)).toBeLessThan(24);
  await expect(practiceOn(page)).toBeInViewport({ ratio: 1 });
  await expect(boardOn(page)).toBeInViewport({ ratio: 1 });
});

test('until an opening is chosen there is nothing to play, and the board has the bar’s room', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'Most played openings' })).toBeVisible();

  await expect(startOn(page)).toBeHidden();
  // The board reaches the bottom of its frame: no room is kept for a bar that is not there.
  const board = await box(boardOn(page));
  const frame = await box(page.locator('.stage__board'));
  expect(Math.min(frame.width, frame.height) - board.width).toBeLessThan(1);
});

test('the first round shows each move with a ghost, and a move made is answered', async ({
  page,
}) => {
  await startPlaying(page);

  // The pawn is marked, and its ghost stands on e4.
  await expect(markedOn(page)).toHaveAttribute('data-square', 'e2');
  await expect(ghostOn(page)).toHaveAttribute('data-square', 'e4');
  const ghost = await centre(ghostOn(page));
  const e4 = await centre(squareOn(page, 'e4'));
  expect(ghost.x).toBeCloseTo(e4.x, 0);
  expect(ghost.y).toBeCloseTo(e4.y, 0);

  await drag(page, 'e2', 'e4');

  // The pawn stays where it was put, Black replies unasked, and the next move is shown.
  await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e4');
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  await expect(ghostOn(page)).toHaveAttribute('data-square', 'f3');
  await expect(markedOn(page)).toHaveAttribute('data-square', 'g1');
  await expect
    .poll(async () => (await centre(pieceFrom(page, 'e2'))).y)
    .toBeCloseTo((await centre(squareOn(page, 'e4'))).y, 0);
});

test('a wrong move is told off: the board shakes and the piece goes back', async ({ page }) => {
  await startPlaying(page);
  await countShakes(page);

  await drag(page, 'd2', 'd4');

  await expect.poll(() => page.evaluate(() => window.shakes)).toBe(1);
  await expect(statusOn(page)).toContainText('That is not the move');
  await expect(pieceFrom(page, 'd2')).toHaveAttribute('data-square', 'd2');
  const home = await centre(squareOn(page, 'd2'));
  await expect.poll(async () => (await centre(pieceFrom(page, 'd2'))).y).toBeCloseTo(home.y, 0);
  // The board comes to rest where it was, and nothing was played.
  await expect(boardOn(page)).not.toHaveClass(/board--shaking/);
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e7');

  // The right piece on the wrong square is as wrong.
  await drag(page, 'e2', 'e3');
  await expect.poll(() => page.evaluate(() => window.shakes)).toBe(2);

  // And the move is still there to be made.
  await drag(page, 'e2', 'e4');
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  expect(await page.evaluate(() => window.shakes)).toBe(2);
});

test('three rounds, with less help each time, and then it is over', async ({ page }) => {
  await startPlaying(page);

  // Round 1: dragged, following the ghost.
  await playWhite(page, drag);

  // Round 2: the pieces are set up again, the piece to move is marked, and there is no ghost.
  await expect(statusOn(page)).toContainText('Round 2 of 3');
  await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e2');
  await expect(markedOn(page)).toHaveAttribute('data-square', 'e2');
  await expect(ghostOn(page)).toHaveCount(0);
  await playWhite(page, clickMove);

  // Round 3: nothing is marked — and a wrong move is still a wrong move.
  await expect(statusOn(page)).toContainText('Round 3 of 3');
  await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e2');
  await expect(markedOn(page)).toHaveCount(0);
  await expect(ghostOn(page)).toHaveCount(0);
  await countShakes(page);
  await clickMove(page, 'g1', 'f3');
  await expect.poll(() => page.evaluate(() => window.shakes)).toBe(1);
  await expect(pieceFrom(page, 'g1')).toHaveAttribute('data-square', 'g1');
  await playWhite(page, drag);

  // Over: the bar says so and offers the opening again, and the player has its controls back.
  await expect(statusOn(page)).toContainText('Played three times through');
  await expect(startOn(page)).toBeVisible();
  await expect(cancelOn(page)).toBeHidden();
  await expect(controlsOn(page).getByRole('button', { name: 'Play again' })).toBeEnabled();
  await expect(boardOn(page)).not.toHaveAttribute('data-movable');
});

test('as Black, the board is turned round and White moves first', async ({ page }) => {
  await startPlaying(page, 'As Black');

  // Black is at the bottom: a1 is in the top right-hand corner.
  const board = await box(boardOn(page));
  const a1 = await box(squareOn(page, 'a1'));
  expect(a1.x + a1.width).toBeCloseTo(board.x + board.width, 0);
  expect(a1.y).toBeCloseTo(board.y, 0);

  // White's pawn goes to e4 by itself, and Black's reply is shown.
  await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e4');
  await expect(ghostOn(page)).toHaveAttribute('data-square', 'e5');
  await drag(page, 'e7', 'e5');
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  await expect(pieceFrom(page, 'g1')).toHaveAttribute('data-square', 'f3');

  // A white piece is not Black's to move.
  await drag(page, 'd2', 'd4');
  await expect(pieceFrom(page, 'd2')).toHaveAttribute('data-square', 'd2');

  await cancelOn(page).click();
  const turnedBack = await box(squareOn(page, 'a1'));
  expect(turnedBack.x).toBeCloseTo(board.x, 0);
  expect(turnedBack.y + turnedBack.height).toBeCloseTo(board.y + board.height, 0);
});

test('the player’s controls are out of use, and the list keeps the moves to come to itself', async ({
  page,
}) => {
  await startPlaying(page);
  const controls = controlsOn(page);
  const listed = (name: string) => movesOn(page).locator('.move', { hasText: name });

  for (const name of ['Restart', 'Step back', 'Play', 'Step forward', 'Jump to end']) {
    await expect(controls.getByRole('button', { name, exact: true })).toBeDisabled();
  }
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('End');
  await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e2');
  await expect(listed('Nf3')).toBeHidden();
  await expect(listed('Bc4')).toBeHidden();

  // A move that has been made is written down.
  await drag(page, 'e2', 'e4');
  await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  await expect(listed('e4')).toBeVisible();
  await expect(listed('e5')).toBeVisible();
  await expect(listed('Nf3')).toBeHidden();

  // Cancelled, everything is as it was: the list whole, the controls in use, nothing to pick up.
  await cancelOn(page).click();
  await expect(listed('Bc4')).toBeVisible();
  await expect(controls.getByRole('button', { name: 'Play', exact: true })).toBeEnabled();
  await expect(startOn(page)).toBeFocused();
  await drag(page, 'g1', 'f3');
  await expect(pieceFrom(page, 'g1')).toHaveAttribute('data-square', 'g1');
});

test('choosing another opening ends the rounds', async ({ page }) => {
  await startPlaying(page);

  await page.goBack();
  await page.goForward();
  await page.getByRole('button', { name: 'Next line', exact: false }).click();

  await expect(cancelOn(page)).toBeHidden();
  await expect(startOn(page)).toBeVisible();
  await expect(boardOn(page)).not.toHaveAttribute('data-movable');
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`an opening being played passes the automated accessibility checks, in ${colorScheme} colours`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await startPlaying(page);
    await drag(page, 'd2', 'd4');
    await expect(statusOn(page)).toContainText('That is not the move');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();

    expect(results.violations.map(({ id, help }) => `${id}: ${help}`)).toEqual([]);
  });
}

test('where less motion is asked for, the board does not move when a move is wrong', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await startPlaying(page);
  const lefts = page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const seen: number[] = [];
        const board = document.querySelector('.board') as HTMLElement;
        const look = () => {
          seen.push(Math.round(board.getBoundingClientRect().left));
          if (seen.length < 40) requestAnimationFrame(look);
          else resolve(seen);
        };
        look();
      }),
  );

  await drag(page, 'd2', 'd4');

  await expect(statusOn(page)).toContainText('That is not the move');
  expect(new Set(await lefts).size).toBe(1);
  await expect(pieceFrom(page, 'd2')).toHaveAttribute('data-square', 'd2');
});

test.describe('on a phone', () => {
  test.use(PHONE);

  test('the bar is under the board and above the moves, and nothing spills sideways', async ({
    page,
  }) => {
    await startPlaying(page);
    const viewport = page.viewportSize() ?? { width: 0, height: 0 };

    const board = await box(boardOn(page));
    const bar = await box(practiceOn(page));
    const moves = await box(movesOn(page));
    const controls = await box(controlsOn(page));

    expect(board.width).toBeGreaterThan(viewport.width * 0.85);
    expect(bar.y).toBeGreaterThanOrEqual(board.y + board.height);
    expect(bar.y + bar.height).toBeLessThanOrEqual(controls.y);
    expect(moves.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    const cancel = await box(cancelOn(page));
    expect(cancel.x + cancel.width).toBeLessThanOrEqual(viewport.width);
    expect(cancel.height).toBeGreaterThanOrEqual(40);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
      ),
    ).toBe(false);
  });

  test('a piece is moved by tapping it and then its square', async ({ page }) => {
    await startPlaying(page);

    for (const name of ['e2', 'e4']) {
      const { x, y } = await centre(squareOn(page, name));
      await page.touchscreen.tap(x, y);
    }

    await expect(pieceFrom(page, 'e2')).toHaveAttribute('data-square', 'e4');
    await expect(pieceFrom(page, 'e7')).toHaveAttribute('data-square', 'e5');
  });
});
