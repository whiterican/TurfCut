import { describe, expect, it } from "vitest";
import {
  PARTIES_AT_DOOR,
  partyColumnIndex,
  partySideFor,
  partyVerdict,
  readPartyClass,
  addressLine,
  buildSourceData,
  looksLikeGovIdOrCard,
  isNeverStored,
  MAX_SOURCE_DATA_BYTES,
  MAX_VALUE_CHARS,
  bookName,
  bookSizes,
  cutBooks,
  cutWords,
  readCutPlan,
  mapColumns,
  MAX_ROWS,
  parseCsv,
  readAddressFile,
  readStopsPerBook,
  splitHouseNumber,
  validateImportMeta,
  walkOrder,
  handOutPlan,
  stranded,
  takeBackWords,
  handOutWords,
  HAND_OUT_AT_ONCE,
  walkOrderByMap,
  CALIFORNIA_POLL_NOTICE,
  POLL_NOTICE_STATES,
  pollNoticeStates,
} from "@/lib/walkbooks";

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, commas and line breaks inside quotes, CRLF and a BOM", () => {
    const r = parseCsv('﻿a,b,c\r\n"1, Elm","say ""hi""","two\nlines"\r\n\r\nx,,z');
    expect(r).toEqual({ ok: true, rows: [["a", "b", "c"], ["1, Elm", 'say "hi"', "two\nlines"], ["x", "", "z"]], lines: [1, 2, 5] });
  });
  it("refuses an unterminated quote", () => {
    expect(parseCsv('a,b\n"open,1').ok).toBe(false);
  });
  it("keeps a trailing empty field", () => {
    expect(parseCsv("a,b,\n")).toEqual({ ok: true, rows: [["a", "b", ""]], lines: [1] });
  });
  it("keeps a last record that ends in an empty quoted field with no newline", () => {
    expect(parseCsv('a,b\nx,""')).toEqual({ ok: true, rows: [["a", "b"], ["x", ""]], lines: [1, 2] });
  });
});

describe("mapColumns", () => {
  it("finds the address columns and the record ID, and keeps every other column by name", () => {
    const r = mapColumns(["Voter ID", "First Name", "Party", "Residence Address", "Apt", "City", "State", "Zip Code", "2024 General", "Phone"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.map.index).toEqual({ line1: 3, unit: 4, city: 5, state: 6, zip: 7 });
    expect(r.map.recordId).toBe(0);
    expect(r.map.stored.map((c) => c.name)).toEqual(["First Name", "Party", "2024 General", "Phone"]);
    expect(r.map.dropped).toEqual([]);
  });
  it("picks the most specific record ID column, and a bare 'id' only as a last resort", () => {
    const a = mapColumns(["id", "VANID", "address", "city", "state", "zip"]);
    expect(a.ok && a.map.recordId).toBe(1);
    expect(a.ok && a.map.stored.map((c) => c.name)).toEqual(["id"]);
    const b = mapColumns(["Ecanvasser Contact ID", "address", "city", "state", "zip"]);
    expect(b.ok && b.map.recordId).toBe(0);
    const c = mapColumns(["id", "address", "city", "state", "zip"]);
    expect(c.ok && c.map.recordId).toBe(0);
    const none = mapColumns(["address", "city", "state", "zip"]);
    expect(none.ok && none.map.recordId).toBeUndefined();
  });
  it("never stores a government ID, a birth date, or a payment or password column, and says which it left out", () => {
    const r = mapColumns(["address", "city", "state", "zip", "SSN", "Driver License #", "Date of Birth", "birth_year", "DOB", "Password", "Credit Card Number", "Phone", "Party"]);
    expect(r.ok && r.map.dropped).toEqual(["SSN", "Driver License #", "Date of Birth", "birth_year", "DOB", "Password", "Credit Card Number"]);
    expect(r.ok && r.map.stored.map((c) => c.name)).toEqual(["Phone", "Party"]);
    expect(isNeverStored("Voter ID")).toBe(false);
    expect(isNeverStored("2024 General")).toBe(false);
  });
  it("gives repeated headers their own names, and keeps at most 60 columns", () => {
    const r = mapColumns(["address", "city", "state", "zip", "Note", "note", ...Array.from({ length: 70 }, (_, i) => `col${i}`)]);
    expect(r.ok && r.map.stored.slice(0, 2).map((c) => c.name)).toEqual(["Note", "note (2)"]);
    expect(r.ok && r.map.stored.length).toBe(60);
    expect(r.ok && r.map.dropped.length).toBe(12);
  });
  it("never gives two stored columns the same name, even when a header already reads like a generated one", () => {
    const r = mapColumns(["address", "city", "state", "zip", "Notes", "Notes", "Notes (2)"]);
    const names = r.ok ? r.map.stored.map((c) => c.name.toLowerCase()) : [];
    expect(names).toHaveLength(3);
    expect(new Set(names).size).toBe(3);
    // The unit column's header is reserved: its non-unit second lines are stored under that name.
    const u = mapColumns(["address", "unit", "city", "state", "zip", "Unit"]);
    expect(u.ok && u.map.stored.map((c) => c.name)).toEqual(["Unit (2)"]);
  });
  it("joins a house number and street name when there is no full address column", () => {
    const r = mapColumns(["house_number", "street_name", "city", "st", "zip5"]);
    expect(r.ok && r.map.index).toEqual({ houseNumber: 0, street: 1, city: 2, state: 3, zip: 4 });
  });
  it("knows the headers voter and supporter files use for a home address", () => {
    const r = mapColumns(["VANID", "Home Address", "Home City", "Home State", "Home Zip"]);
    expect(r.ok && r.map.index).toEqual({ line1: 1, city: 2, state: 3, zip: 4 });
  });
  it("treats a lone street column as the whole first line", () => {
    const r = mapColumns(["street", "city", "state", "zip"]);
    expect(r.ok && r.map.index).toEqual({ line1: 0, city: 1, state: 2, zip: 3 });
  });
  it("keeps a house number column as data when a full address column exists", () => {
    const r = mapColumns(["address", "house number", "city", "state", "zip"]);
    expect(r.ok && r.map.index.houseNumber).toBeUndefined();
    expect(r.ok && r.map.stored.map((c) => c.name)).toEqual(["house number"]);
  });
  it("needs both halves of a point; a lone latitude is kept as data", () => {
    const r = mapColumns(["address", "city", "state", "zip", "latitude"]);
    expect(r.ok && r.map.index.lat).toBeUndefined();
    expect(r.ok && r.map.stored.map((c) => c.name)).toEqual(["latitude"]);
  });
  it("names the missing columns", () => {
    const r = mapColumns(["name", "address", "party"]);
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain("city, state or ZIP code");
  });
});

describe("never-stored headers (word-based, so an ID column can't hide behind an abbreviation)", () => {
  const dropped = ["SSN", "SSN4", "Last4SSN", "ssn_last_4", "SS#", "Soc Sec", "Social", "Social Security #", "D.O.B", "DOB", "Birthdate", "Born", "Date Of Birth", "DateOfBirth", "Birth Year", "License No", "License #", "Lic Num", "DL", "DL#", "Drivers Lic No", "Driver License", "Govt ID", "ID Number", "Passport", "Tax ID", "TIN", "EIN", "ITIN", "Credit Card", "Card #", "CC Number", "CVV", "Account", "Acct #", "Account Number", "IBAN", "Routing", "Password", "Pwd", "PIN", "Token", "Secret",
    // The review's misses (Nov 25).
    "YOB", "Bday", "BDay", "B-Day", "DLNum", "DL No", "PW", "Passcode", "SSNo", "National ID", "NationalID", "National Insurance Number", "NINO", "Medicare Number", "MBI", "Medicaid ID", "Alien Number", "A-Number", "PAN", "Expiry", "Exp Date", "ExpMonth", "Expiration Date", "Exp Yr", "ExpYr", "Exp Mo", "ABA", "API Key", "Pincode"];
  const kept = ["Business Name", "Class Name", "Voter ID", "VANID", "First Name", "Last Name", "Party", "Phone", "Email", "2024 General", "Precinct", "Registered Date", "Notes", "Age", "Gender", "Race", "Employer", "Licensed Voter Since", "Pinned", "Tinder Group", "Accountant", "Birthplace Note", "Pantry Volunteer", "Passed Petition", "Expected Turnout", "Plan Number", "Panel",
    // Walk-list columns: the attempt number and the expected-turnout score (the rule-9 review, Nov 25).
    "Pass", "Pass 1", "Pass Number", "Canvass Pass", "Pass Through", "Last Pass", "Exp Vote", "Exp Turnout", "Exp. Turnout", "EXP_SCORE", "Exp Party",
    // "expmo"/"expyr" only as the whole header (the Fable review, Dec 7).
    "Exp Model", "Exp Mode", "Expmodel", "Exp Most Likely", "Exp Motivation", "Exp Mobilization", "Expyrs"];
  it("drops every government ID, birth date, payment and password header in the list", () => {
    for (const h of dropped) expect(isNeverStored(h), h).toBe(true);
  });
  it("keeps ordinary columns, including words that merely contain an abbreviation", () => {
    for (const h of kept) expect(isNeverStored(h), h).toBe(false);
  });
});

describe("values that look like a Social Security or card number", () => {
  it("are left out of a free-text column, and counted, while the rest of the row is kept", () => {
    const r = buildSourceData([["Notes", "SSN is 123-45-6789 call after 5"], ["Memo", "card 4111 1111 1111 1111"], ["Phone", "555-0100"], ["Party", "DEM"]]);
    expect(r.data).toEqual({ Phone: "555-0100", Party: "DEM" });
    expect(r.leftOut).toBe(2);
  });
  it("don't catch an ordinary phone number, ZIP+4, date or long ID that fails the card check", () => {
    for (const v of ["(303) 555-0100", "+1 303 555 0100", "80202-1234", "2026-11-18", "1234567890123", "Unit 12-34-5678"]) expect(looksLikeGovIdOrCard(v), v).toBe(false);
    expect(looksLikeGovIdOrCard("123 45 6789")).toBe(true);
    // The review's misses (Nov 25): dotted, and a bare nine digits next to an SSN label; cards with dots.
    for (const v of ["123.45.6789", "SSN: 123456789", "ss# 123456789", "Soc Sec No 123456789", "4111.1111.1111.1111"]) expect(looksLikeGovIdOrCard(v), v).toBe(true);
    for (const v of ["Precinct 123456789", "Zip+4 802021234"]) expect(looksLikeGovIdOrCard(v), v).toBe(false);
    // One kind of separator a number, and dots only two or more: a decimal pair or a dotted date isn't a card.
    for (const v of ["-104.9903 39.7392", "39.7392,-104.9903", "0.4111.2024"]) expect(looksLikeGovIdOrCard(v), v).toBe(false);
    for (const v of ["4111-1111-1111-1111", "4111111111111111"]) expect(looksLikeGovIdOrCard(v), v).toBe(true);
    expect(looksLikeGovIdOrCard("5500005555555559")).toBe(true);
  });
});

describe("a half of an emoji can never reach the database", () => {
  it("cuts values and headers by whole characters, never through the middle of one", () => {
    const longValue = `${"a".repeat(499)}😀tail`;
    const { data } = buildSourceData([["Note", longValue]]);
    expect(data!.Note).toBe(`${"a".repeat(499)}😀`);
    expect(() => JSON.parse(JSON.stringify(data))).not.toThrow();
    const r = readAddressFile(`address,city,state,zip,${"h".repeat(98)}😀😀\n1 Oak St,X,IL,62701,1\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Every string that will be stored round-trips through JSON and UTF-8 intact.
    for (const t of [...r.file.storedColumns, ...r.file.dropped]) expect(JSON.parse(JSON.stringify(t))).toBe(t);
    expect(r.file.storedColumns[0].endsWith("😀")).toBe(true);
  });
  it("strips a lone surrogate that was already in the file", () => {
    const { data } = buildSourceData([["Note", "ok\ud83dend"]]);
    expect(data!.Note).toBe("okend");
    const r = readAddressFile("address,city,state,zip,Note\n1 Oak\ud83d St,Den\udc00ver,CO,80202,x\n");
    expect(r.ok && r.file.rows[0].line1).toBe("1 Oak St");
    expect(r.ok && r.file.rows[0].city).toBe("Denver");
  });
});

describe("buildSourceData", () => {
  it("keeps header to value, trims and cuts values, and leaves empty ones out", () => {
    const { data, cut } = buildSourceData([["Name", "  Ada   Lovelace "], ["Phone", ""], ["Notes", "x".repeat(900)], ["Party", "DEM"]]);
    expect(Object.keys(data!)).toEqual(["Name", "Notes", "Party"]);
    expect(data!.Name).toBe("Ada Lovelace");
    expect(data!.Notes).toHaveLength(MAX_VALUE_CHARS);
    expect(cut).toEqual([]);
    expect(buildSourceData([["a", ""], ["b", "  "]]).data).toBeNull();
  });
  it("strips hidden and control characters, which a NUL would turn into a database error", () => {
    const { data } = buildSourceData([["Name", "Ada\u0000 Love\u202elace\u200b"]]);
    expect(data!.Name).toBe("Ada Lovelace");
  });
  it("cuts the heaviest values first, so one long early column doesn't push light ones (Phone, Party) out", () => {
    const entries: Array<readonly [string, string]> = [
      ...Array.from({ length: 36 }, (_, i) => [`Notes ${i}`, "n".repeat(500)] as const),
      ["Phone", "555-0100"],
      ["Party", "DEM"],
    ];
    const { data, cut } = buildSourceData(entries);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut.every((c) => c.startsWith("Notes"))).toBe(true);
    expect(data).toMatchObject({ Phone: "555-0100", Party: "DEM" });
  });
  it("drops columns from the end until a row fits, and says which", () => {
    const entries = Array.from({ length: 40 }, (_, i) => [`column ${i}`, "v".repeat(500)] as const);
    const { data, cut } = buildSourceData(entries);
    expect(new TextEncoder().encode(JSON.stringify(data)).length).toBeLessThanOrEqual(MAX_SOURCE_DATA_BYTES);
    expect(cut.length).toBeGreaterThan(0);
    expect(cut[0]).toBe("column 39");
    expect(Object.keys(data!)).not.toContain(cut[0]);
  });
  it("cuts a column already cut from an earlier row before choosing a new one", () => {
    // Each row's heavy column differs: without this, every row would add its own to the file's cut list.
    const row = (heavy: number) => Array.from({ length: 40 }, (_, i) => [`C${i}`, (i === heavy ? "h" : "v").repeat(i === heavy ? 500 : 405)] as const);
    const cutSoFar = new Set(buildSourceData(row(3)).cut);
    const next = buildSourceData(row(11), cutSoFar);
    expect(cutSoFar.has("C3")).toBe(true);
    expect(new Set(next.cut.slice(0, cutSoFar.size))).toEqual(cutSoFar);
    expect(new TextEncoder().encode(JSON.stringify(next.data)).length).toBeLessThanOrEqual(MAX_SOURCE_DATA_BYTES);
  });
});

describe("readAddressFile", () => {
  const head = "name,party,address,unit,city,state,zip,lat,lon";
  it("a column cut to make one heavy row fit is stored on no row at all, so 'not stored' is true", () => {
    const cols = Array.from({ length: 39 }, (_, i) => `C${i}`);
    const fat = cols.map(() => "v".repeat(500)).join(",");
    // The light row has a value in every column too: a cut column must go from it as well.
    const thin = cols.map(() => "x").join(",");
    const r = readAddressFile(`address,city,state,zip,${cols.join(",")},Phone\n1 Oak St,Denver,CO,80202,${fat},555-0100\n2 Oak St,Denver,CO,80202,${thin},555-0101\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.dropped.length).toBeGreaterThan(0);
    for (const name of r.file.dropped) expect(r.file.storedColumns).not.toContain(name);
    for (const row of r.file.rows) for (const name of r.file.dropped) expect(Object.keys(row.sourceData ?? {})).not.toContain(name);
    // The light column the heavy row could keep is stored on both rows.
    expect(r.file.rows.map((row) => row.sourceData?.Phone)).toEqual(["555-0100", "555-0101"]);
  });
  it("keeps each row's address, record ID and every other column together, apart from the address", () => {
    const r = readAddressFile(`Voter ID,${head}\nV1,Ada Lovelace,DEM,12 Elm St,,Springfield,il,62701,39.78,-89.65\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.rows).toEqual([
      { rowNumber: 2, line1: "12 Elm St", unit: null, city: "Springfield", state: "IL", zip: "62701", lat: 39.78, lng: -89.65, sourceRecordId: "V1", sourceData: { name: "Ada Lovelace", party: "DEM", [PARTIES_AT_DOOR]: "democratic" } },
    ]);
    expect(r.file.recordIdColumn).toBe("Voter ID");
    expect(r.file.storedColumns).toEqual(["name", "party"]);
    expect(r.file.dropped).toEqual([]);
    expect(r.file.withPoint).toBe(1);
    expect(r.file.states).toEqual(["IL"]);
    // The address fields themselves carry no name or party.
    const { line1, unit, city, state, zip, lat, lng } = r.file.rows[0];
    expect(JSON.stringify({ line1, unit, city, state, zip, lat, lng })).not.toMatch(/Ada|DEM/);
  });
  it("leaves government ID, birth date and payment columns out of every row", () => {
    const r = readAddressFile("address,city,state,zip,SSN,DOB,Party\n1 Oak St,Denver,CO,80202,123-45-6789,1980-01-02,DEM\n");
    expect(r.ok && r.file.rows[0].sourceData).toEqual({ Party: "DEM", [PARTIES_AT_DOOR]: "democratic" });
    expect(JSON.stringify(r)).not.toMatch(/123-45|1980/);
    expect(r.ok && r.file.dropped).toEqual(["SSN", "DOB"]);
  });
  it("skips unusable rows and says why, by row number", () => {
    const r = readAddressFile(
      [
        head,
        "a,b,,,Springfield,IL,62701,,",
        "a,b,1 Oak St,,,IL,62701,,",
        "a,b,1 Oak St,,Springfield,Illinois,62701,,",
        "a,b,1 Oak St,,Springfield,IL,6270,,",
        "a,b,1 Oak St,,Springfield,IL,627011,,",
        "a,b,2 Oak St,,Springfield,IL,62701-1234,,",
        "a,b,2 oak st,,Springfield,IL,62701,,",
        "a,b,3 Oak\u202eSt,,Springfield,IL,62701,,",
      ].join("\n")
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.rows.map((x) => x.rowNumber)).toEqual([5, 7]);
    expect(r.file.rows[0].zip).toBe("06270");
    expect(r.file.rows[1].zip).toBe("62701");
    expect(r.file.skipped.map((s) => s.rowNumber)).toEqual([2, 3, 4, 6, 8, 9]);
    expect(r.file.skipped.find((s) => s.rowNumber === 8)?.reason).toMatch(/earlier row/);
    expect(r.file.rowCount).toBe(8);
  });
  it("skips a row whose record ID repeats an earlier one, and keeps a blank ID as no ID", () => {
    const r = readAddressFile("VANID,address,city,state,zip\nV1,1 Oak St,X,IL,62701\nV1,2 Oak St,X,IL,62701\n,3 Oak St,X,IL,62701\n");
    expect(r.ok && r.file.rows.map((x) => x.sourceRecordId)).toEqual(["V1", null]);
    expect(r.ok && r.file.skipped.find((s) => s.rowNumber === 3)?.reason).toMatch(/record ID/);
  });
  it("reads ZIP+4 with or without the hyphen, and a spreadsheet's number", () => {
    const r = readAddressFile(`${head}\na,b,1 Oak St,,X,IL,021381234,,\na,b,2 Oak St,,X,IL,2138.0,,\n`);
    expect(r.ok && r.file.rows.map((x) => x.zip)).toEqual(["02138", "02138"]);
  });
  it("keeps a second address line that isn't a unit as a column of its own, never as the unit a canvasser is sent to", () => {
    const rows = ["Apt 2", "Unit 4B", "#3", "Ste. 100", "2F", "B", "C/O Jane Doe", "Attn: Bob", "Jane Doe", "Apt Smith", "Apt B", "Ste A1"].map((u, i) => `a,b,${i + 1} Oak St,${u},X,IL,62701,,`);
    const r = readAddressFile([head, ...rows].join("\n"));
    expect(r.ok && r.file.rows.map((x) => x.unit)).toEqual(["Apt 2", "Unit 4B", "#3", "Ste. 100", "2F", "B", null, null, null, null, "Apt B", "Ste A1"]);
    expect(r.ok && r.file.unitsLeftOff).toBe(4);
    // The value is in the row's own data, under its header, and nowhere in the address.
    expect(r.ok && r.file.rows[6].sourceData?.unit).toBe("C/O Jane Doe");
    expect(r.ok && r.file.rows[6].line1).toBe("7 Oak St");
  });
  it("records never-stored headers clean and capped", () => {
    const r = readAddressFile(`address,city,state,zip,SSN\u0000x,${"d".repeat(300)} dob,${Array.from({ length: 250 }, (_, i) => `ssn${i}`).join(",")}\n1 Oak St,X,IL,62701\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.dropped[0]).toBe("SSNx");
    expect(r.file.dropped[1].length).toBe(100);
    expect(r.file.dropped.length).toBe(201);
    expect(r.file.dropped[200]).toBe("+52 more");
  });
  it("cuts columns that don't fit a row and names them", () => {
    const cols = Array.from({ length: 40 }, (_, i) => `c${i}`);
    const row = cols.map(() => "w".repeat(480));
    const r = readAddressFile(`address,city,state,zip,${cols.join(",")}\n1 Oak St,X,IL,62701,${row.join(",")}\n`);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.dropped.length).toBeGreaterThan(0);
    expect(r.file.storedColumns).not.toContain(r.file.dropped[0]);
    expect(new TextEncoder().encode(JSON.stringify(r.file.rows[0].sourceData)).length).toBeLessThanOrEqual(MAX_SOURCE_DATA_BYTES);
  });
  it("refuses a file in which no row has a usable address, naming the first problem", () => {
    const r = readAddressFile(`${head}\na,b,1 Oak St,,X,IL,12,,\n`);
    expect(!r.ok && r.reason).toMatch(/line 2: The ZIP code/);
  });
  it("leaves the point off when it is out of range or half-missing", () => {
    const r = readAddressFile(`${head}\na,b,1 Oak St,,X,IL,62701,91,-89\na,b,2 Oak St,,X,IL,62701,39,\n`);
    expect(r.ok && r.file.rows.map((x) => [x.lat, x.lng])).toEqual([
      [null, null],
      [null, null],
    ]);
  });
  it("refuses a file with no rows, too many rows, or no address columns", () => {
    expect(readAddressFile(head).ok).toBe(false);
    expect(readAddressFile("name,party\nA,B").ok).toBe(false);
    const big = `address,city,state,zip\n${"1 A St,X,IL,62701\n".repeat(MAX_ROWS + 1)}`;
    const r = readAddressFile(big);
    expect(!r.ok && r.reason).toMatch(/more than 10,000 rows/);
  });
});

describe("validateImportMeta", () => {
  const good = { fileName: "list.csv", recordSource: "County voter file, Oct 2026", purpose: "Door canvassing for Measure 3", license: "County public-records license", authorized: "on" };
  it("needs a source, purpose, license and the authorization box", () => {
    expect(validateImportMeta(good).ok).toBe(true);
    const r = validateImportMeta({ fileName: "x.csv" });
    expect(!r.ok && Object.keys(r.errors).sort()).toEqual(["authorized", "license", "purpose", "recordSource"]);
  });
  it("refuses hidden characters in what the uploader states", () => {
    const r = validateImportMeta({ ...good, license: "ok\u0000" });
    expect(!r.ok && r.errors.license).toMatch(/hidden/);
  });
  it("takes a known source system or none, and refuses anything else", () => {
    const ok = validateImportMeta({ ...good, sourceSystem: "ECANVASSER" });
    expect(ok.ok && ok.value.sourceSystem).toBe("ECANVASSER");
    const none = validateImportMeta(good);
    expect(none.ok && none.value.sourceSystem).toBeNull();
    const bad = validateImportMeta({ ...good, sourceSystem: "NGP" });
    expect(!bad.ok && bad.errors.sourceSystem).toBeTruthy();
  });
  it("caps lengths", () => {
    const r = validateImportMeta({ ...good, purpose: "x".repeat(501) });
    expect(!r.ok && r.errors.purpose).toBeTruthy();
  });
});

describe("walking order and cutting", () => {
  const a = (id: string, line1: string, zip = "62701", unit: string | null = null) => ({ id, line1, unit, zip });
  it("splits a house number from its street", () => {
    expect(splitHouseNumber("123 N Main St")).toEqual({ number: 123, street: "N MAIN ST" });
    expect(splitHouseNumber("123A Main St")).toEqual({ number: 123, street: "MAIN ST" });
    expect(splitHouseNumber("12 1/2 Main St")).toEqual({ number: 12, street: "MAIN ST" });
    expect(splitHouseNumber("12-14 Main St")).toEqual({ number: 12, street: "MAIN ST" });
    expect(splitHouseNumber("Rural Route 4")).toEqual({ number: null, street: "RURAL ROUTE 4" });
  });
  it("walks up the odd side and back down the even side, street by street, ZIP by ZIP", () => {
    const order = walkOrder([a("1", "4 Elm St"), a("2", "3 Elm St"), a("3", "2 Elm St"), a("4", "1 Elm St"), a("5", "1 Ash St"), a("6", "Elm St"), a("7", "1 Ash St", "00001"), a("8", "1 Elm St", "62701", "B"), a("9", "1 Elm St", "62701", "A")]);
    expect(order.map((x) => x.id)).toEqual(["7", "5", "4", "9", "8", "2", "1", "3", "6"]);
  });
  it("cuts into numbered books of at most the size asked", () => {
    const stops = ["1 Ash St", "3 Ash St", "1 Elm St", "3 Elm St", "5 Elm St"].map((l, i) => a(String(i), l));
    const books = cutBooks(stops, 2, 4);
    expect(books.map((b) => [b.number, b.stops.length, b.name])).toEqual([
      [4, 2, "Book 4 · Ash St"],
      [5, 2, "Book 5 · Elm St"],
      [6, 1, "Book 6 · Elm St"],
    ]);
    expect(bookName(1, [a("x", "1 Ash St"), a("y", "1 Oak Ave")])).toBe("Book 1 · Ash St to Oak Ave");
    // A line with no house number isn't a street: it can be a name ("C/O …") or a box, and a book's name outlives the
    // purge and sits on the worker's saved shift page. Only numbered lines name a book.
    expect(bookName(1, [a("x", "C/O Jane Doe 12 Elm St"), a("y", "Po Box 4471")])).toBe("Book 1");
    expect(bookName(2, [a("x", "C/O Jane Doe"), a("y", "4 Ash St"), a("z", "9 Oak Ave"), a("w", "Smith Farm")])).toBe("Book 2 · Ash St to Oak Ave");
    expect(bookName(7, [a("x", `1 ${"Long ".repeat(40)}St`)]).length).toBeLessThanOrEqual(100);
    // An emoji at the cut is kept whole or left out, never split into half a surrogate pair.
    const emoji = bookName(7, [a("x", `1 ${"A".repeat(89)}🏡🏡🏡 St`)]);
    expect(Array.from(emoji).length).toBeLessThanOrEqual(100);
    expect(emoji).not.toMatch(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
  });
  it("puts same-number addresses in order", () => {
    expect(walkOrder([a("1", "12B Main St"), a("2", "12A Main St")]).map((x) => x.id)).toEqual(["2", "1"]);
  });
  it("sizes a cut evenly, by doors or by number of walkbooks", () => {
    // By doors: as few books as stay at or under the number asked, and no stub at the end (125 by 60 was 60, 60, 5).
    expect(bookSizes(125, { by: "doors", doors: 60 })).toEqual([42, 42, 41]);
    expect(bookSizes(120, { by: "doors", doors: 60 })).toEqual([60, 60]);
    expect(bookSizes(5, { by: "doors", doors: 60 })).toEqual([5]);
    // By books: that many, a door apart at most; fewer doors than books gives one door each.
    expect(bookSizes(144, { by: "books", books: 7 })).toEqual([21, 21, 21, 21, 20, 20, 20]);
    expect(bookSizes(3, { by: "books", books: 7 })).toEqual([1, 1, 1]);
    expect(bookSizes(0, { by: "books", books: 7 })).toEqual([]);
    // Never a book past the limit: asked for too few books, the answer is no plan.
    expect(bookSizes(1001, { by: "books", books: 2 })).toBeNull();
    expect(bookSizes(1000, { by: "books", books: 2 })).toEqual([500, 500]);
    for (const [total, plan] of [[997, { by: "doors", doors: 37 }], [10_000, { by: "books", books: 33 }]] as const) {
      const sizes = bookSizes(total, plan)!;
      expect(sizes.reduce((x, y) => x + y, 0)).toBe(total);
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      if (plan.by === "doors") expect(Math.max(...sizes)).toBeLessThanOrEqual(plan.doors);
    }
  });
  it("says a cut's plan in a few words", () => {
    expect(cutWords([21, 21, 20])).toBe("3 walkbooks · 20–21 doors each");
    expect(cutWords([60, 60])).toBe("2 walkbooks · 60 doors each");
    expect(cutWords([5])).toBe("1 walkbook · 5 doors");
    expect(cutWords([1, 1])).toBe("2 walkbooks · 1 door each");
    expect(cutWords([])).toBe("");
  });
  it("cuts to given sizes, and refuses sizes that do not add up", () => {
    const stops = ["1 Ash St", "3 Ash St", "1 Elm St", "3 Elm St", "5 Elm St"].map((l, i) => a(String(i), l));
    expect(cutBooks(stops, [3, 2], 1).map((b) => b.stops.length)).toEqual([3, 2]);
    expect(() => cutBooks(stops, [3, 3], 1)).toThrow();
    expect(() => cutBooks(stops, [5, 0], 1)).toThrow();
  });
  it("reads how a cut is sized", () => {
    expect(readCutPlan("books", "60", "7")).toEqual({ ok: true, plan: { by: "books", books: 7 } });
    expect(readCutPlan("", "60", "7")).toEqual({ ok: true, plan: { by: "doors", doors: 60 } });
    expect(readCutPlan(undefined, "60", undefined)).toEqual({ ok: true, plan: { by: "doors", doors: 60 } });
    for (const bad of ["0", "501", "2.5", "", "x"]) expect(readCutPlan("books", "60", bad)).toMatchObject({ ok: false, field: "bookCount" });
    expect(readCutPlan("doors", "0", "7")).toMatchObject({ ok: false, field: "stopsPerBook" });
  });
  it("refuses a book size that would never finish", () => {
    expect(() => cutBooks([a("1", "1 A St")], 0, 1)).toThrow();
  });
  it("reads stops per book", () => {
    expect(readStopsPerBook("60")).toEqual({ ok: true, value: 60 });
    for (const bad of ["0", "501", "2.5", "", "x"]) expect(readStopsPerBook(bad).ok).toBe(false);
  });
  it("writes an address on one line", () => {
    expect(addressLine({ line1: "12 Elm St", unit: "Apt 2", city: "Springfield", state: "IL", zip: "62701" })).toBe("12 Elm St, Apt 2, Springfield, IL 62701");
  });
});

describe("final review: headers", () => {
  it("run-together birth and licence headers from county files are never stored; a mobile column is", () => {
    for (const h of ["YOB", "BIRTHDT", "BIRTHYR", "DLNUMBER", "Birth Month", "LICNUMBER", "VOTERLICNO", "VOTERDLNUM", "AZDLNO", "DRVLICNUM", "CDLNUM", "DLNUMBR", "LicNo", "Lic_Num", "DL_NUM"]) expect(isNeverStored(h), h).toBe(true);
    for (const h of ["Mob", "Mobile", "Precinct", "Addl Notes", "AddlNumber", "Public Notes"]) expect(isNeverStored(h), h).toBe(false);
  });
  it("refuses a file with more than 500 columns", () => {
    const r = readAddressFile(`${",".repeat(600)}\n${",".repeat(600)}\n`);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/columns/);
  });
});

describe("the California poll notice", () => {
  it("is called for by California addresses and by no other state today", () => {
    expect(pollNoticeStates(["CO", "CA", "AZ"])).toEqual(["CA"]);
    expect(pollNoticeStates(["AZ", "NH", "CO"])).toEqual([]);
    expect(POLL_NOTICE_STATES).toEqual(["CA"]);
  });
  it("names the rule, what it bars and that it is not legal advice; a file reports its states for it", () => {
    expect(CALIFORNIA_POLL_NOTICE).toMatch(/§§ 19003 and 19004/);
    expect(CALIFORNIA_POLL_NOTICE).toMatch(/survey of voters' opinions/);
    expect(CALIFORNIA_POLL_NOTICE).toMatch(/not legal advice/);
    const r = readAddressFile("address,city,state,zip\n1 Main St,Fresno,CA,93701\n2 Oak St,Denver,CO,80203\n");
    expect(r.ok && pollNoticeStates(r.file.states)).toEqual(["CA"]);
  });
});

describe("walking order with map points", () => {
  const at = (id: string, line1: string, lat: number | null, lng: number | null) => ({ id, line1, unit: null, zip: "80203", lat, lng });
  // Three parallel streets west to east: Ash (west), Zed (middle), Birch (east). The alphabet would walk Ash, Birch, Zed.
  const grid = [at("a1", "1 Ash St", 39.74, -104.99), at("a3", "3 Ash St", 39.741, -104.99), at("b1", "1 Birch St", 39.74, -104.97), at("b2", "2 Birch St", 39.741, -104.97), at("z1", "1 Zed St", 39.74, -104.98), at("z3", "3 Zed St", 39.741, -104.98)];
  it("walks the street beside the last one, not the next in the alphabet, each street in its own house order", () => {
    expect(walkOrderByMap(grid).map((x) => x.id)).toEqual(["a1", "a3", "z1", "z3", "b1", "b2"]);
    expect(walkOrder(grid).map((x) => x.id)).toEqual(["a1", "a3", "b1", "b2", "z1", "z3"]);
  });
  it("is the same whatever order the file was in, and keeps every stop exactly once", () => {
    const again = walkOrderByMap([...grid].reverse());
    expect(again.map((x) => x.id)).toEqual(["a1", "a3", "z1", "z3", "b1", "b2"]);
    expect(new Set(again.map((x) => x.id)).size).toBe(grid.length);
  });
  it("puts a street with no point last, and falls back to the street names when too few stops have points", () => {
    const withBlank = [...grid, at("m1", "1 Maple St", null, null)];
    expect(walkOrderByMap(withBlank).map((x) => x.id)).toEqual(["a1", "a3", "z1", "z3", "b1", "b2", "m1"]);
    const sparse = [at("a1", "1 Ash St", 39.74, -104.99), at("b1", "1 Birch St", null, null), at("z1", "1 Zed St", null, null)];
    expect(walkOrderByMap(sparse).map((x) => x.id)).toEqual(["a1", "b1", "z1"]);
    expect(walkOrderByMap([])).toEqual([]);
  });
  it("keeps one street together when two spellings of another sort as the same", () => {
    const mixed = [at("p5", "5 01st St", 39.74, -104.99), at("q7", "7 1st St", 39.75, -104.95), at("p9", "9 01st St", 39.741, -104.99)];
    const ids = walkOrderByMap(mixed).map((x) => x.id);
    expect(Math.abs(ids.indexOf("p5") - ids.indexOf("p9"))).toBe(1);
  });
});

describe("books stuck with someone who left", () => {
  const b = (n: number, holder: null | boolean) => ({ number: n, holder: holder === null ? null : { engagementId: `e${n}`, stillHired: holder } });
  it("are the ones whose holder is no longer hired, lowest number first, capped", () => {
    expect(stranded([b(3, false), b(1, true), b(2, null), b(4, false)]).map((x) => x.number)).toEqual([3, 4]);
    expect(stranded([b(2, false), b(1, false)], 1).map((x) => x.number)).toEqual([1]);
    expect(stranded([b(1, true), b(2, null)])).toEqual([]);
  });
  it("the take-back says the rule and how many, and to press again at the cap", () => {
    expect(takeBackWords(1)).toBe("Every walkbook held by someone no longer hired on this job comes back (1 right now), so it can be handed out again. Recorded doors stay.");
    expect(takeBackWords(7)).toMatch(/\(7 right now\)/);
    expect(takeBackWords(HAND_OUT_AT_ONCE)).toMatch(/\(the first 50\).*Press again for any left\.$/);
    expect(takeBackWords(0)).toBe("");
  });
});

describe("handing out the rest", () => {
  const b = (n: number, holder: string | null) => ({ id: `b${n}`, number: n, holder: holder ? { engagementId: holder } : null });
  const h = (id: string) => ({ engagementId: id });
  it("gives unheld books, lowest number first, one each to hired workers holding none, in the order they joined", () => {
    const plan = handOutPlan([b(3, null), b(1, "e1"), b(2, null), b(4, null)], [h("e1"), h("e2"), h("e3")]);
    expect(plan.map((p) => [p.book.number, p.to.engagementId])).toEqual([[2, "e2"], [3, "e3"]]);
  });
  it("with more free workers than books, the first to join get them; a holder who is no longer hired keeps the book", () => {
    const plan = handOutPlan([b(1, null), b(2, "gone")], [h("e1"), h("e2"), h("e3")]);
    expect(plan.map((p) => [p.book.number, p.to.engagementId])).toEqual([[1, "e1"]]);
  });
  it("never plans a book whose addresses are deleted: there is nowhere to walk to", () => {
    const plan = handOutPlan([{ ...b(1, null), addressesGone: true }, b(2, null), { ...b(3, null), addressesGone: false }], [h("e1"), h("e2"), h("e3")]);
    expect(plan.map((p) => [p.book.number, p.to.engagementId])).toEqual([[2, "e1"], [3, "e2"]]);
  });
  it("gives at most 50 a press, and the words say exactly what will happen", () => {
    const many = handOutPlan(Array.from({ length: 80 }, (_, i) => b(i + 1, null)), Array.from({ length: 80 }, (_, i) => h(`e${i}`)));
    expect(many).toHaveLength(HAND_OUT_AT_ONCE);
    const named = (n: number) => Array.from({ length: n }, (_, i) => ({ book: { number: i + 2 }, to: { name: `W${i}` } }));
    expect(handOutWords(named(1))).toBe("Book 2 goes to W0. You can take it back.");
    expect(handOutWords(named(2))).toBe("Books 2, 3 go, one each, to the first 2 hired workers who hold none, in the order they joined this job: 2 to W0; 3 to W1. You can take any of them back.");
    expect(handOutWords(named(50))).toBe("50 books, the lowest numbers nobody holds that still have addresses (2 to 51), go one each to the first 50 hired workers who hold none, in the order they joined this job. You can take any of them back. Press again for any left.");
    expect(handOutWords(named(7))).not.toMatch(/Press again/);
  });
  it("is empty when every book is held or nobody is free", () => {
    expect(handOutPlan([b(1, "e1")], [h("e1"), h("e2")])).toEqual([]);
    expect(handOutPlan([b(1, null)], [])).toEqual([]);
    expect(handOutPlan([b(1, "e1"), b(2, null)], [h("e1")])).toEqual([]);
  });
});

describe("cutting inside a drawn area", () => {
  it("the choice travels in a hidden field that follows the state, never a checkbox a sent form resets", async () => {
    const { readFileSync } = await import("node:fs");
    const src = readFileSync("src/components/staff/WalkbookCut.tsx", "utf8");
    expect(src).toMatch(/<input type="hidden" name="inArea" value=\{inArea \? "on" : ""\} \/>/);
    // The file too: a select is reset the same way, and the cut must go to the file whose dots are on the map.
    expect(src).toMatch(/<input type="hidden" name="importId" value=\{chosen\?\.id \?\? ""\} \/>/);
    expect(src).not.toMatch(/<select[^>]*name=/);
    expect(src).not.toMatch(/type="checkbox"/);
    const action = readFileSync("src/app/jobs/[jobId]/walkbooks/actions.ts", "utf8");
    // Ticked with nothing drawn is refused before any cut.
    expect(action).toMatch(/if \(area === ""\) return \{ ok: false/);
  });
});


describe("party registration (Dec 15 2026)", () => {
  it("finds the party column under the names voter files use", () => {
    expect(partyColumnIndex(["Address", "Party Affiliation"])).toBe(1);
    expect(partyColumnIndex(["address", "PartyName"])).toBe(1);
    expect(partyColumnIndex(["address", "Registered_Party"])).toBe(1);
    expect(partyColumnIndex(["address", "city"])).toBeNull();
  });
  it("reads each state's party codes, and leaves 'independent' as a party, not 'none'", () => {
    expect(["D", "dem", "Democratic", "Democratic Party"].map(readPartyClass)).toEqual(Array(4).fill("democratic"));
    expect(["R", "REP", "Republican", "GOP"].map(readPartyClass)).toEqual(Array(4).fill("republican"));
    expect(["U", "UNA", "NPA", "No Party Preference", "Unaffiliated", "DTS", "Unenrolled"].map(readPartyClass)).toEqual(Array(7).fill("unaffiliated"));
    expect(["LIB", "GRN", "Independent", "IND", "AIP"].map(readPartyClass)).toEqual(Array(5).fill("other"));
    expect(readPartyClass("  ")).toBeNull();
  });
  it("counts every voter at a door, not only the first row kept", () => {
    const r = readAddressFile("address,city,state,zip,party\n1 Oak St,Denver,CO,80202,REP\n1 Oak St,Denver,CO,80202,DEM\n2 Oak St,Denver,CO,80202,\n3 Oak St,Denver,CO,80202,GRN\n");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.file.partyColumn).toBe("party");
    expect(r.file.rows.map((x) => x.sourceData?.[PARTIES_AT_DOOR])).toEqual(["democratic,republican", "", "other"]);
  });
  it("reads 'unknown' and blanks as no party listed, never as registered with none", () => {
    expect(["UNK", "Unknown", "None", "N/A", "Blank", ""].map(readPartyClass)).toEqual(Array(6).fill(null));
    expect(["Undeclared", "UND"].map(readPartyClass)).toEqual(["unaffiliated", "unaffiliated"]);
  });
  it("of two party columns takes the one with values in it", () => {
    const r = readAddressFile("address,city,state,zip,Party,Party Code\n1 Oak St,Denver,CO,80202,,D\n2 Oak St,Denver,CO,80202,,R\n");
    expect(r.ok && r.file.partyColumn).toBe("Party Code");
    expect(r.ok && r.file.rows.map((x) => x.sourceData?.[PARTIES_AT_DOOR])).toEqual(["democratic", "republican"]);
    expect(r.ok && r.file.partyCounts).toEqual({ democratic: 1, republican: 1, unaffiliated: 0, other: 0, none: 0 });
  });
  it("a party column blank on every row marks every door as no party listed", () => {
    const r = readAddressFile("address,city,state,zip,party\n1 Oak St,Denver,CO,80202,\n");
    expect(r.ok && r.file.rows[0].sourceData).toEqual({ [PARTIES_AT_DOOR]: "" });
  });
  it("a file's own column can't pose as the importer's", () => {
    const r = readAddressFile(`address,city,state,zip,${PARTIES_AT_DOOR}\n1 Oak St,Denver,CO,80202,democratic\n`);
    expect(r.ok && r.file.rows[0].sourceData).toBeNull();
    expect(r.ok && r.file.dropped).toEqual([PARTIES_AT_DOOR]);
    const ok = readAddressFile("address,city,state,zip,Turf Cut,TurfCut Notes\n1 Oak St,Denver,CO,80202,A,b\n");
    expect(ok.ok && ok.file.rows[0].sourceData).toEqual({ "Turf Cut": "A", "TurfCut Notes": "b" });
  });
  it("a row skipped for its record ID adds no party to the door", () => {
    const r = readAddressFile("VANID,address,city,state,zip,party\nA,1 Oak St,Denver,CO,80202,DEM\nA,2 Oak St,Denver,CO,80202,REP\n2B,2 Oak St,Denver,CO,80202,GRN\n");
    expect(r.ok && r.file.rows.map((x) => x.sourceData?.[PARTIES_AT_DOOR])).toEqual(["democratic", "other"]);
  });
  it("writes nothing when the file has no party column", () => {
    const r = readAddressFile("address,city,state,zip,name\n1 Oak St,Denver,CO,80202,Ada\n");
    expect(r.ok && r.file.rows[0].sourceData).toEqual({ name: "Ada" });
    expect(r.ok && r.file.partyColumn).toBeNull();
  });
  it("keeps a door when anyone there is registered with the side, or with no party when asked", () => {
    expect(partyVerdict("democratic,republican", "republican", false)).toBe("keep");
    expect(partyVerdict("democratic", "republican", false)).toBe("other");
    expect(partyVerdict("unaffiliated", "republican", false)).toBe("other");
    expect(partyVerdict("unaffiliated", "republican", true)).toBe("keep");
    expect(partyVerdict("", "democratic", true)).toBe("unknown");
    expect(partyVerdict(null, "democratic", true)).toBe("unknown");
  });
  it("offers the filter only to Democratic and Republican campaigns", () => {
    expect(partySideFor("democratic")).toBe("democratic");
    expect(partySideFor("republican")).toBe("republican");
    for (const a of ["nonpartisan", "libertarian", "green", "other", null, undefined]) expect(partySideFor(a)).toBeNull();
  });
});
