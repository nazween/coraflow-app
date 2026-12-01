/**
 * X-APP-10, acceptance 5: every registered module resolves a brand accent, and its icon agrees with it. A module added later
 * without an entry in src/ui/signature/accents.ts fails here, so no app is left in the grey.
 */
import { getInstalledManifests } from '@/lib/modules/installed';
import { isIconName } from '@/ui/Icon';
import { ACCENT_MEMBERS, accentForIcon, accentForModule, resolveAccent } from '@/ui/signature/accents';
import { ACCENT_NAMES } from '@/ui/theme/color';

const manifests = getInstalledManifests();
const rows = manifests.map((manifest) => [manifest.id, manifest] as const);

describe('the installed modules', () => {
  it('are many (a sanity check that the list is not empty)', () => {
    expect(manifests.length).toBeGreaterThanOrEqual(30);
  });

  it.each(rows)('%s resolves its own accent, not a fallback', (id, manifest) => {
    const accent = accentForModule(id);
    expect([id, accent !== undefined && ACCENT_NAMES.includes(accent)]).toEqual([id, true]);
    expect(resolveAccent({ module: id, icon: manifest.icon, group: manifest.group })).toBe(accent);
  });

  it.each(rows)('%s has an icon that leads to the same accent', (id, manifest) => {
    expect(isIconName(manifest.icon)).toBe(true);
    // The same icon is on the app's Home quick action, which only knows the icon.
    expect([id, manifest.icon, accentForIcon(manifest.icon)]).toEqual([id, manifest.icon, accentForModule(id)]);
  });

  it('are the only modules the accent lists name (no entry outlives its module)', () => {
    const installed = new Set(manifests.map((manifest) => manifest.id));
    for (const name of ACCENT_NAMES) for (const id of ACCENT_MEMBERS[name].modules) expect([id, installed.has(id)]).toEqual([id, true]);
  });

  it('wear every hue: each of the six is worn by at least one installed app', () => {
    const used = new Set(manifests.map((manifest) => accentForModule(manifest.id)));
    for (const name of ACCENT_NAMES) expect([name, used.has(name)]).toEqual([name, true]);
  });
});
