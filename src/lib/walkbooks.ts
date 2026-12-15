/**
 * File-to-walkbook (W1), the pure half: read an authorized CSV, keep each
 * row's address, its source record ID and every other column, put the
 * addresses in walking order and cut them into numbered walkbooks. Nothing
 * here touches the database.
 *
 * Caden decided (Nov 17 2026) to keep every column and the source record ID,
 * so the firm's return file can be matched. A voter or customer file carries
 * names, party, vote history and phone numbers: the most sensitive data in
 * the system. They are stored on the address row (sourceData), deleted with
 * it after 30 days, and never leave the importer, the purge and the staff
 * export: not to a worker's phone, not to matching, scoring or ranking
 * (CLAUDE.md rules 4 and 5; src/lib/walkbook-isolation.test.ts). Columns that
 * are only a liability (government ID numbers, birth dates, payment and
 * password columns) are never stored, whatever the file says. There is no
 * geocoder: a stop has a point on the map only when the file itself gave its
 * latitude and longitude.
 */

import { HIDDEN_CHARS, hasHiddenChars } from "@/lib/text-guard";

export const MAX_FILE_BYTES = 2_000_000;
export const MAX_ROWS = 10_000;
export const MAX_STOPS_PER_BOOK = 500;
export const DEFAULT_STOPS_PER_BOOK = 60;
/** Not-stored column names recorded per import; the rest are counted. */
export const MAX_DROPPED_SHOWN = 200;
/** Columns kept in a row's sourceData, and the most one value holds. */
export const MAX_STORED_COLUMNS = 60;
/** Columns a file may have at all (most are then stored, dropped by name, or over the stored cap). */
export const MAX_HEADER_COLUMNS = 500;
export const MAX_VALUE_CHARS = 500;
/** What a row's sourceData may weigh; the database refuses more than 16,384 bytes of its own JSON text, which spaces out a little. */
export const MAX_SOURCE_DATA_BYTES = 15_000;
/** Days until a file's names and addresses are deleted. */
export const RETENTION_DAYS = 30;
/** Books on one page of a job's walkbooks list, and on one page of its walk sheets: the two page numbers mean the same books. */
export const BOOKS_PER_PAGE = 25;

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export type CsvResult = { ok: true; rows: string[][]; lines: number[] } | { ok: false; reason: string };

/**
 * RFC 4180 CSV: quoted fields, doubled quotes inside them, commas and line
 * breaks inside quotes, CRLF or LF line ends, a leading byte-order mark.
 * Blank lines are skipped. `lines[i]` is the line of the file row i starts
 * on (the header is line 1), so a skipped row can be named the way the
 * uploader's spreadsheet numbers it. Stops at MAX_ROWS + 1 data rows (the
 * header plus one too many is enough to refuse the file).
 */
export function parseCsv(text: string): CsvResult {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  const lines: number[] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fieldStarted = false;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    row.push(field);
    if (!(row.length === 1 && row[0].trim() === "")) {
      rows.push(row);
      lines.push(rowLine);
    }
    row = [];
    field = "";
    fieldStarted = false;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else {
        if (c === "\n" || (c === "\r" && src[i + 1] !== "\n")) line++;
        field += c;
      }
      continue;
    }
    if (c === '"' && !fieldStarted) {
      quoted = true;
      fieldStarted = true;
    } else if (c === ",") {
      row.push(field);
      field = "";
      fieldStarted = false;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
      line++;
      rowLine = line;
      if (rows.length > MAX_ROWS + 1) return { ok: true, rows, lines };
    } else {
      field += c;
      fieldStarted = true;
    }
  }
  if (quoted) return { ok: false, reason: "The file ends inside a quoted field. Check that every opening quote has a closing one." };
  if (fieldStarted || row.length) endRow();
  return { ok: true, rows, lines };
}

// ---------------------------------------------------------------------------
// Columns: which header is which address part, which is the record ID; the rest are kept
// ---------------------------------------------------------------------------

export type AddressField = "line1" | "houseNumber" | "street" | "unit" | "city" | "state" | "zip" | "lat" | "lng";

/** Header names each address part answers to, compared with case, spaces and punctuation ignored. */
const ALIASES: Record<AddressField, readonly string[]> = {
  line1: ["address", "address1", "addressline1", "streetaddress", "residenceaddress", "residentialaddress", "line1", "addr", "addr1", "siteaddress", "propertyaddress", "homeaddress", "physicaladdress", "primaryaddress", "address01"],
  houseNumber: ["housenumber", "houseno", "housenum", "streetnumber", "streetno", "stnum", "addressnumber"],
  street: ["street", "streetname", "stname", "road"],
  unit: ["unit", "apt", "apartment", "aptnumber", "unitnumber", "suite", "address2", "addressline2", "line2", "addr2"],
  city: ["city", "town", "municipality", "residencecity", "residentialcity", "sitecity", "homecity", "physicalcity"],
  state: ["state", "st", "stateabbr", "statecode", "residencestate", "residentialstate", "sitestate", "homestate", "physicalstate"],
  zip: ["zip", "zipcode", "zip5", "postalcode", "postcode", "residencezip", "residentialzip", "sitezip", "homezip", "physicalzip"],
  lat: ["lat", "latitude"],
  lng: ["lng", "lon", "longitude"],
};

/** The source system's own id for a row, most specific first: Ecanvasser Contact ID, VanID, a voter file ID. A bare "id" is the last resort. */
const RECORD_ID_ALIASES: readonly string[] = ["vanid", "myvoterid", "contactid", "ecanvasserid", "ecanvassercontactid", "recordid", "sourceid", "externalid", "pdiid", "personid", "voterid", "statevoterid", "voterfileid", "id"];

const norm = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * Headers that are never stored: government ID numbers, birth dates, payment
 * and password columns. They are risk without use here (matching a return
 * file needs the record ID, not these), and Arizona protects several of them
 * by name.
 *
 * Matched on the header's words, not on a substring, so "Business Name" isn't
 * caught by "ssn": the header is split on punctuation and camelCase ("DateOf
 * Birth" -> date of birth), and a word matches an abbreviation exactly or
 * with digits after it ("SSN4"). Multi-word names ("Social Security",
 * "License Number") are matched on the squeezed header.
 */
const NEVER_WORD =
  /^(ssn|ssno|ss|sin|itin|tin|ein|nino|mbi|dob|yob|bday|dl|dln|dlnum|dlno|dlnumber|pin|pincode|pw|pwd|passcode|passwd|password|passphrase|token|secret|apikey|cvv|cvc|pan|expiry|expiration|expdate|expmonth|expyear|iban|aba|acct|account|born|birth|birthdate|birthday|dateofbirth|social|socsec|passport|routing|license|licence|lic|licnum|licno|card|cc|medicare|medicaid|alien)\d*$/;
// licno / licnum are words above, never squeezed substrings: "Public Notes" squeezes to "publicnotes" (see below).
const NEVER_SQUEEZED = ["accountno", "accountnumber", "acctno", "acctnumber", "bankaccount", "birthdate", "birthday", "birthdt", "birthmonth", "birthyear", "birthyr", "cardno", "cardnumber", "ccnum", "ccnumber", "creditcard", "dateofbirth", "driverlic", "driverslic", "governmentid", "govtid", "idnum", "idnumber", "last4", "lastfour", "licenceno", "licencenumber", "licenseno", "licensenum", "licensenumber", "socialsec", "socialsecurity", "socsec", "stateid", "taxid", "taxpayer", "yearborn", "apikey", "expdate", "expirationdate", "expmonth", "expyear", "medicaidid", "medicareno", "medicarenumber", "nationalid", "nationalinsurance"];
/** Squeezed headers matched only exactly, being short enough to sit inside ordinary words ("Plan Number" holds "anumber", "Exp Model" holds "expmo"). */
const NEVER_EXACT = ["dob", "dl", "ssn", "ss", "sin", "tin", "ein", "pin", "bday", "anumber", "dlno", "dlnum", "expmo", "expyr"];
export function isNeverStored(header: string): boolean {
  // A file's own column can't pose as what the importer writes (PARTIES_AT_DOOR): Turfcut's names are its own.
  if (header.trim().toLowerCase().startsWith("__turfcut")) return true;
  const words = header
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (words.some((w) => NEVER_WORD.test(w))) return true;
  const squeezed = words.join("");
  // "D.O.B" and "S.S.N." split into single letters; squeezed back they are the abbreviation, matched exactly (never as a substring: "Adobe").
  if (NEVER_EXACT.includes(squeezed)) return true;
  // Licence abbreviations run together in county files ("VOTERDLNUM", "LICNUMBER"), but not inside "Addl Notes" or "Public Notes".
  if (/(?<!ad)dln(um|o)/.test(squeezed) || /(?<!pub)licn(um|o)/.test(squeezed)) return true;
  return NEVER_SQUEEZED.some((x) => squeezed.includes(x));
}

/** Luhn check, for spotting a card number in a free-text column. */
function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1 && (d *= 2) > 9) d -= 9;
    sum += d;
  }
  return sum % 10 === 0;
}

/**
 * A value that looks like a Social Security number (123-45-6789) or a payment
 * card number (13-19 digits passing the Luhn check). A free-text column ("Notes")
 * can hold either; the value is left out rather than stored.
 */
const CARD_RUNS = [/(?<!\d)(?:\d[ ]?){13,19}(?!\d)/g, /(?<!\d)(?:\d-?){13,19}(?!\d)/g, /(?<!\d)(?:\d\.?){13,19}(?!\d)/g];
export function looksLikeGovIdOrCard(value: string): boolean {
  if (/(?<!\d)\d{3}[- .]\d{2}[- .]\d{4}(?!\d)/.test(value)) return true;
  // A bare nine digits next to a Social Security label ("SSN: 123456789", "Soc Sec No 123456789").
  if (/\b(ssn|ss|soc(ial)?\.?\s*sec(urity)?)\.?\s*(no\.?|num(ber)?|#)?\s*[:#=-]?\s*\d{9}(?!\d)/i.test(value)) return true;
  // One kind of separator a number ("4111 1111 1111 1111", "4111.1111.1111.1111"), so a pair of decimals
  // ("-104.9903 39.7392") isn't read as one; dots need two or more, so a single decimal isn't either.
  for (const re of CARD_RUNS) {
    for (const m of value.matchAll(re)) {
      const digits = m[0].replace(/\D/g, "");
      if (re === CARD_RUNS[2] && m[0].split(".").length < 3) continue;
      if (digits.length >= 13 && digits.length <= 19 && luhn(digits)) return true;
    }
  }
  return false;
}

export interface ColumnMap {
  /** The column index each address part comes from. */
  index: Partial<Record<AddressField, number>>;
  /** The column the source record ID comes from, if the file has one. */
  recordId?: number;
  /** The other columns that are stored, in file order: index and a clean, unique name. */
  stored: Array<{ at: number; name: string }>;
  /** Headers never stored (government ID, birth date, payment, password) and headers beyond the column cap. */
  dropped: string[];
}

export function mapColumns(headers: string[]): { ok: true; map: ColumnMap } | { ok: false; reason: string } {
  const index: Partial<Record<AddressField, number>> = {};
  const used = new Set<number>();
  for (const field of Object.keys(ALIASES) as AddressField[]) {
    for (const alias of ALIASES[field]) {
      const at = headers.findIndex((h, i) => !used.has(i) && norm(h) === alias);
      if (at >= 0) {
        index[field] = at;
        used.add(at);
        break;
      }
    }
  }
  // A bare "street" column with no house number column is the whole first line.
  if (index.line1 === undefined && index.street !== undefined && index.houseNumber === undefined) {
    index.line1 = index.street;
    delete index.street;
  }
  // A house number without a street (or the reverse) can't make a line.
  if (index.line1 !== undefined || index.houseNumber === undefined || index.street === undefined) {
    for (const f of ["houseNumber", "street"] as const) {
      if (index[f] !== undefined) {
        used.delete(index[f]!);
        delete index[f];
      }
    }
  }
  // A point needs both halves.
  if ((index.lat === undefined) !== (index.lng === undefined)) {
    for (const f of ["lat", "lng"] as const) {
      if (index[f] !== undefined) {
        used.delete(index[f]!);
        delete index[f];
      }
    }
  }
  const missing: string[] = [];
  if (index.line1 === undefined && index.houseNumber === undefined) missing.push("street address");
  if (index.city === undefined) missing.push("city");
  if (index.state === undefined) missing.push("state");
  if (index.zip === undefined) missing.push("ZIP code");
  if (missing.length) {
    return { ok: false, reason: `No ${listWords(missing)} column found. Name the columns (for example "address", "city", "state", "zip") in the file's first row.` };
  }
  // The record ID: the first alias present, most specific first.
  let recordId: number | undefined;
  for (const alias of RECORD_ID_ALIASES) {
    const found = headers.findIndex((h, i) => !used.has(i) && norm(h) === alias);
    if (found >= 0) {
      recordId = found;
      used.add(found);
      break;
    }
  }
  // Everything else is kept, with clean unique names, unless it is on the never-stored list or past the column cap.
  // Every name handed out is reserved, so "Notes, Notes, Notes (2)" can't give two columns the same key (one value
  // would silently overwrite the other). The unit column's own header is reserved too: a second line that isn't a
  // unit is stored under that name.
  const taken = new Set<string>(index.unit !== undefined ? [headerName(headers[index.unit]).toLowerCase()] : []);
  const stored: Array<{ at: number; name: string }> = [];
  const dropped: string[] = [];
  headers.forEach((h, i) => {
    if (used.has(i)) return;
    const name = headerName(h);
    if (isNeverStored(h)) return void dropped.push(name);
    if (stored.length >= MAX_STORED_COLUMNS) return void dropped.push(name);
    let unique = name;
    for (let n = 2; taken.has(unique.toLowerCase()); n++) unique = `${name} (${n})`;
    taken.add(unique.toLowerCase());
    stored.push({ at: i, name: unique });
  });
  const shown = dropped.length > MAX_DROPPED_SHOWN ? [...dropped.slice(0, MAX_DROPPED_SHOWN), `+${dropped.length - MAX_DROPPED_SHOWN} more`] : dropped;
  return { ok: true, map: { index, recordId, stored, dropped: shown } };
}

/** A dropped column's name as it is recorded: hidden characters out, at most 100 characters. */
function headerName(h: string): string {
  const t = h.replace(LONE_SURROGATE, "").replace(new RegExp(HIDDEN_CHARS.source, "gu"), "").replace(/\s+/g, " ").trim();
  if (!t) return "(unnamed)";
  return Array.from(t).length > 100 ? `${cutChars(t, 99)}…` : t;
}

function listWords(words: string[]): string {
  if (words.length < 2) return words.join("");
  return `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

// ---------------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------------

export interface AddressRow {
  /** The line of the file the row starts on (the header is line 1), as a spreadsheet numbers it. */
  rowNumber: number;
  line1: string;
  unit: string | null;
  city: string;
  state: string;
  zip: string;
  lat: number | null;
  lng: number | null;
  /** The source system's id for the row (a VanID, an Ecanvasser Contact ID); null when the file has none or it is blank. */
  sourceRecordId: string | null;
  /** Every other column of the row, header to value, empty values left out. Null when there are none. */
  sourceData: Record<string, string> | null;
}

export interface Skipped {
  rowNumber: number;
  reason: string;
}

export interface AddressFile {
  /** The file's party registration column, if it has one we recognize and it is stored (the header as written). */
  partyColumn?: string | null;
  /** With a party column: doors with someone registered with each (a door can count in several), and doors with none listed. */
  partyCounts?: { democratic: number; republican: number; unaffiliated: number; other: number; none: number } | null;
  rowCount: number;
  rows: AddressRow[];
  skipped: Skipped[];
  /** Headers not stored: government ID, birth date, payment and password columns, and columns past the cap or cut to fit a row. */
  dropped: string[];
  /** The headers kept in each row's sourceData, in file order. */
  storedColumns: string[];
  /** The header the record ID came from, or null. */
  recordIdColumn: string | null;
  /** Rows with a usable point from the file. */
  withPoint: number;
  /** Rows whose second address line wasn't a unit: it is kept as a column of its own, not as the unit (it may hold "C/O …"). */
  unitsLeftOff: number;
  /** The states the addresses are in, sorted (Arizona restricts voter-list data online). */
  states: string[];
  /** Values left out because they looked like a Social Security or card number (a free-text column can hold either). */
  valuesLeftOut: number;
}

/** A half of a surrogate pair on its own (an emoji cut in two): it can't be written as JSON or UTF-8, and would fail the whole import. */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
/** At most `n` characters, counted as people count them (an emoji is one), never cutting one in half. */
const cutChars = (t: string, n: number) => {
  const chars = Array.from(t);
  return chars.length > n ? chars.slice(0, n).join("") : t;
};
const clean = (s: string | undefined) => (s ?? "").replace(LONE_SURROGATE, "").replace(/\s+/g, " ").trim();

function readZip(raw: string): string | null {
  // ZIP+4 with or without the hyphen; a spreadsheet's number ("2138.0") too.
  const t = raw.replace(/\.0+$/, "");
  const m = /^(\d{3,5})(?:-?\d{4})?$/.exec(t);
  if (m && t.length === 9 && !t.includes("-")) return t.slice(0, 5);
  if (!m) return null;
  // Spreadsheets drop leading zeros (New England, New Jersey, Puerto Rico).
  return m[1].padStart(5, "0");
}

/**
 * A second address line is the unit only when it is shaped like one ("Apt 2",
 * "Unit 4B", "#3", "Ste 100", "2F"). Mailing files put other things there, a
 * name above all ("C/O Jane Doe", "Attn: …"); that value is kept as a column
 * of its own with the rest of the row's data, never as part of the address a
 * canvasser is sent to.
 */
const UNIT_WORDS = "apt|apartment|unit|ste|suite|bldg|building|fl|floor|rm|room|lot|spc|space|trlr|ph|penthouse|bsmt|basement|dept|no|num|number";
const UNIT_SHAPE = new RegExp(`^(?:(?:${UNIT_WORDS})\\.?\\s*#?\\s*(?:\\d[0-9a-z]{0,5}|[a-z]\\d{0,4})(?:-[0-9a-z]{1,6})?|#\\s*[0-9a-z]{1,6}(?:-[0-9a-z]{1,6})?|\\d{1,6}[a-z]?|[a-z]\\d{0,4}|\\d{1,3}(?:st|nd|rd|th)\\s+(?:fl|floor)|(?:upper|lower|rear|front|side|uppr|lowr|frnt))$`, "i");
export const isUnitShaped = (u: string) => UNIT_SHAPE.test(u);

function readCoord(raw: string, limit: number): number | null {
  if (!/^-?\d{1,3}(\.\d+)?$/.test(raw)) return null;
  const n = Number(raw);
  return Math.abs(n) <= limit ? n : null;
}

const stripHidden = new RegExp(HIDDEN_CHARS.source, "gu");
const bytes = (t: string) => new TextEncoder().encode(t).length;

/**
 * A row's other columns as header -> value: values trimmed and cut at
 * MAX_VALUE_CHARS, hidden and control characters out (a NUL can't be stored
 * as JSON), empty values left out. If the row would weigh more than
 * MAX_SOURCE_DATA_BYTES, columns are dropped from the end until it fits; the
 * names of any dropped are returned so the import can say so.
 */
export function buildSourceData(entries: ReadonlyArray<readonly [string, string]>, alreadyCut: ReadonlySet<string> = new Set()): { data: Record<string, string> | null; cut: string[]; leftOut: number } {
  const kept: Array<[string, string]> = [];
  let leftOut = 0;
  for (const [name, raw] of entries) {
    const v = cutChars(raw.replace(LONE_SURROGATE, "").replace(stripHidden, "").replace(/\s+/g, " ").trim(), MAX_VALUE_CHARS);
    if (!v) continue;
    // A free-text column can hold an SSN or a card number: that value is left out, and counted.
    if (looksLikeGovIdOrCard(v)) {
      leftOut++;
      continue;
    }
    kept.push([name, v]);
  }
  let size = 2 + kept.reduce((n, [k, v]) => n + bytes(JSON.stringify(k)) + bytes(JSON.stringify(v)) + 4, 0);
  const cut: string[] = [];
  // The heaviest value goes first (the later column of equals), so one long column doesn't push light ones out: a
  // column cut here goes from every row of the file (readAddressFile), so it should be the one that didn't fit.
  const weight = ([k, v]: [string, string]) => bytes(JSON.stringify(k)) + bytes(JSON.stringify(v)) + 4;
  while (size > MAX_SOURCE_DATA_BYTES && kept.length) {
    // A column already cut from an earlier row goes first: it leaves the file anyway, so cutting it costs nothing more.
    let at = kept.findIndex(([k]) => alreadyCut.has(k));
    if (at < 0) {
      at = kept.length - 1;
      for (let i = kept.length - 2; i >= 0; i--) if (weight(kept[i]) > weight(kept[at])) at = i;
    }
    const [entry] = kept.splice(at, 1);
    size -= weight(entry);
    cut.push(entry[0]);
  }
  return { data: kept.length ? Object.fromEntries(kept) : null, cut, leftOut };
}

/** Reads a whole file: CSV, columns, then each row's address, record ID and other columns. */
export function readAddressFile(text: string): { ok: true; file: AddressFile } | { ok: false; reason: string } {
  if (new TextEncoder().encode(text).length > MAX_FILE_BYTES) return { ok: false, reason: `The file is over ${MAX_FILE_BYTES / 1_000_000} MB. Split it, or keep only the address columns.` };
  const csv = parseCsv(text);
  if (!csv.ok) return csv;
  const lineOf = csv.lines;
  if (csv.rows.length < 2) return { ok: false, reason: "The file has no rows under its header." };
  const [headers, ...data] = csv.rows;
  // A real file has tens of columns; a header row of thousands is a mistake or an attack on the reader.
  if (headers.length > MAX_HEADER_COLUMNS) return { ok: false, reason: `The file has ${headers.length.toLocaleString("en-US")} columns. Keep it to ${MAX_HEADER_COLUMNS} or fewer.` };
  if (data.length > MAX_ROWS) return { ok: false, reason: `The file has more than ${MAX_ROWS.toLocaleString("en-US")} rows. Split it into smaller files.` };
  const mapped = mapColumns(headers);
  if (!mapped.ok) return mapped;
  const { index } = mapped.map;
  const at = (r: string[], f: AddressField) => (index[f] === undefined ? "" : clean(r[index[f]!]));

  const rows: AddressRow[] = [];
  const skipped: Skipped[] = [];
  const seen = new Set<string>();
  // Every party registered at each door, across all of the file's rows for it: a file has a row per voter, and only
  // the first row at an address is kept, so the household's other voters are counted here before theirs is skipped.
  const partyAt = partyColumnIndex(headers, data);
  const partiesByDoor = new Map<string, Set<PartyClass>>();
  const seenIds = new Set<string>();
  const cutNames = new Set<string>();
  let unitsLeftOff = 0;
  let valuesLeftOut = 0;
  const unitHeader = index.unit !== undefined ? headerName(headers[index.unit]) : null;
  data.forEach((r, i) => {
    const rowNumber = lineOf[i + 1];
    const line1 = index.line1 !== undefined ? at(r, "line1") : clean(`${at(r, "houseNumber")} ${at(r, "street")}`);
    let unit = at(r, "unit");
    // A second line that isn't a unit stays in the row's data, under its own header.
    let notAUnit: string | null = null;
    if (unit && !isUnitShaped(unit)) {
      notAUnit = unit;
      unit = "";
      unitsLeftOff++;
    }
    const city = at(r, "city");
    const state = at(r, "state").toUpperCase();
    const zipRaw = at(r, "zip");
    if (!line1) return skipped.push({ rowNumber, reason: "No street address." });
    if ([line1, unit, city].some((t) => hasHiddenChars(t))) return skipped.push({ rowNumber, reason: "The address has hidden characters." });
    if (line1.length > 200) return skipped.push({ rowNumber, reason: "The street address is over 200 characters." });
    if (unit.length > 50) return skipped.push({ rowNumber, reason: "The unit is over 50 characters." });
    if (!city || city.length > 100) return skipped.push({ rowNumber, reason: city ? "The city is over 100 characters." : "No city." });
    if (!/^[A-Z]{2}$/.test(state)) return skipped.push({ rowNumber, reason: "The state isn't a two-letter code." });
    const zip = readZip(zipRaw);
    if (!zip) return skipped.push({ rowNumber, reason: "The ZIP code isn't five digits." });
    const key = addressKey({ line1, unit, zip });
    const addParty = () => {
      if (partyAt === null) return;
      const set = partiesByDoor.get(key) ?? new Set<PartyClass>();
      const cls = readPartyClass(clean(r[partyAt] ?? ""));
      if (cls) set.add(cls);
      partiesByDoor.set(key, set);
    };
    // Another voter at a door already kept: their party counts for the door, though their row isn't kept.
    if (seen.has(key)) {
      addParty();
      return skipped.push({ rowNumber, reason: "Same address as an earlier row." });
    }
    let sourceRecordId: string | null = null;
    if (mapped.map.recordId !== undefined) {
      const id = clean(r[mapped.map.recordId]);
      if (id.length > 100 || hasHiddenChars(id)) return skipped.push({ rowNumber, reason: "The record ID is over 100 characters or has hidden characters." });
      if (id) {
        if (seenIds.has(id)) return skipped.push({ rowNumber, reason: "Same record ID as an earlier row." });
        seenIds.add(id);
        sourceRecordId = id;
      }
    }
    seen.add(key);
    addParty();
    let lat: number | null = null;
    let lng: number | null = null;
    if (index.lat !== undefined) {
      lat = readCoord(at(r, "lat"), 90);
      lng = readCoord(at(r, "lng"), 180);
      if (lat === null || lng === null) lat = lng = null;
    }
    const extra = mapped.map.stored.map((c) => [c.name, r[c.at] ?? ""] as const);
    if (notAUnit && unitHeader) extra.push([unitHeader, notAUnit]);
    const sd = buildSourceData(extra, cutNames);
    for (const c of sd.cut) cutNames.add(c);
    valuesLeftOut += sd.leftOut;
    rows.push({ rowNumber, line1, unit: unit || null, city, state, zip, lat, lng, sourceRecordId, sourceData: sd.data });
  });
  if (!rows.length) {
    const first = skipped[0];
    return { ok: false, reason: `No row in the file has a usable address${first ? ` (line ${first.rowNumber}: ${first.reason})` : ""}.` };
  }
  // A column cut to make one row fit goes from every row: the import lists it as not stored, and that must be true.
  if (cutNames.size) {
    for (const row of rows) {
      if (!row.sourceData) continue;
      for (const name of cutNames) delete row.sourceData[name];
      if (!Object.keys(row.sourceData).length) row.sourceData = null;
    }
  }
  // After any cut, so it is never what a cut removes. Empty text: no voter at the door has a party listed. Not when the
  // party column itself is one the import doesn't store (past the column cap, or cut to fit a row): the import says
  // that column wasn't kept, and that must be true of its contents too.
  const partyName = partyAt !== null ? headerName(headers[partyAt]) : null;
  const partyKept = partyName !== null && mapped.map.stored.some((c) => c.at === partyAt && !cutNames.has(c.name));
  const partyCounts = { democratic: 0, republican: 0, unaffiliated: 0, other: 0, none: 0 };
  if (partyKept) {
    for (const row of rows) {
      const set = partiesByDoor.get(addressKey(row)) ?? new Set<PartyClass>();
      row.sourceData = { ...(row.sourceData ?? {}), [PARTIES_AT_DOOR]: [...set].sort().join(",") };
      if (!set.size) partyCounts.none++;
      for (const c of set) partyCounts[c]++;
    }
  }
  const dropped = [...mapped.map.dropped, ...[...cutNames].filter((n) => !mapped.map.dropped.includes(n))];
  return {
    ok: true,
    file: {
      partyColumn: partyKept ? partyName : null,
      partyCounts: partyKept ? partyCounts : null,
      rowCount: data.length,
      rows,
      skipped,
      dropped,
      storedColumns: mapped.map.stored.map((c) => c.name).filter((n) => !cutNames.has(n)),
      recordIdColumn: mapped.map.recordId !== undefined ? headerName(headers[mapped.map.recordId]) : null,
      withPoint: rows.filter((r) => r.lat !== null).length,
      unitsLeftOff,
      states: [...new Set(rows.map((r) => r.state))].sort(),
      valuesLeftOut,
    },
  };
}

// ---------------------------------------------------------------------------
// Party registration (Caden, Dec 15 2026): a cut can keep only the doors where someone is registered with the party
// the job's campaign disclosed. Read by the cut alone, inside the voter-data scope; never stored on a stop, never sent
// to a worker, and never used to match, rank or score anyone (src/lib/walkbook-isolation.test.ts).
// ---------------------------------------------------------------------------

/** Party registration, as a voter file states it. "unaffiliated": registered with no party. */
export type PartyClass = "democratic" | "republican" | "unaffiliated" | "other";
/** The sides a cut can keep: the two parties whose registration codes are the same in every state. */
export type PartySide = "democratic" | "republican";
/** How a cut uses party registration: everyone, the job's party only, or the job's party and voters registered with none. */
export const PARTY_FILTERS = ["off", "party", "with_unaffiliated"] as const;
export type PartyFilter = (typeof PARTY_FILTERS)[number];

/**
 * Where, in a door's stored row (sourceData), the parties of everyone registered there are kept: the classes joined
 * by commas, empty when none is listed. Written by the importer, so no file's own column can be mistaken for it.
 */
export const PARTIES_AT_DOOR = "__turfcut_parties__";

/** Party registration headers, as norm() spells them. VAN, PDI, Ecanvasser and state files. */
const PARTY_HEADERS = ["party", "partyaffiliation", "partyname", "partycode", "registeredparty", "partyregistration", "politicalparty", "voterparty", "partyreg", "regparty", "partyaffil", "enrolledparty", "partyenrollment"];

/**
 * The column of a file's headers that holds party registration, or null. With `rows`, of several party columns the one
 * with the most party values in it (a file can carry an empty "Party" beside a full "Party Code"); a tie goes to the
 * first alias in PARTY_HEADERS' order.
 */
export function partyColumnIndex(headers: readonly string[], rows: readonly string[][] = []): number | null {
  const found = PARTY_HEADERS.flatMap((alias) => headers.flatMap((h, i) => (norm(h) === alias ? [i] : [])));
  if (!found.length) return null;
  const filled = new Map(found.map((i) => [i, rows.reduce((n, r) => n + (readPartyClass(r[i] ?? "") ? 1 : 0), 0)]));
  return found.reduce((best, i) => (filled.get(i)! > filled.get(best)! ? i : best), found[0]);
}

const DEMOCRATIC = new Set(["d", "dem", "dems", "democrat", "democratic", "democraticparty", "democratparty"]);
const REPUBLICAN = new Set(["r", "rep", "repub", "gop", "republican", "republicanparty"]);
/** Registered with no party, in the words states use. "Independent" is left out: in some states it is a party's name. */
const UNAFFILIATED = new Set(["u", "un", "una", "unaff", "unaffiliated", "unenrolled", "undeclared", "und", "npa", "npp", "nop", "nonpartisan", "nonparty", "noparty", "nopartyaffiliation", "nopartypreference", "nopreference", "dts", "declinetostate", "declined", "decline", "nonaffiliated", "notaffiliated", "nonp"]);
/** What a file writes when it doesn't know: no party listed, never "registered with none". */
const UNKNOWN = new Set(["unk", "unknown", "unknownparty", "blank", "na", "none", "ns", "notstated", "null"]);

/** One voter's party, read from a file's party column; null when the cell is empty. */
export function readPartyClass(value: string): PartyClass | null {
  const v = norm(value);
  if (!v || UNKNOWN.has(v)) return null;
  if (DEMOCRATIC.has(v)) return "democratic";
  if (REPUBLICAN.has(v)) return "republican";
  if (UNAFFILIATED.has(v)) return "unaffiliated";
  return "other";
}

/** The side a job's disclosed affiliation lets a cut filter for; null for nonpartisan, minor-party and undisclosed jobs. */
export function partySideFor(affiliation: string | null | undefined): PartySide | null {
  return affiliation === "democratic" || affiliation === "republican" ? affiliation : null;
}

/**
 * Whether a cut filtering for `side` keeps a door, from its stored parties (PARTIES_AT_DOOR). "keep": someone there is
 * registered with the side (or, with unaffiliated, with no party). "other": everyone listed is registered otherwise.
 * "unknown": no party is listed for anyone there. Only "keep" is cut; the rest stay in the file for a later cut.
 */
export function partyVerdict(stored: string | null | undefined, side: PartySide, withUnaffiliated: boolean): "keep" | "other" | "unknown" {
  const classes = (stored ?? "").split(",").filter(Boolean);
  if (!classes.length) return "unknown";
  if (classes.includes(side) || (withUnaffiliated && classes.includes("unaffiliated"))) return "keep";
  return "other";
}

export function partyLabel(side: PartySide): string {
  return side === "democratic" ? "Democratic" : "Republican";
}

/** One door within a file: the same first line, unit and ZIP, ignoring case. Across files on a job, the rule is notOnJob in walkbooks-data.ts. */
export const addressKey = (a: { line1: string; unit: string | null; zip: string }) => `${a.line1.toUpperCase()}|${(a.unit ?? "").toUpperCase()}|${a.zip}`;

// ---------------------------------------------------------------------------
// What the uploader states about the file
// ---------------------------------------------------------------------------

export const SOURCE_SYSTEMS = [
  { value: "ECANVASSER", label: "Ecanvasser" },
  { value: "VAN", label: "VAN / MiniVAN" },
  { value: "PDI", label: "PDI" },
  { value: "OTHER", label: "Another system or list" },
] as const;
export type SourceSystem = (typeof SOURCE_SYSTEMS)[number]["value"];

/** Arizona law limits voter-list data to political use and bars posting it online (A.R.S. 16-168); an Arizona file needs its own acknowledgement. */
export const NEEDS_STATE_ACK = ["AZ"] as const;

/**
 * States whose voter-data rules limit polling that uses the data. California (2 CCR § 19004) bars "any survey of
 * opinions of voters" outside the purposes § 19003 permits, by any medium, a door included. A file with these
 * addresses, and a poll on a job whose walkbooks have them, gets a notice (docs/compliance/
 * VOTER_DATA_AND_POLLING_LEGAL_NOTES.md). A notice, not a block: whether a poll fits a permitted purpose is the
 * organization's to judge, and this is not legal advice.
 */
export const POLL_NOTICE_STATES = ["CA"] as const;
export const pollNoticeStates = (states: readonly string[]): string[] => states.filter((s) => (POLL_NOTICE_STATES as readonly string[]).includes(s));
/** The notice's words, the same wherever it shows. */
export const CALIFORNIA_POLL_NOTICE =
  "California limits what voter registration data may be used for (Cal. Code Regs. tit. 2, §§ 19003 and 19004): election, scholarly, journalistic, political or governmental purposes. It bars any survey of voters' opinions outside those purposes, at a door as much as by phone. A poll that uses these addresses has to serve one of them. This is a notice, not legal advice.";

export interface ImportMeta {
  fileName: string;
  recordSource: string;
  purpose: string;
  license: string;
  sourceSystem: SourceSystem | null;
}

export function validateImportMeta(raw: Record<string, unknown>): { ok: true; value: ImportMeta } | { ok: false; errors: Record<string, string> } {
  const s = (k: string) => clean(typeof raw[k] === "string" ? (raw[k] as string) : "");
  const errors: Record<string, string> = {};
  const fileName = s("fileName").replace(new RegExp(HIDDEN_CHARS.source, "gu"), "").slice(0, 200).trim() || "addresses.csv";
  const recordSource = s("recordSource");
  const purpose = s("purpose");
  const license = s("license");
  if (!recordSource) errors.recordSource = "Say where the file came from (for example, the county voter file, or your own supporter list).";
  else if (recordSource.length > 200) errors.recordSource = "Keep it under 200 characters.";
  if (!purpose) errors.purpose = "Say what the addresses will be used for.";
  else if (purpose.length > 500) errors.purpose = "Keep it under 500 characters.";
  if (!license) errors.license = "Say what license or permission covers this use.";
  else if (license.length > 500) errors.license = "Keep it under 500 characters.";
  for (const [k, v] of Object.entries({ recordSource, purpose, license })) if (!errors[k] && hasHiddenChars(v)) errors[k] = "Remove the hidden characters.";
  if (raw.authorized !== "on" && raw.authorized !== true) errors.authorized = "Confirm your organization is authorized to use this file for this purpose.";
  const sys = s("sourceSystem");
  if (sys && !SOURCE_SYSTEMS.some((x) => x.value === sys)) errors.sourceSystem = "Pick one of the systems listed, or leave it empty.";
  return Object.keys(errors).length ? { ok: false, errors } : { ok: true, value: { fileName, recordSource, purpose, license, sourceSystem: (sys || null) as SourceSystem | null } };
}

// ---------------------------------------------------------------------------
// Walking order and cutting
// ---------------------------------------------------------------------------

export interface Walkable {
  id: string;
  line1: string;
  unit: string | null;
  zip: string;
  /** The address's map point, when it has one (from the file, or the Census geocoder). */
  lat?: number | null;
  lng?: number | null;
}

/** A leading house number ("123", "123A", "123-B", "123 1/2", "12-14": 12) and the street after it. */
export function splitHouseNumber(line1: string): { number: number | null; street: string } {
  const m = /^(\d+)(?:-\d+(?=\s)|-?[A-Za-z](?=\s)|\s+\d\/\d)?\s+(.+)$/.exec(line1.trim());
  if (!m) return { number: null, street: line1.trim().toUpperCase() };
  return { number: Number(m[1]), street: m[2].trim().toUpperCase() };
}

const byText = (a: string, b: string) => a.localeCompare(b, "en-US", { numeric: true });

/**
 * Walking order: by ZIP, then street; along a street, up the odd side and
 * back down the even side, the way a canvasser walks it; then by unit.
 * Addresses without a house number come last on their street.
 */
export function walkOrder<T extends Walkable>(stops: readonly T[]): T[] {
  const keyed = stops.map((s) => ({ s, ...splitHouseNumber(s.line1) }));
  return keyed
    .sort((a, b) => {
      if (a.s.zip !== b.s.zip) return byText(a.s.zip, b.s.zip);
      if (a.street !== b.street) return byText(a.street, b.street);
      const side = (n: number | null) => (n === null ? 2 : n % 2 === 1 ? 0 : 1);
      if (side(a.number) !== side(b.number)) return side(a.number) - side(b.number);
      if (a.number !== null && b.number !== null && a.number !== b.number) return side(a.number) === 0 ? a.number - b.number : b.number - a.number;
      if (a.s.line1 !== b.s.line1) return byText(a.s.line1, b.s.line1);
      return byText(a.s.unit ?? "", b.s.unit ?? "");
    })
    .map((k) => k.s);
}

/** The share of stops that must have a map point before the map decides which street follows which. */
export const MAP_ORDER_SHARE = 0.8;

/**
 * Walking order for stops with map points: each street is walked as walkOrder walks it (odd side up, even side
 * back), but the street that comes next is the nearest one not yet walked, not the next in the alphabet. So a
 * book cut from this order holds streets that are beside each other. It starts at the north-west corner. Streets
 * with no point at all come last, in walkOrder's own order. Below MAP_ORDER_SHARE of stops with points it is
 * walkOrder unchanged: too few points to trust the map over the street names.
 *
 * Only where a door is decides this; nothing about who lives there is read (rule 4).
 */
export function walkOrderByMap<T extends Walkable>(stops: readonly T[]): T[] {
  const ordered = walkOrder(stops);
  const has = (s: Walkable) => typeof s.lat === "number" && typeof s.lng === "number" && Number.isFinite(s.lat) && Number.isFinite(s.lng);
  if (!ordered.length || ordered.filter(has).length < ordered.length * MAP_ORDER_SHARE) return ordered;
  // Streets, in walkOrder's order, each with the middle of its points.
  // Keyed, not "while the street stays the same": two spellings that sort as equal ("01ST ST", "1ST ST") interleave.
  const byStreet = new Map<string, { stops: T[]; lat: number; lng: number; placed: boolean }>();
  for (const s of ordered) {
    const k = `${s.zip}|${splitHouseNumber(s.line1).street}`;
    if (!byStreet.has(k)) byStreet.set(k, { stops: [], lat: 0, lng: 0, placed: false });
    byStreet.get(k)!.stops.push(s);
  }
  const streets = [...byStreet.values()];
  for (const st of streets) {
    const pts = st.stops.filter(has);
    st.placed = pts.length > 0;
    if (st.placed) {
      st.lat = pts.reduce((n, p) => n + p.lat!, 0) / pts.length;
      st.lng = pts.reduce((n, p) => n + p.lng!, 0) / pts.length;
    }
  }
  const left = streets.filter((st) => st.placed);
  const out: T[] = [];
  if (left.length) {
    // East-west degrees are shorter than north-south ones away from the equator.
    const shrink = Math.cos((left.reduce((n, st) => n + st.lat, 0) / left.length) * (Math.PI / 180));
    const apart = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => (a.lat - b.lat) ** 2 + ((a.lng - b.lng) * shrink) ** 2;
    // The north-west corner first; then always the nearest street left (the earliest in walkOrder on a tie).
    let at = left.reduce((best, st) => (st.lat - st.lng * shrink > best.lat - best.lng * shrink ? st : best));
    for (;;) {
      left.splice(left.indexOf(at), 1);
      out.push(...at.stops);
      if (!left.length) break;
      const from = at;
      at = left.reduce((best, st) => (apart(from, st) < apart(from, best) ? st : best));
    }
  }
  for (const st of streets) if (!st.placed) out.push(...st.stops);
  return out;
}

export function readStopsPerBook(raw: unknown): { ok: true; value: number } | { ok: false; reason: string } {
  const t = String(raw ?? "").trim();
  const n = Number(t);
  if (!/^\d+$/.test(t) || n < 1 || n > MAX_STOPS_PER_BOOK) return { ok: false, reason: `Stops per walkbook must be a whole number from 1 to ${MAX_STOPS_PER_BOOK}.` };
  return { ok: true, value: n };
}

export interface CutBook<T> {
  number: number;
  name: string;
  stops: T[];
}

/** The most walkbooks one cut may be asked for by number. */
export const MAX_BOOKS_PER_CUT = 500;

/** How a cut is sized: by the most doors a walkbook may hold, or by how many walkbooks to make. */
export type CutPlan = { by: "doors"; doors: number } | { by: "books"; books: number };

/** Reads the cut form's sizing: "books" with a count, otherwise doors per walkbook. */
export function readCutPlan(byRaw: unknown, doorsRaw: unknown, booksRaw: unknown): { ok: true; plan: CutPlan } | { ok: false; reason: string; field: "stopsPerBook" | "bookCount" } {
  if (byRaw === "books") {
    const t = String(booksRaw ?? "").trim();
    const n = Number(t);
    if (!/^\d+$/.test(t) || n < 1 || n > MAX_BOOKS_PER_CUT) return { ok: false, field: "bookCount", reason: `Walkbooks must be a whole number from 1 to ${MAX_BOOKS_PER_CUT}.` };
    return { ok: true, plan: { by: "books", books: n } };
  }
  const per = readStopsPerBook(doorsRaw);
  return per.ok ? { ok: true, plan: { by: "doors", doors: per.value } } : { ok: false, field: "stopsPerBook", reason: per.reason };
}

/**
 * How many doors each walkbook gets, in order. The books come out even (no two differ by more than one door), so
 * a cut never ends in a stub of three doors after books of sixty. By doors: as few books as keep every book at
 * or under the number asked. By books: that many, or one per door when there are fewer doors than books.
 * Null when a book would have to hold more than MAX_STOPS_PER_BOOK.
 */
export function bookSizes(total: number, plan: CutPlan): number[] | null {
  if (!Number.isInteger(total) || total < 1) return [];
  const count = plan.by === "doors" ? Math.ceil(total / plan.doors) : Math.min(plan.books, total);
  const base = Math.floor(total / count);
  const extra = total % count;
  if (base + (extra ? 1 : 0) > MAX_STOPS_PER_BOOK) return null;
  // The first `extra` books take one more door each.
  return Array.from({ length: count }, (_, i) => base + (i < extra ? 1 : 0));
}

/** The plan in a few words, for the form before it is sent: "7 walkbooks · 20–21 doors each". */
export function cutWords(sizes: readonly number[]): string {
  if (!sizes.length) return "";
  const most = sizes[0];
  const least = sizes[sizes.length - 1];
  const each = most === least ? `${most.toLocaleString("en-US")}` : `${least.toLocaleString("en-US")}–${most.toLocaleString("en-US")}`;
  return `${sizes.length.toLocaleString("en-US")} ${sizes.length === 1 ? "walkbook" : "walkbooks"} · ${each} ${most === 1 ? "door" : "doors"}${sizes.length === 1 ? "" : " each"}`;
}

/**
 * Cuts stops (already in walking order) into numbered books from `firstNumber`. `size` is the most doors a book
 * may hold (the books then come out even), or the list of sizes from bookSizes.
 */
export function cutBooks<T extends Walkable>(ordered: readonly T[], size: number | readonly number[], firstNumber: number): CutBook<T>[] {
  if (typeof size === "number" && (!Number.isInteger(size) || size < 1 || size > MAX_STOPS_PER_BOOK)) throw new Error(`cutBooks: perBook must be 1–${MAX_STOPS_PER_BOOK}`);
  const sizes = typeof size === "number" ? bookSizes(ordered.length, { by: "doors", doors: size }) : size;
  if (!sizes || sizes.some((n) => !Number.isInteger(n) || n < 1 || n > MAX_STOPS_PER_BOOK) || sizes.reduce((a, b) => a + b, 0) !== ordered.length) throw new Error("cutBooks: sizes must add up to the stops, each 1–" + MAX_STOPS_PER_BOOK);
  const books: CutBook<T>[] = [];
  let at = 0;
  for (const n of sizes) {
    const stops = ordered.slice(at, at + n);
    at += n;
    const number = firstNumber + books.length;
    books.push({ number, name: bookName(number, stops), stops });
  }
  return books;
}

/** The most books one press of "Hand out" gives: each is its own small transaction, and a press has a minute. */
export const HAND_OUT_AT_ONCE = 50;

/**
 * "Hand out": which book goes to whom when staff ask for the unheld books to be given out in one go. Books nobody
 * holds, lowest number first, one each to the hired workers who hold no book on this job, in the order they
 * joined it (the order `hired` arrives in). A book whose addresses are deleted is never in it: there is nowhere to
 * walk to. It stops when either runs out, or at HAND_OUT_AT_ONCE. An order of
 * arrival, stated on the button: nothing about a worker is weighed (rule 5).
 */
export function handOutPlan<B extends { id: string; number: number; holder: { engagementId: string } | null; addressesGone?: boolean }, H extends { engagementId: string }>(books: readonly B[], hired: readonly H[], max = HAND_OUT_AT_ONCE): Array<{ book: B; to: H }> {
  const holding = new Set(books.map((b) => b.holder?.engagementId).filter((x): x is string => !!x));
  const free = hired.filter((h) => !holding.has(h.engagementId));
  const unheld = books.filter((b) => !b.holder && !b.addressesGone).sort((a, b) => a.number - b.number);
  return unheld.slice(0, Math.min(free.length, max)).map((book, i) => ({ book, to: free[i] }));
}

/** Books held by someone no longer hired on the job, lowest number first, at most HAND_OUT_AT_ONCE: what "Take back" would take back. */
export function stranded<B extends { number: number; holder: { engagementId: string; stillHired: boolean } | null }>(books: readonly B[], max = HAND_OUT_AT_ONCE): B[] {
  return books.filter((b) => b.holder && !b.holder.stillHired).sort((a, b) => a.number - b.number).slice(0, max);
}

/** What "Take back" says before it runs. It names the rule, not book numbers: the press takes whatever is stranded then. */
export function takeBackWords(count: number): string {
  if (count <= 0) return "";
  const capped = count >= HAND_OUT_AT_ONCE;
  const n = capped ? `the first ${HAND_OUT_AT_ONCE}` : count === 1 ? "1 right now" : `${count} right now`;
  return `Every walkbook held by someone no longer hired on this job comes back (${n}), so it can be handed out again. Recorded doors stay.${capped ? " Press again for any left." : ""}`;
}

/** What the button's second step says before anything is handed over: exactly which books, to whom, in what order. */
export function handOutWords(plan: ReadonlyArray<{ book: { number: number }; to: { name: string } }>): string {
  if (plan.length === 0) return "";
  if (plan.length === 1) return `Book ${plan[0].book.number} goes to ${plan[0].to.name}. You can take it back.`;
  const who = `the first ${plan.length} hired workers who hold none, in the order they joined this job`;
  const more = plan.length === HAND_OUT_AT_ONCE ? " Press again for any left." : "";
  if (plan.length <= 6) return `Books ${plan.map((p) => p.book.number).join(", ")} go, one each, to ${who}: ${plan.map((p) => `${p.book.number} to ${p.to.name}`).join("; ")}. You can take any of them back.`;
  return `${plan.length} books, the lowest numbers nobody holds that still have addresses (${plan[0].book.number} to ${plan[plan.length - 1].book.number}), go one each to ${who}. You can take any of them back.${more}`;
}

/** "Book 3 · Elm St to Oak Ave": the first and last streets, so a book can be told apart at a glance. */
export function bookName(number: number, stops: readonly Walkable[]): string {
  const title = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  // Only a line with a house number names a street: one without can be a person ("C/O Jane Doe") or a box, and the
  // name outlives the purge of the addresses and sits on the worker's saved shift page.
  const streets = stops.map((s) => splitHouseNumber(s.line1)).filter((s) => s.number !== null).map((s) => title(s.street));
  const first = streets[0] ?? "";
  const last = streets[streets.length - 1] ?? "";
  const where = !first ? "" : first === last ? ` · ${first}` : ` · ${first} to ${last}`;
  const name = `Book ${number}${where}`;
  // Counted as people count characters, so an emoji at the cut is never split in half.
  return Array.from(name).length <= 100 ? name : `${cutChars(name, 99)}…`;
}

/** One line for an address as a canvasser reads it. */
export function addressLine(a: { line1: string; unit: string | null; city: string; state: string; zip: string }): string {
  return `${a.line1}${a.unit ? `, ${a.unit}` : ""}, ${a.city}, ${a.state} ${a.zip}`;
}
