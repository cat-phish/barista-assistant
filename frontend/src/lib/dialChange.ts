// Saving a new dial for a grinder with saved settings (docs/api/grinders.md
// §3b, "Changing the dial"): what the form sends, and the dialog's lines.
import type { DialPreview, UnreadableSetting } from '../api/grinders';
import type { Grinder, GrinderDetails, MethodKind, RecipeStyle } from '../api/types';
import { type GrinderForm, type GrinderFormErrors, grinderForm, parseGrinderForm } from './equipment';
import { formatAdded } from './format';
import { startPointLabel } from './grinderStart';

export interface ParsedGrinder {
  errors: GrinderFormErrors;
  values: (Partial<GrinderDetails> & { name: string }) | null;
  askUsual: boolean; // the dialog asks for the usual adjustment in clicks (GRIND-DIAL-25)
}
const MIXED = "Write all of these the new dial's way, or save the new dial first";

// The form when its dial gives the saved settings another meaning. The range
// and starting points nobody changed are still written the old dial's way:
// they're not checked or sent, and the server converts them. A changed one is
// sent as the new dial reads it, so it can't be mixed with old ones.
export function parseDialChange(form: GrinderForm, saved: Grinder): ParsedGrinder {
  const was = grinderForm(saved);
  const same = (key: 'settingMin' | 'settingMax' | 'startingSetting' | 'usualAdjustment') => form[key] === was[key];
  const oldRow = (row: GrinderForm['startRows'][number]) => was.startRows.some((r) => r.target === row.target && r.setting === row.setting);
  const keptRange = same('settingMin') && same('settingMax');
  const keptRows = form.startRows.length === was.startRows.length && form.startRows.every(oldRow);
  const askUsual = saved.dialStyle === 'plain' && form.dialStyle !== 'plain' && saved.usualAdjustment !== null && same('usualAdjustment');

  const { errors, values } = parseGrinderForm({
    ...form,
    ...(keptRange ? { settingMin: '', settingMax: '' } : {}),
    ...(same('startingSetting') ? { startingSetting: '' } : {}),
    ...(keptRows ? { startRows: [] } : {}),
    ...(askUsual ? { usualAdjustment: '' } : {}),
  });
  if (!keptRange && form.settingMin.trim() && form.settingMax.trim() && (same('settingMin') || same('settingMax'))) errors.range = MIXED;
  if (!keptRows) {
    form.startRows.forEach((row, i) => {
      if (oldRow(row)) errors.startRows = { ...errors.startRows, [i]: MIXED };
    });
  }
  if (!values || Object.keys(errors).length) return { errors, values: null, askUsual };
  const sent: ParsedGrinder['values'] = { ...values };
  if (keptRange) {
    delete sent.settingMin;
    delete sent.settingMax;
  }
  if (same('startingSetting')) delete sent.startingSetting;
  if (keptRows) delete sent.startingPoints;
  return { errors, values: sent, askUsual };
}

// "12 brews, 2 recipes, 1 starting point"
export function coveredText({ brews, recipes, startingPoints, experiments }: DialPreview['counts']): string {
  const parts = Object.entries({ brew: brews, recipe: recipes, 'starting point': startingPoints, experiment: experiments });
  return parts.flatMap(([unit, n]) => (n > 0 ? [`${n} ${unit}${n === 1 ? '' : 's'}`] : [])).join(', ') || 'its setting range';
}

// Where a setting that can't be read is: "Brew of Onyx Guji, Oct 12".
export function unreadableLabel(u: UnreadableSetting): string {
  if (u.kind === 'brew') return `Brew of ${u.name}${u.timestamp ? `, ${formatAdded(u.timestamp)}` : ''}`;
  if (u.kind === 'recipe') return `Recipe ${u.name}`;
  if (u.kind === 'experiment') return `Experiment ${u.name}`;
  if (u.kind === 'settingMin') return 'Setting range, from';
  if (u.kind === 'settingMax') return 'Setting range, to';
  if (u.kind === 'startingSetting' || !u.name) return 'Starting point';
  const [method, style] = u.name.split(' ') as [MethodKind, RecipeStyle | undefined];
  return `Starting point for ${startPointLabel({ method, style: style ?? null, setting: u.setting })}`;
}
