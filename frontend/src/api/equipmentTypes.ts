import type { Dial } from '../lib/grindDial';
import type { MethodKind, RecipeStyle } from './types';

// docs/api/grinders.md §3b: details are optional (null when unknown).
export type GrinderAdjustment = 'stepped' | 'stepless';
export type BurrType = 'conical' | 'flat';
export type GrinderPower = 'manual' | 'electric';
export type OffsetMode = 'learned' | 'typed' | 'off';
// On a dial with turns (dialStyle), every setting is total clicks from zero.
export interface GrinderDetails extends Dial {
  notes: string | null;
  adjustment: GrinderAdjustment | null;
  settingMin: number | null; // dial range: both or neither
  settingMax: number | null;
  stepSize: number | null;
  usualAdjustment: number | null; // how far it's usually moved when dialing in (dial units)
  burrType: BurrType | null;
  burrSizeMm: number | null;
  power: GrinderPower | null;
  variableSpeed: boolean; // brews record grindRpm
  rpmMin: number | null; // speed range: both or neither, only when variableSpeed
  rpmMax: number | null;
  // Starting points (§3b "Starting points"): pre-fill a recipe's grind. A
  // style's row beats its method's, which beats startingSetting.
  startingSetting: number | null;
  startingPoints: GrinderStartingPoint[] | null;
  typicalSettings: GrinderTypicalSetting[] | null; // §3b "Typical settings"
  offsetMode: OffsetMode; // how far this grinder is from them, §3b "Calibration offset"
  offsetValue: number | null; // only when typed; positive = coarser
  unavailableMethods: MethodKind[] | null; // hidden from these methods' pickers
}
// style null = every style of the method; never 'other'.
export interface GrinderStartingPoint {
  method: MethodKind;
  style: RecipeStyle | null;
  setting: number;
}
// The grinder model's usual range for a method or style (null = the method),
// from < to. url: the page it came from, null when typed by hand.
export interface GrinderTypicalSetting {
  method: MethodKind;
  style: RecipeStyle | null;
  from: number;
  to: number;
  url: string | null;
}
export interface Grinder extends GrinderDetails {
  id: string;
  name: string;
  archivedAt: string | null; // set = archived (hidden from pickers, kept in history)
  createdAt: string; // date added (ISO)
}
// The grinder of something with a grind setting, and the dial that writes it.
export type GrinderRef = Pick<Grinder, 'id' | 'name'> & Dial;
// A recipe's starting point on one grinder (docs/api/recipes.md §5).
export interface RecipeGrindSetting extends Dial {
  grinderId: string;
  grinderName: string;
  setting: number; // approximate
}

// docs/api/roasting-machines.md §3f: what a home roaster roasts on.
export interface RoastingMachine {
  id: string;
  name: string;
  notes: string | null;
  capacityGrams: number | null; // the largest batch of green coffee
  archivedAt: string | null; // set = archived (hidden from pickers, kept in history)
  createdAt: string;
}
export type RoastingMachineInput = Pick<RoastingMachine, 'name' | 'notes' | 'capacityGrams'>;

// docs/api/vessels.md §3g: a carafe, mug or cup a yield is weighed in.
export interface Vessel {
  id: string;
  name: string;
  weightGrams: number;
  archivedAt: string | null; // set = archived (hidden from pickers, kept in history)
  createdAt: string;
}
export type VesselInput = Pick<Vessel, 'name' | 'weightGrams'>;
