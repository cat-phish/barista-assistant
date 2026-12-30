import { PLAIN_DIAL, UNREADABLE_SETTING, withoutFormStart, writeGrindForms, type Dial } from "@barista/shared/grindDial";
import { describe, expect, it } from "vitest";
import { CHAT_GRIND, dialLines, DIALS_INTRO, grindWriter, writeInBlocks } from "../src/chatGrind.js";
import { buildChatData, buildChatSystem } from "../src/prompt.js";

const JX: Dial = { dialStyle: "numbers", clicksPerTurn: 30, numbersPerTurn: 10, clicksPerNumber: 3, numbersBackwards: true };
const K6: Dial = { ...PLAIN_DIAL, dialStyle: "turns", clicksPerTurn: 60 };
const grinders = [
  { name: "1Zpresso JX", ...JX },
  { name: "K6 [blue]", ...K6 },
  { name: 'My "K6"', ...K6 },
  { name: "Ode", ...PLAIN_DIAL },
];
const write = grindWriter(grinders);

describe("a setting in a chat reply (GRIND-DIAL-35, 36)", () => {
  it("GRIND-DIAL-35: is written the dial's way with its clicks, numbers running backwards too", () => {
    expect(write("Stay at [[grind 34 | 1Zpresso JX]].")).toBe("Stay at 1.9.1 (34 clicks).");
    expect(write("From [[grind 162 | K6 [blue]]] to **[[grind 158 | K6 [blue]]]**")).toBe("From 2.42 (162 clicks) to **2.38 (158 clicks)**");
    expect(write("[[grind 1 | 1Zpresso JX]]")).toBe("0.0.1 (1 click)");
  });

  it("forgives spacing, case and a table's escaped |", () => {
    expect(write("[[Grind 34|1zpresso jx]]")).toBe("1.9.1 (34 clicks)");
    expect(write("| JX | [[grind 34 \\| 1Zpresso JX]] |")).toBe("| JX | 1.9.1 (34 clicks) |");
  });

  it("a plain number grinder's setting is its number, not clicks", () => {
    expect(write("[[grind 18 | Ode]] or [[grind 18.5 | Ode]]")).toBe("18 or 18.5");
  });

  it.each([
    ["an unknown grinder", "[[grind 34 | Comandante]]"],
    ["no grinder", "[[grind 34]]"],
    ["no |", "[[grind 34 1Zpresso JX]]"],
    ["the unit written too", "[[grind 34 clicks | 1Zpresso JX]]"],
    ["a bracket short", "[[grind 34 | 1Zpresso JX]"],
    ["a bracket short at the start", "[grind 34 | 1Zpresso JX]]"],
    ["one bracket each side", "[grind 34 | 1Zpresso JX]"],
  ])("GRIND-DIAL-36: %s shows the clicks alone", (_, form) => {
    expect(write(`At ${form}, then finer.`)).toBe("At 34 clicks, then finer.");
  });

  it("GRIND-DIAL-36: a form never closed shows the clicks and keeps the text after it", () => {
    expect(write("Use [[grind 34 | and stay there.\nThen [[grind 36 | 1Zpresso JX]].")).toBe("Use 34 clicks and stay there.\nThen 1.8.0 (36 clicks).");
  });

  it("GRIND-DIAL-36: never guesses at what isn't whole clicks", () => {
    // The dial's own writing, a range, a name first, and a number cut short.
    for (const form of ["[[grind 1.9.1 | 1Zpresso JX]]", "[[grind 2.42 | K6 [blue]]]", "[[grind 34-36 | 1Zpresso JX]]", "[[grind K6 | 34]]", "[[grind | 1Zpresso JX]]", "[[grind 3"]) {
      expect(write(form)).toBe(UNREADABLE_SETTING);
    }
    expect(write("[[grind 12000 | 1Zpresso JX]]")).toBe("12000 clicks");
  });

  it("leaves other text alone: a link, a list, a word that starts with grind", () => {
    const text = "[grind size](https://example.com), [[notes]], [[grinder 3]], grind 34 | JX, [1]";
    expect(write(text)).toBe(text);
  });

  it("writes them in proposal blocks too, and leaves the numbers as they were", () => {
    const block = { kind: "brew", from: "a1", title: "Finer", why: "Go to [[grind 34 | 1Zpresso JX]]", grindSetting: 34, tempC: null };
    expect(writeInBlocks([block], write)).toEqual([{ ...block, why: "Go to 1.9.1 (34 clicks)" }]);
    expect(writeInBlocks(JSON.parse('[{"why":"[[grind 162 | My \\"K6\\"]]"}]') as unknown[], write)).toEqual([{ why: "2.42 (162 clicks)" }]);
  });
});

describe("a reply still being written (GRIND-DIAL-37)", () => {
  const streamed = (text: string) => writeGrindForms(withoutFormStart(text));

  it.each(["[[grind 34 | 1Zpresso JX]]", "[[ grind 34 | K6 [blue]]]", "[[grind 34 | 1Zpresso JX]", "[grind 34 | 1Zpresso JX]"])("%s never shows, wherever it's cut", (form) => {
    const text = `Go to ${form} now.`;
    for (let end = 0; end <= text.length; end++) {
      const shown = streamed(text.slice(0, end));
      expect("Go to 34 clicks now.".startsWith(shown), shown).toBe(true);
    }
    expect(streamed(text)).toBe("Go to 34 clicks now.");
  });

  it("holds back nothing else", () => {
    for (const text of ["See [this", "See [grinders", "- [x] done", "Grind 34 | JX"]) expect(streamed(text)).toBe(text);
  });
});

describe("what the AI is told (GRIND-DIAL-38)", () => {
  it("gets each dial with turns, with one turn worked out", () => {
    expect(dialLines(grinders)).toEqual([
      '"1Zpresso JX": written turns.number.clicks, 30 clicks per turn, 10 numbers of 3 clicks, the numbers run backwards within a turn. In total clicks: ' +
        "1.0.0 = 30, 1.9.0 = 33, 1.8.0 = 36, 1.7.0 = 39, 1.6.0 = 42, 1.5.0 = 45, 1.4.0 = 48, 1.3.0 = 51, 1.2.0 = 54, 1.1.0 = 57, 2.0.0 = 60",
      '"K6 [blue]": written turns.clicks, 60 clicks per turn. In total clicks: 1.00 = 60, 1.01 = 61, 2.00 = 120',
      '"My \\"K6\\"": written turns.clicks, 60 clicks per turn. In total clicks: 1.00 = 60, 1.01 = 61, 2.00 = 120',
    ]);
  });

  it("no such grinder: nothing about dials; Grinder details off: the rule without the setup", () => {
    expect(dialLines([grinders[3]!])).toBeNull();
    expect(dialLines(grinders, true)).toEqual([]);
    expect(buildChatSystem()).not.toContain(CHAT_GRIND);
    expect(buildChatSystem(undefined, true)).toContain(CHAT_GRIND);
    expect(buildChatData([], null, null, [])).toBeNull();
  });

  it("the setup goes with the data, not in the system prompt: the names are other members' text", () => {
    const lines = dialLines(grinders)!;
    expect(buildChatData([], null, null, lines)).toContain(`${DIALS_INTRO}\n${lines.join("\n")}`);
    expect(CHAT_GRIND).toMatch(/repeat it in your reply/);
  });
});
