import { describe, expect, it } from "vitest";
import { answersFor, doorInHand, tapOutcome } from "./walk-card";
import { fieldsFor, OUTCOME_KINDS } from "./stop-outcomes";

describe("the door card on the worker's full-screen map", () => {
  it("saves the same answers the list's panel would, per work type and outcome", () => {
    expect(answersFor("CANVASS", "DONE", { talked_to: true }, 0)).toEqual({ talked_to: true, left_literature: false });
    expect(answersFor("CANVASS", "NOT_HOME", { left_literature: true, talked_to: true }, 3)).toEqual({ left_literature: true });
    expect(answersFor("CANVASS", "REFUSED", { talked_to: true }, 9)).toEqual({});
    expect(answersFor("PETITION", "DONE", {}, 7)).toEqual({ signatures: 7 });
    expect(answersFor("PETITION", "DONE", {}, 999)).toEqual({ signatures: 50 });
    expect(answersFor("PETITION", "DONE", {}, -2)).toEqual({ signatures: 0 });
    // Never a key the work type doesn't record at that outcome.
    for (const type of ["CANVASS", "PETITION"] as const) for (const k of OUTCOME_KINDS) expect(Object.keys(answersFor(type, k, { talked_to: true, left_literature: true }, 4)).sort()).toEqual(fieldsFor(type, k).map((f) => f.key).sort());
  });

  it("one tap saves a blank door only where the outcome asks nothing more", () => {
    expect(tapOutcome("CANVASS", null, "REFUSED")).toBe("save");
    expect(tapOutcome("PETITION", null, "NOT_HOME")).toBe("save");
    expect(tapOutcome("CANVASS", null, "DONE")).toBe("choose");
    expect(tapOutcome("CANVASS", null, "NOT_HOME")).toBe("choose");
    expect(tapOutcome("PETITION", null, "DONE")).toBe("choose");
  });

  it("never replaces a recorded outcome on one tap, and a second tap on the same outcome records nothing", () => {
    for (const type of ["CANVASS", "PETITION"] as const)
      for (const held of OUTCOME_KINDS)
        for (const tapped of OUTCOME_KINDS) expect(tapOutcome(type, held, tapped), `${type} ${held} ${tapped}`).not.toBe("save");
    expect(tapOutcome("CANVASS", "REFUSED", "REFUSED")).toBe("nothing");
    // Its fields can still be changed: the outcome opens them again.
    expect(tapOutcome("PETITION", "DONE", "DONE")).toBe("choose");
    expect(tapOutcome("CANVASS", "REFUSED", "DONE")).toBe("choose");
  });

  it("shows the picked door, else the next blank one, and never jumps to a door to come back to", () => {
    const stops = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(doorInHand(stops, null, { stop: stops[1], why: "new" })?.id).toBe("b");
    expect(doorInHand(stops, "c", { stop: stops[1], why: "new" })?.id).toBe("c");
    expect(doorInHand(stops, null, { stop: stops[0], why: "notHome" })).toBeNull();
    expect(doorInHand(stops, null, { stop: stops[0], why: "back" })).toBeNull();
    expect(doorInHand(stops, null, null)).toBeNull();
    // A picked door that has left the book (handed on, refreshed away) is not shown.
    expect(doorInHand(stops, "gone", { stop: stops[2], why: "new" })?.id).toBe("c");
    expect(doorInHand(stops, "gone", null)).toBeNull();
  });
});
