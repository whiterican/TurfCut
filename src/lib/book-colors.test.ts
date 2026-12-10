import { describe, expect, it } from "vitest";
import { BOOK_HUES, BOOK_INK, bookColor } from "./book-colors";

const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);

describe("walkbook colours on the map", () => {
  it("every hue takes its number in white at 4.5:1 or better", () => {
    for (const hue of BOOK_HUES) expect(ratio(hue, BOOK_INK), hue).toBeGreaterThanOrEqual(4.5);
  });
  it("no two hues are the same, and books next to each other in number differ", () => {
    expect(new Set(BOOK_HUES).size).toBe(BOOK_HUES.length);
    for (let n = 1; n < 40; n++) expect(bookColor(n)).not.toBe(bookColor(n + 1));
  });
  it("goes round after the last hue and copes with any number", () => {
    expect(bookColor(1)).toBe(BOOK_HUES[0]);
    expect(bookColor(BOOK_HUES.length + 1)).toBe(BOOK_HUES[0]);
    expect(BOOK_HUES).toContain(bookColor(0));
    expect(BOOK_HUES).toContain(bookColor(-3));
  });
});
