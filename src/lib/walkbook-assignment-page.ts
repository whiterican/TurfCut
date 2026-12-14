type NumberedBook = { id: string; number: number };

/** Staff roster navigation only; the order and access come from the existing job query. */
export function walkbookAssignmentPage(books: readonly NumberedBook[], perPage: number, pageRaw: unknown, bookRaw: unknown) {
  const pages = Math.max(1, Math.ceil(books.length / perPage));
  const requestedPage = typeof pageRaw === "string" && /^\d{1,6}$/.test(pageRaw) ? Number(pageRaw) : 1;
  const currentPage = Math.min(pages, Math.max(1, requestedPage));
  if (bookRaw === undefined) return { page: currentPage, pages, selected: null, issue: null };
  // Book numbers are positive PostgreSQL Ints. Treat padding as harmless but reject query arrays.
  const raw = typeof bookRaw === "string" ? bookRaw.trim() : "";
  const number = /^\d{1,10}$/.test(raw) ? Number(raw) : 0;
  if (number < 1 || number > 2_147_483_647) return { page: currentPage, pages, selected: null, issue: "Enter a valid walkbook number." };
  const index = books.findIndex((book) => book.number === number);
  if (index === -1) return { page: currentPage, pages, selected: null, issue: `No walkbook numbered ${number} on this job.` };
  return { page: Math.floor(index / perPage) + 1, pages, selected: books[index], issue: null };
}
