import { describe, expect, it } from 'vitest';
import { isBarSetupPath } from '../lib/mode';
import { router, shouldRememberRoute } from './index';

describe('router /setup namespace', () => {
  it('has no duplicate top-level route paths and resolves /setup to the wizard', () => {
    const paths = router.options.routes.map((r) => r.path);
    const duplicates = paths.filter((p, i) => paths.indexOf(p) !== i);
    expect(duplicates).toEqual([]);
    expect(router.resolve('/setup').name).toBe('setup');
    expect(router.resolve('/setup/brewers').name).toBe('brewers');
  });

  it('does not highlight Bar setup or remember /setup as the last Brew page', () => {
    expect(isBarSetupPath('/setup')).toBe(false);
    expect(isBarSetupPath('/setup/brewers')).toBe(true);
    expect(isBarSetupPath('/setup/grinders')).toBe(true);
    expect(shouldRememberRoute(router.resolve('/setup'))).toBe(false);
    expect(shouldRememberRoute(router.resolve('/setup/brewers'))).toBe(true);
    expect(shouldRememberRoute(router.resolve('/brew'))).toBe(true);
    expect(shouldRememberRoute(router.resolve('/settings/account'))).toBe(false);
  });
});
