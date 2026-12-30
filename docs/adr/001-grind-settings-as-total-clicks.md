# ADR-001: Store Ringed Grind Settings as Total Clicks

- **Date:** 2026-12-29
- **Status:** Accepted

## Context
A grind setting is stored as one number, the number on the grinder's dial. Some
grinders count in turns instead. A 1Zpresso J-Ultra setting of "2.1.0" means 2
turns, 1 number and 0 clicks, which isn't a decimal. A Kingrinder K6 setting of
"2.42" means 2 turns and 42 clicks, but reads as the decimal 2.42. Some dials
also number backwards within a turn: on a 1Zpresso JX, 1.9 is finer than 1.5.

## Decision
A grinder has a dial style: plain number, turns and clicks, or turns, numbers and
clicks. For the two styles with turns, the stored setting is the total clicks
from zero, so a higher number is always coarser. The app converts it to and from
the dial's style when it shows or reads a setting. Plain-number grinders keep
storing the number on the dial, as before.

The AI gets total clicks and only talks about changes ("4 clicks finer"). It never
writes a setting in the dial's style. In an AI chat it may also name a setting in
total clicks, and the app's code adds the dial's style next to it.

## Alternatives Considered
- **Store the text as typed ("2.1.0"):** Sorting, charts, ranges and the AI's
  math would each have to parse it, and backwards dials would sort wrongly.
- **Store turns, numbers and clicks in separate columns:** Every table that holds
  a setting would need three columns instead of one.

## Consequences
- Charts, ranges, last settings and suggestions keep working on one number.
- Every place that shows or reads a setting needs the grinder's dial style.
- Changing clicks per turn on a grinder with history changes what its stored
  numbers mean, so the app has to offer to convert them.
- Going back to storing dial text would need a data migration.
