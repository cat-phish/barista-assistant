// What a workspace can keep from the AI (docs/api/llm-contract.md §9, "What
// the AI sees"): WorkspaceSettings.aiHidden lists these keys. The worker
// leaves hidden details out of the analysis input and its prompt. The
// frontend has the labels (lib/aiDetails.ts).
export const AI_DETAILS = [
  // The brew
  "tds", // TDS and extraction yield
  "temp", // water temperature (brew, recipe, steps)
  "marks", // timer marks (first drop, step ends, holds)
  "prepTools",
  "problems",
  "grinderWeights", // beans in / grounds out, retention
  "rpm", // grinder speed
  "drink", // the drink it was for, its ingredients and the drink tasting
  "servings", // a cold brew batch's servings: dilution, rating, notes, flavors
  "water", // the water profile, name and figures
  "waterMinerals", // only the figures (the name stays)
  // The bean
  "origin", // origin area, country, region
  "altitude",
  "variety", // varieties and species
  "process",
  "flavorProfile",
  "roastType",
  "roastLevel",
  "weightLoss", // roast weight loss
  "decafBlend", // decaf and single origin / blend
  "batchNumber",
  // Recipe and equipment
  "recipeSteps",
  "grindStartingPoints",
  "grinderDetails", // burrs, range, step size, typical settings and their offset… (the name stays)
  "machine", // an espresso machine's controls
  // History
  "unratedHistory", // earlier brews without a rating, in what "Suggest parameters" sends
  "analyzeUnrated", // analyzing a brew that isn't rated yet
  "brewProfile", // running figures from all of the barista's rated brews
  "learnedPreferences", // learned preferences and recent likes/dislikes; also stops learning
  "experiments", // finished experiments' results, which option a cup was; also kept from learning
] as const;
export type AiDetail = (typeof AI_DETAILS)[number];
