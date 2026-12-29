// Field visibility (docs/api/workspaces.md §2, "Field visibility"): the
// optional fields of the brew, bean, recipe, green coffee and roast forms that a workspace can
// hide (Settings → Fields). Required fields aren't listed, so they can't be.
// Every new optional field on these forms gets an entry here.

export type FieldForm = 'brew' | 'bean' | 'recipe' | 'green' | 'roast';

export interface FieldInfo {
  key: string; // `${form}.${name}`, stored in settings.hiddenFields
  form: FieldForm;
  label: string;
  hint?: string;
}

const brew = (name: string, label: string, hint?: string): FieldInfo => ({ key: `brew.${name}`, form: 'brew', label, hint });
const bean = (name: string, label: string, hint?: string): FieldInfo => ({ key: `bean.${name}`, form: 'bean', label, hint });
const recipe = (name: string, label: string, hint?: string): FieldInfo => ({ key: `recipe.${name}`, form: 'recipe', label, hint });
const green = (name: string, label: string, hint?: string): FieldInfo => ({ key: `green.${name}`, form: 'green', label, hint });
const roast = (name: string, label: string, hint?: string): FieldInfo => ({ key: `roast.${name}`, form: 'roast', label, hint });

// In the order the forms show them.
export const FIELDS = [
  brew('scaleSlider', 'Scale slider (brew setup)', 'Half to double the recipe’s batch at its ratio; the amounts can always be typed'),
  brew('ice', 'Ice (flash chilled)', 'Ice in the server the hot water is brewed onto'),
  brew('yield', 'Yield', 'The weighed brewed coffee (filter; a shot always records its weight)'),
  brew('vessel', 'Vessel', 'Weigh the yield in a carafe or mug and subtract it (Bar setup → Vessels)'),
  brew('tds', 'TDS and Brix', 'Refractometer reading and the extraction worked out from it'),
  brew('temp', 'Water temperature'),
  brew('stepTempsFollow', 'Step temps follow the water temp', 'Only asked for on recipes with step temperatures'),
  brew('grinder', 'Grinder'),
  brew('grind', 'Grind setting'),
  brew('rpm', 'Grind speed (RPM)', 'Only asked for on variable-speed grinders'),
  brew('grinderWeights', 'Beans in / grounds out', 'Grinder retention'),
  brew('waterProfile', 'Water profile'),
  brew('prepTools', 'Prep checklist'),
  brew('problems', 'Problems checklist', 'What went wrong while brewing (Bar setup → Problems)'),
  brew('forWho', 'Who it’s for', 'Brews made for guests (Settings → Guests), so their share isn’t counted as yours'),
  brew('flavors', 'Flavor wheel', 'The coffee’s flavors, picked on a wheel; tasting notes stay'),
  brew('attributes', 'Taste attributes', 'Sweetness, acidity, body, bitterness and clarity, 1 to 5; experiment cups always show them'),
  brew('steepTemp', 'Steep in fridge or room (cold styles)'),
  brew('dilution', 'Dilution served (cold styles, concentrates)'),
  brew('jarWater', 'Water added to the jar (cold brew batches)', 'For a batch diluted as a whole; usually each glass is diluted when served'),
  brew('window', 'Steep or finish time', 'Change the recipe’s for one brew, before it starts. Hidden: the recipe’s is used'),
  brew('firstDrop', 'First drop (espresso)', 'The box in the log; the timer keeps its button, which first-drop steps need'),

  bean('process', 'Process'),
  bean('blendType', 'Type', 'Single origin or blend'),
  bean('origin', 'Growing area and country'),
  bean('region', 'Region'),
  bean('producer', 'Producer'),
  bean('altitude', 'Altitude'),
  bean('varieties', 'Variety', 'Bourbon, SL28, Geisha…'),
  bean('species', 'Species', 'Arabica, robusta…'),
  bean('flavorProfile', 'Flavor profile'),
  bean('decaf', 'Decaf'),
  bean('photos', 'Photos', 'Of the bag or label; the cover shows in the bean list'),
  bean('roastType', 'Roasted for'),
  bean('roastDate', 'Roast date'),
  bean('roastLevel', 'Roast level'),
  bean('weightLoss', 'Roast weight loss'),
  bean('batchNumber', 'Batch no.'),
  bean('price', 'Bag price'),
  bean('container', 'Container'),
  bean('bagWeight', 'Bag weight'),
  bean('purchaseDate', 'Purchase date'),
  bean('greenSupplier', 'Green bean supplier'),
  bean('website', 'Website'),
  bean('resting', 'Resting', 'Aging before it’s ready to brew; Beans → Resting, with a reminder when it’s time'),
  bean('rating', 'Rating'),
  bean('review', 'Review'),
  bean('notes', 'Notes'),

  recipe('style', 'Style'),
  recipe('parent', 'Variant of', 'The recipe this one is a variation of; the list shows variants under it'),
  recipe('ice', 'Flash chilled and its ice', 'The checkbox, and the ice in the server the hot water is brewed onto; the ratio counts it'),
  recipe('expectedYield', 'Expected yield (filter)'),
  recipe('temp', 'Water temperature'),
  recipe('prepTools', 'Default prep', 'Prep ticked when the recipe is brewed'),
  recipe('steepWindow', 'Steep time (cold brew, Kyoto drip)', 'In hours; sets when the ready reminder comes'),
  recipe('steepTemp', 'Steep in fridge or room (cold brew, Kyoto drip)'),
  recipe('dilution', 'Serving dilution (cold styles, concentrates)', 'A concentrate is any filter recipe served diluted, e.g. poured over ice'),
  recipe('finishWindow', 'Target finish / shot time'),
  recipe('firstDropWindow', 'First drop window (espresso)'),
  recipe('finishOffset', 'Finish offset', 'Seconds taken off (negative: added to) the time at Finish & Save; blank uses the brewer’s'),
  recipe('startTrigger', 'Start trigger (filter)', 'With a Bluetooth scale, whether a pour or lifting the brewer starts the clock; the default uses the brewer’s'),
  recipe('defaultGrinder', 'Default grinder'),
  recipe('defaultVessel', 'Default vessel', 'What a new brew of it is weighed in, over the brewer’s'),
  recipe('grindSettings', 'Grind starting points'),
  recipe('flowUnit', 'Flow unit (espresso)'),
  recipe('stepTimeScaling', 'Step times that scale with the batch (filter)', 'The steps you pick take longer for a bigger batch, less for a smaller one'),
  recipe('stepTemp', 'Step temperatures', 'The water’s temp as each step pours it'),
  recipe('stepKettleSet', 'Set kettle to (filter steps)', 'What to set the kettle to at a step’s start, apart from the pour temp, since a kettle takes a while to change'),
  recipe('pourStyle', 'Pour style and rate (bloom and pour steps)', 'Center, spiral, pulse, laminar or high flow, and the g/s'),
  recipe('stepNotes', 'Step notes before and after', 'What to do before and after a step, e.g. open the switch, then close it'),
  recipe('stepRecords', 'Weights recorded in prep steps', 'Beans in or Grounds out, weighed on the timer page before Start'),
  recipe('stepTempsFollowBrew', 'Step temps that follow the brew’s water temp', 'Changing the water temp on the brew page moves the step temps by the same degrees'),

  // Home roasting's green stock (docs/api/green-coffees.md §4e).
  green('process', 'Process'),
  green('origin', 'Growing area and country'),
  green('region', 'Region'),
  green('producer', 'Producer'),
  green('altitude', 'Altitude'),
  green('varieties', 'Variety'),
  green('species', 'Species'),
  green('supplier', 'Supplier'),
  green('lot', 'Lot'),
  green('price', 'Price'),
  green('lowStock', 'Low stock at', 'Below it, the coffee shows as low'),
  green('purchaseDate', 'Purchase date'),
  green('receivedDate', 'Received date'),
  green('notes', 'Notes'),

  // Home roasting's roast log (docs/api/roasts.md §4f).
  roast('machine', 'Roaster'),
  roast('batchNumber', 'Batch no.', 'Left blank, the next batch of the green coffee'),
  roast('roastType', 'Roasted for', 'Filter, espresso or omni; sets the rest days'),
  roast('roastLevel', 'Roast level'),
  roast('temps', 'Charge and drop temperatures'),
  roast('times', 'First crack and total time', 'And the development time worked out from them'),
  roast('restDays', 'Rest days and Add as active (new roasts)', 'Hidden: its bean rests the workspace’s default for the roast type'),
  roast('notes', 'Notes'),
] as const satisfies readonly FieldInfo[];

export type FieldKey = (typeof FIELDS)[number]['key'];

export const FIELD_FORMS: Record<FieldForm, string> = { brew: 'Brews', bean: 'Beans', recipe: 'Recipes', green: 'Green coffees (home roasting)', roast: 'Roasts (home roasting)' };

export function fieldsFor(form: FieldForm): FieldInfo[] {
  return FIELDS.filter((f) => f.form === form);
}

// Whether a form value counts as recorded: a hidden field that has one when
// the form opens stays shown, so nothing recorded is invisible while editing.
export function hasValue(value: unknown): boolean {
  if (value === null || value === undefined || value === false) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

// Shown unless hidden; a hidden one is shown when it was revealed (had a value).
export function isShown(key: FieldKey, hidden: ReadonlySet<string>, revealed: ReadonlySet<string>): boolean {
  return !hidden.has(key) || revealed.has(key);
}
