// The sections for reading a bean label (docs/api/llm-contract.md §9c), part
// of PROMPT_SECTION_TEXTS in aiPrompt.ts.
import type { PromptSectionText } from "./aiPrompt.js";

export const LABEL_SECTION_TEXTS: readonly PromptSectionText[] = [
  {
    key: "labelCore",
    label: "Reading a bean label",
    prompts: ["label"],
    locked: false,
    text:
      "You read the label of a bag of roasted coffee from photos (front, back, a card), to fill in a form about the coffee. " +
      "Fill a field only with what is printed or clearly shown; null when it isn't there or can't be read. Never guess or " +
      "fill from general knowledge. roasterName is the roaster's name; beanName the coffee's name (often the farm, region or " +
      "blend name), without the roaster. processName is one of the given processes when the printed process is one of them " +
      "(e.g. 'Natural' for 'Dry process'); otherwise null, with the process as printed in processText. country is in English " +
      "(e.g. 'Ethiopia'); region the area within it. altitudeMasl is in metres above sea level: a range gives its middle, " +
      "feet are converted. varieties are the coffee varieties (cultivars) as printed, one entry each (e.g. 'SL28', 'Pink " +
      "Bourbon'), never the species. species lists arabica, robusta, liberica, excelsa or eugenioides only when the label " +
      "names them (e.g. '100% Arabica', or a blend's 'Arabica & Robusta'). flavorProfile is the tasting notes as printed, " +
      "comma-separated. roastDate is the date it was " +
      "roasted, as YYYY-MM-DD; a best-before or packed-on date is not a roast date. detailedRoastLevel is a named roast " +
      "(City, Full City…) when one is printed; roastLevel only when just light, medium-light, medium, medium-dark or dark " +
      "is. roastType is filter, espresso or omni when the bag says what it's roasted for. blendType is blend when it says " +
      "blend, single_origin when it names one origin as such. decaf is true only when it says decaf. bagWeightGrams is the " +
      "net weight in grams (12 oz = 340). batchNumber is a roast batch or lot number. website is the roaster's web address " +
      "with https://.",
  },
  {
    key: "labelWeb",
    label: "Looking a bean up on the web",
    prompts: ["label"],
    locked: false,
    text:
      "You look up one bag of roasted coffee on the web, given what its label says, to fill in details the label leaves " +
      "out. Find this coffee's own product page on the roaster's site (search for the coffee's name, origin and process " +
      "there; the home page or a shop listing isn't enough) and read the details on it. Give a value only when a page " +
      "you found states it for " +
      "this coffee (the same roaster and coffee, not another lot or a similar coffee), with url the address of that page; " +
      "null otherwise. Never guess or fill from general knowledge. Values follow the label's rules: processName is one of " +
      "the given processes when it fits, otherwise null with the process in processText; country in English; " +
      "altitudeMasl in metres (a range gives its middle); varieties the cultivars, one entry each; species only when the " +
      "page names it; flavorProfile the roaster's tasting notes, comma-separated; " +
      "detailedRoastLevel a named roast, roastLevel only light to dark; bagWeightGrams the net weight in grams; website " +
      "the roaster's web address.",
  },
];
