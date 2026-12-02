import { describe, expect, it } from 'vitest';
import { firstActiveVessel, parseVesselForm, vesselChoices, vesselForm } from './vessels';

describe('parseVesselForm', () => {
  it('needs a name and a weight', () => {
    expect(parseVesselForm(vesselForm())).toMatchObject({ values: null, errors: { name: 'Required' } });
    expect(parseVesselForm(vesselForm()).errors.weight).toBeTruthy();
  });
  it('takes a comma, and trims the name', () => {
    expect(parseVesselForm({ name: ' Carafe ', weight: '312,5' }).values).toEqual({ name: 'Carafe', weightGrams: 312.5 });
  });
  it('refuses a weight of 0 or too many decimals', () => {
    expect(parseVesselForm({ name: 'Cup', weight: '0' }).values).toBeNull();
    expect(parseVesselForm({ name: 'Cup', weight: '1.234' }).values).toBeNull();
  });
});

describe('firstActiveVessel', () => {
  const v = (id: string, archivedAt: string | null = null) => ({ id, name: id, weightGrams: 300, archivedAt, createdAt: '' });
  const vessels = [v('carafe'), v('mug'), v('old', '2026-01-01')];
  it('takes the first active one in order, skipping archived and unknown ids', () => {
    expect(firstActiveVessel(vessels, ['mug', 'carafe'])?.id).toBe('mug');
    expect(firstActiveVessel(vessels, [null, 'old', 'carafe'])?.id).toBe('carafe');
    expect(firstActiveVessel(vessels, [undefined, 'direct'])).toBeNull();
  });
});

describe('vesselChoices', () => {
  it('keeps an archived one only while chosen', () => {
    const vessels = [{ id: 'a', name: 'A', weightGrams: 1, archivedAt: null, createdAt: '' }, { id: 'b', name: 'B', weightGrams: 1, archivedAt: 'x', createdAt: '' }];
    expect(vesselChoices(vessels, '').map((x) => x.id)).toEqual(['a']);
    expect(vesselChoices(vessels, 'b').map((x) => x.id)).toEqual(['a', 'b']);
  });
});
