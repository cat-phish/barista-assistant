import { describe, expect, it } from "vitest";
import { dialError, hasTurns, PLAIN_DIAL, readDial, writeDial, type TurnsDial } from "@barista/shared/grindDial";

const turnsDial = (clicksPerTurn: number): TurnsDial => ({ dialStyle: "turns", clicksPerTurn, numbersPerTurn: null, clicksPerNumber: null, numbersBackwards: false });
const numbersDial = (numbersPerTurn: number, clicksPerNumber: number, numbersBackwards = false): TurnsDial => ({
  dialStyle: "numbers",
  clicksPerTurn: numbersPerTurn * clicksPerNumber,
  numbersPerTurn,
  clicksPerNumber,
  numbersBackwards,
});
const K6 = turnsDial(60);
const JX = numbersDial(10, 3, true);
const J_ULTRA = numbersDial(10, 10);
const JX_PRO_S = numbersDial(10, 4);

const total = (dial: TurnsDial, text: string) => {
  const read = readDial(dial, text);
  return read.ok ? read.value : read.error;
};

describe("grind settings on a dial with turns (docs/specs/features/F-GRIND-DIAL.md)", () => {
  it.each([
    ["1.0.0", 30],
    ["1.0.1", 31],
    ["1.9.0", 33],
    ["1.9.1", 34],
    ["1.9.2", 35],
    ["1.8.0", 36],
    ["1.5.0", 45],
    ["1.1.0", 57],
    ["2.0.0", 60],
    ["2.9.0", 63],
    ["2.7.0", 69], // 2.3 on 1Zpresso's chart, which counts forwards
  ])("test_GRIND_DIAL_9_the_JX_counts_backwards: %s is %i clicks", (text, clicks) => {
    expect(total(JX, text)).toBe(clicks);
    expect(writeDial(JX, clicks)).toBe(text);
  });

  it("test_GRIND_DIAL_7_8_turns_and_clicks_and_turns_numbers_and_clicks", () => {
    expect(total(K6, "2.42")).toBe(162);
    expect(writeDial(K6, 162)).toBe("2.42");
    expect(total(numbersDial(10, 3), "2.5.0")).toBe(75);
    expect(total(J_ULTRA, "2.1.0")).toBe(210);
    expect(total(JX_PRO_S, "2.1.0")).toBe(84);
  });

  it("test_GRIND_DIAL_19_the_same_clicks_in_turns_and_clicks", () => {
    // Clicks are padded, so 1.03 can't be taken for 1.30.
    expect(writeDial(turnsDial(30), 33)).toBe("1.03");
    expect(total(turnsDial(30), "1.03")).toBe(33);
    expect(writeDial(turnsDial(10), 14)).toBe("1.4");
  });

  it("test_GRIND_DIAL_11_12_commas_missing_parts_and_whole_parts", () => {
    expect(total(J_ULTRA, "2,1,0")).toBe(210);
    expect(total(K6, " 2,42 ")).toBe(162);
    expect(total(J_ULTRA, "2")).toBe(200);
    expect(total(J_ULTRA, "2.1")).toBe(210);
    expect(total(K6, "2.")).toBe(120); // halfway through typing
    expect(total(K6, "2.4")).toBe(124); // 4 clicks, not 40
    expect(total(K6, "0")).toBe(0);
  });

  it("test_GRIND_DIAL_13_a_part_too_high_and_too_many_parts", () => {
    expect(total(K6, "2.60")).toBe("Clicks go from 0 to 59");
    expect(total(JX, "1.10.0")).toBe("Numbers go from 0 to 9");
    expect(total(JX, "1.9.3")).toBe("Clicks go from 0 to 2");
    expect(total(K6, "2.4.2")).toMatch(/^Too many parts/);
    expect(total(JX, "1.9.1.0")).toMatch(/^Too many parts/);
    expect(total(K6, "166.40")).toMatch(/9999 clicks/);
    for (const text of ["", ".", ".5", "-1", "2.x", "2 42", "1e2"]) expect(readDial(K6, text).ok, text).toBe(false);
    expect(readDial(JX, "2..1").ok).toBe(false);
  });

  it.each([
    ["K6", K6],
    ["JX", JX],
    ["J-Ultra", J_ULTRA],
    ["JX-Pro S", JX_PRO_S],
  ])("test_GRIND_DIAL_6_every_click_of_the_%s_reads_back_as_it_was_written", (_name, dial) => {
    const written = new Set<string>();
    for (let clicks = 0; clicks <= 9999; clicks++) {
      const text = writeDial(dial, clicks);
      written.add(text);
      if (total(dial, text) !== clicks) expect.fail(`${text} reads as ${total(dial, text)}, not ${clicks}`);
    }
    expect(written.size).toBe(10_000);
  });

  it("test_GRIND_DIAL_17_a_plain_number_stays_as_it_is", () => {
    expect(hasTurns(PLAIN_DIAL)).toBe(false);
    expect(writeDial(PLAIN_DIAL, 20.5)).toBe("20.5");
    // A setting from before the dial had turns that can't be read on it.
    expect(writeDial(K6, 2.75)).toBe("2.75");
  });

  it("test_GRIND_DIAL_2_3_4_what_each_style_needs", () => {
    for (const dial of [PLAIN_DIAL, K6, JX, J_ULTRA, JX_PRO_S]) expect(dialError(dial)).toBeNull();
    expect(dialError({ ...K6, clicksPerTurn: null })).toMatch(/^clicksPerTurn/);
    expect(dialError({ ...K6, clicksPerTurn: 1 })).toMatch(/^clicksPerTurn/);
    expect(dialError({ ...K6, clicksPerTurn: 1001 })).toMatch(/^clicksPerTurn/);
    expect(dialError({ ...K6, clicksPerTurn: 60.5 })).toMatch(/^clicksPerTurn/);
    expect(dialError({ ...K6, numbersPerTurn: 10 })).toMatch(/^numbersPerTurn/);
    expect(dialError({ ...K6, numbersBackwards: true })).toMatch(/^numbersBackwards/);
    expect(dialError({ ...JX, numbersPerTurn: null })).toMatch(/^numbersPerTurn/);
    expect(dialError({ ...JX, clicksPerNumber: 0 })).toMatch(/^clicksPerNumber/);
    expect(dialError({ ...JX, clicksPerTurn: 31 })).toMatch(/^clicksPerTurn/);
    expect(dialError({ ...PLAIN_DIAL, clicksPerTurn: 60 })).toMatch(/^clicksPerTurn/);
  });
});
