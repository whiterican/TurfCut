/**
 * A walkbook's colour on the map of a job's walkbooks: eight hues, taken in turn by book number, so two books side
 * by side are told apart at a glance. Each dot also carries its book's number, so colour is never the only cue and
 * a ninth book sharing the first one's hue is still told from it. Every hue takes white text at 4.5:1 or better
 * (book-colors.test.ts). These are not the outcome colours: that map is the console's.
 */
export const BOOK_HUES = ["#5b3fa8", "#0f766e", "#b45309", "#be185d", "#1d4ed8", "#4d7c0f", "#9f1239", "#334155"] as const;
export const BOOK_INK = "#ffffff";

export const bookColor = (bookNumber: number): string => BOOK_HUES[(((Math.trunc(bookNumber) - 1) % BOOK_HUES.length) + BOOK_HUES.length) % BOOK_HUES.length];
