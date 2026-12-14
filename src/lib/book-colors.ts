/**
 * A walkbook's colour on the map of a job's walkbooks: seven hues, taken in turn by book number, so two books side
 * by side are told apart at a glance. A dot carries its book's number where there is room (crowded numbers are left
 * out until the map is zoomed in) and a tap on any dot names its book, so colour is never the only way to tell. Every hue takes white text at 4.5:1 or better
 * (book-colors.test.ts). These are not the outcome colours: that map is the console's.
 */
export const BOOK_HUES = ["#5b3fa8", "#0f766e", "#b45309", "#be185d", "#1d4ed8", "#4d7c0f", "#334155"] as const;
export const BOOK_INK = "#ffffff";

export const bookColor = (bookNumber: number): string => BOOK_HUES[(((Math.trunc(bookNumber) - 1) % BOOK_HUES.length) + BOOK_HUES.length) % BOOK_HUES.length];

/** A door not in the cut being previewed (outside the area, or not yet previewed): a quiet grey, so the books' colours stand out. */
export const UNCUT_DOOR = "#8b919c";
