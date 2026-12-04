/**
 * Picks a font size so that NetHack's 80 by 24 screen fills the window.
 *
 * A tile fills its terminal cell, and a monospace cell is about half as wide as
 * it is tall, so extra letter spacing widens the cell towards square.
 */

const COLS = 80;
const ROWS = 24;
/** Height of the bar above the game. */
const BAR_HEIGHT = 44;
/** Cell width and height per pixel of font size, for common monospace faces. */
const CHAR_WIDTH = 0.6;
const CHAR_HEIGHT = 1.2;
/** Extra cell width per pixel of font size. */
const SPACING = 0.45;
const MIN_FONT = 8;
const MAX_FONT = 48;

export function fitDisplay(width: number, height: number) {
  const byWidth = width / (COLS * (CHAR_WIDTH + SPACING));
  const byHeight = (height - BAR_HEIGHT) / (ROWS * CHAR_HEIGHT);
  const fontSize = Math.max(
    MIN_FONT,
    Math.min(MAX_FONT, Math.floor(Math.min(byWidth, byHeight))),
  );
  return {
    fontSize,
    lineHeight: 1,
    letterSpacing: Math.floor(fontSize * SPACING),
  };
}
