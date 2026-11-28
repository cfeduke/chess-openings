import AxeBuilder from '@axe-core/playwright';
import { devices, type Locator, type Page } from '@playwright/test';
import { hashForOpening } from '../../src/routing.ts';
import { delaySetting } from '../../src/settings.ts';

export const boardOn = (page: Page) => page.getByRole('img', { name: 'Chess board' });

/** The piece that started the game on `home`, wherever it is now. */
export const pieceFrom = (page: Page, home: string) =>
  boardOn(page).locator(`.piece[data-piece="${home}"]`);

export const squareOn = (page: Page, name: string) =>
  boardOn(page).locator(`.square[data-square="${name}"]`);

export const movesOn = (page: Page) => page.getByRole('region', { name: 'Moves' });

export const catalogOn = (page: Page) => page.getByRole('navigation', { name: 'Openings' });

/** The tabs of the row called `name` in the catalog: `Collections`, or a collection's sections. */
export const tabsOn = (page: Page, name: string) =>
  catalogOn(page).getByRole('tablist', { name, exact: true }).getByRole('tab');

/** The tab of the collection called `name`, whether or not a search has put a number on it. */
export const collectionTabOn = (page: Page, name: string) =>
  tabsOn(page, 'Collections').filter({ hasText: name });

/** The tabs of the encyclopaedia's volumes, which are what the catalog opens on. */
export const volumeTabsOn = (page: Page) => tabsOn(page, 'ECO volumes');

/** The name of the opening on the board, above the board. */
export const openingNameOn = (page: Page) =>
  page.getByRole('region', { name: 'Board' }).getByRole('heading', { level: 2 });

/** The address of the site with an opening on the board. */
export const linkTo = (openingId: string) => `/${hashForOpening(openingId)}`;
export const ITALIAN_GAME = linkTo('italian-game');
export const NAJDORF = linkTo('sicilian-defense-najdorf-variation');

export const controlsOn = (page: Page) => page.getByRole('group', { name: 'Player controls' });

/** What `test.use` needs to run a spec on a phone. */
export const PHONE = { viewport: devices['iPhone 13'].viewport, hasTouch: true };

/**
 * Goes to the address of an opening and waits for it to be on the board. The openings are
 * fetched after the page is, so the page can be there a moment before the opening: a key
 * pressed in that moment would have nothing to act on.
 */
export async function arriveAt(page: Page, link: string) {
  await page.goto(link);
  await movesOn(page).getByRole('button').first().waitFor();
}

/**
 * Opens an opening and makes its first `moves` moves by hand, leaving it paused: a page that
 * holds still to be looked at, reached without waiting for anything to play.
 */
export async function stepInto(page: Page, link: string, moves: number) {
  await startWithDelay(page, 5000);
  await arriveAt(page, link);
  await page.keyboard.press('Space');
  for (let move = 0; move < moves; move++) await page.keyboard.press('ArrowRight');
}

/** Where an element is on the page. Fails if it is not rendered. */
export async function box(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (!bounds) throw new Error('element has no bounding box');
  return bounds;
}

export async function centre(locator: Locator) {
  const { x, y, width, height } = await box(locator);
  return { x: x + width / 2, y: y + height / 2 };
}

/**
 * Makes the site start with this delay between moves, as if the visitor had chosen it on an
 * earlier visit. Call before `page.goto`. It applies to every load of the page, so a spec about
 * the delay being remembered must not use it.
 */
export async function startWithDelay(page: Page, delayMs: number) {
  await page.addInitScript(([key, saved]) => localStorage.setItem(key, saved), [
    delaySetting.key,
    String(delayMs),
  ] as const);
}

/** Whether the page is wider than the window, so that it scrolls sideways. */
export const overflowsSideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);

/** Runs the axe accessibility checks over the page and returns what they object to. */
export async function violations(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return results.violations.map(
    ({ id, help, nodes }) => `${id}: ${help} (${nodes.map((node) => node.target).join(', ')})`,
  );
}

/** One thing that happened on the board, with what the rest of the page showed at that instant. */
export interface Beat {
  /** `highlight e2`, `arrow e2e4` or `move e2e4`. */
  what: string;
  /** The arrow on the board, as `e2e4`, or null. */
  arrow: string | null;
  /** The text of the move the move list's cursor is on. */
  cursor: string | null;
  /** The text of the move the move list marks as about to be made. */
  pending: string | null;
}

declare global {
  interface Window {
    beats: Beat[];
  }
}

/**
 * Records, inside the page, each beat of the demonstration the moment it happens. Checking
 * order from outside is a race against the clock; the page itself sees every change in turn.
 * Call before `page.goto`, and read the record with `beatsOn`.
 */
export async function recordBeats(page: Page) {
  await page.addInitScript(() => {
    window.beats = [];
    const squares = new Map<string, string>();
    let highlighted: string | undefined;
    let drawn: string | null = null;

    const text = (selector: string) => document.querySelector(selector)?.textContent ?? null;
    const arrowShown = () => {
      const arrow = document.querySelector<SVGElement>('.arrow');
      return arrow ? `${arrow.dataset.from}${arrow.dataset.to}` : null;
    };
    const record = (what: string) => {
      window.beats.push({
        what,
        arrow: arrowShown(),
        cursor: text('.move-list [aria-current="step"]'),
        pending: text('.move-list .move--pending'),
      });
    };

    new MutationObserver(() => {
      const highlight = document.querySelector<HTMLElement>('.square--highlight')?.dataset.square;
      if (highlight && highlight !== highlighted) record(`highlight ${highlight}`);
      highlighted = highlight;

      const arrow = arrowShown();
      if (arrow && arrow !== drawn) record(`arrow ${arrow}`);
      drawn = arrow;

      for (const piece of document.querySelectorAll<HTMLElement>('.piece[data-square]')) {
        const { piece: id = '', square = '' } = piece.dataset;
        const before = squares.get(id);
        if (before && before !== square) record(`move ${before}${square}`);
        squares.set(id, square);
      }
    }).observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'data-square'],
    });
  });
}

export const beatsOn = (page: Page) => page.evaluate(() => window.beats);
