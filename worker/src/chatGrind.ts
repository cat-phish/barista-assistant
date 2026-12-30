// Grind settings in an AI chat on grinders that count in turns
// (docs/api/llm-contract.md §9e, GRIND-DIAL-35 to 38): what the AI is told of
// their dials, and its settings written the dial's way when a reply is saved.
import { hasTurns, writeDial, writeGrindForms, type Dial, type TurnsDial } from "@barista/shared/grindDial";

export type ChatGrinder = Dial & { name: string };

// As names compare in the database: case doesn't count. The AI may escape one
// in a table or a proposal's JSON.
const nameKey = (name: string): string => name.replace(/\\(.)/g, "$1").trim().toLowerCase();

// A reply's text with its settings written out, for these grinders.
export function grindWriter(grinders: Iterable<ChatGrinder>): (text: string) => string {
  const byName = new Map([...grinders].map((g) => [nameKey(g.name), g]));
  return (text) => writeGrindForms(text, (name) => byName.get(nameKey(name)));
}
// The same for every text in the reply's proposal blocks, which are JSON.
export const writeInBlocks = (blocks: unknown[], write: (text: string) => string): unknown[] =>
  JSON.parse(JSON.stringify(blocks), (_, v: unknown) => (typeof v === "string" ? write(v) : v)) as unknown[];

// One turn in total clicks, so the AI needn't work out numbers that run backwards.
function sample(dial: TurnsDial): string {
  const turn = dial.clicksPerTurn;
  const totals = dial.dialStyle === "turns" ? [turn, turn + 1, 2 * turn] : Array.from({ length: dial.numbersPerTurn + 1 }, (_, i) => turn + i * dial.clicksPerNumber);
  return totals.map((t) => `${writeDial(dial, t)} = ${t}`).join(", ");
}

// The setup of each dial with turns, a line each (GRIND-DIAL-38). null: there
// are none, and the chat's prompt says nothing about them. hidden: "Grinder
// details" is off, so the prompt gets its rule but no setup.
export function dialLines(grinders: Iterable<ChatGrinder>, hidden = false): string[] | null {
  const lines = [...grinders].flatMap((g) => {
    if (!hasTurns(g)) return [];
    const parts =
      g.dialStyle === "turns"
        ? `written turns.clicks, ${g.clicksPerTurn} clicks per turn`
        : `written turns.number.clicks, ${g.clicksPerTurn} clicks per turn, ${g.numbersPerTurn} numbers of ${g.clicksPerNumber} clicks${g.numbersBackwards ? ", the numbers run backwards within a turn" : ""}`;
    return [`${JSON.stringify(g.name)}: ${parts}. In total clicks: ${sample(g)}`];
  });
  if (!lines.length) return null;
  return hidden ? [] : lines;
}

export const DIALS_INTRO =
  "How the dials of their grinders that count in turns write a setting, one line per grinder, with a turn's settings in total clicks. " +
  "Each part is a whole number, so 2.4 is 2 turns and 4 clicks; parts left off at the end are 0, a comma is a dot, and the last part always adds clicks:";

export const CHAT_GRIND =
  'Grinders that count in turns: a grinder or setting with settingUnit "clicks from zero" has settings in total clicks from zero, whole numbers, higher is coarser, and one click is the smallest move; its usualAdjustment is in clicks too. ' +
  "Their dial writes the same setting another way, which the app adds for you. So whenever your text names a setting on such a grinder, write it only as [[grind 34 | 1Zpresso JX]]: the total clicks, then the grinder's name exactly as you were given it. " +
  'The app turns that into the dial\'s own writing with the clicks after it, like "1.9.1 (34 clicks)". Never write the dial\'s way yourself, and don\'t add the clicks again; earlier replies show what the app made of yours, so don\'t copy how they look. ' +
  'A change is plain words ("4 clicks finer"), and a proposal\'s grindSetting is the total clicks as a number. Use this form for no other grinder. ' +
  "When they type a setting the dial's way (\"I'm at 1.9.1\"), work out its total clicks from that dial's line in the data, and repeat it in your reply in the form above, so they can see if you misread it. If the dial has no line there, don't guess: ask for the clicks from zero.";
