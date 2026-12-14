import { describe, expect, it } from "vitest";
import { walkbookAssignmentPage } from "./walkbook-assignment-page";

const books = [
  { id: "first", number: 4 },
  { id: "second", number: 8 },
  { id: "third", number: 12 },
  { id: "last", number: 25 },
];

describe("staff walkbook assignment navigation", () => {
  it("finds the numbered book on its existing list page, not a page inferred from its number", () => {
    expect(walkbookAssignmentPage(books, 2, "1", " 0012 ")).toEqual({ pages: 2, page: 2, selected: books[2], issue: null });
    expect(walkbookAssignmentPage(books, 2, "2", "4").page).toBe(1);
  });

  it("keeps the current page and explains an unknown book number", () => {
    expect(walkbookAssignmentPage(books, 2, "2", "3")).toEqual({
      pages: 2, page: 2, selected: null, issue: "No walkbook numbered 3 on this job.",
    });
  });

  const invalid: unknown[] = [["8", "12"], "", "0", "-2", "1e2", "12.5", "2147483648"];
  it.each(invalid.map((input) => ({ input })))("rejects invalid input $input without a match", ({ input }) => {
    expect(walkbookAssignmentPage(books, 2, "999", input)).toEqual({
      pages: 2, page: 2, selected: null, issue: "Enter a valid walkbook number.",
    });
  });

  it("preserves ordinary paging and the empty roster", () => {
    expect(walkbookAssignmentPage(books, 2, "2", undefined)).toEqual({ pages: 2, page: 2, selected: null, issue: null });
    expect(walkbookAssignmentPage([], 2, "999", undefined)).toEqual({ pages: 1, page: 1, selected: null, issue: null });
  });
});
