/**
 * D-APP-50, acceptance 3 (LauncherByRoleTest): the launcher (the Apps tab) per role, with the Me fixtures and the capability sets
 * the server grants for this wave. An Employee sees only National League from this wave; a HOD adds Employees; the HR HOD adds
 * Careers and Surveys; an Admin adds Settings, Guest ID and Guest ID devices.
 *
 * The fixtures' own capability lists are samples (every role holds `settings.menu` in them), so each test person is the fixture
 * with the eleven modules' keys replaced by what the server's capability classes grant (see `waveDCaps` in kit.ts).
 */
import { configure, fireEvent, screen, within } from '@testing-library/react-native';

import { AppsScreen } from '@/features/shell/AppsScreen';
import { createRegistry } from '@/lib/modules';
import { createFakeServer, renderWithApp, ROLE_NAMES, type RoleName } from '@/testing';

import { TILE_IDS, WAVE_D_IDS, WAVE_D_MANIFESTS, waveDCapList, waveDMe, type CapOptions } from './kit';

configure({ asyncUtilTimeout: 8000 });

const registry = createRegistry(WAVE_D_MANIFESTS, { strict: true });

type Group = 'everyday' | 'people' | 'admin';

/** The Wave D tiles each fixture person sees, by launcher group, in launcher order. */
const EXPECTED: Record<RoleName, Record<Group, string[]>> = {
  employee: { everyday: ['league'], people: [], admin: [] },
  security: { everyday: ['league'], people: [], admin: [] },
  hod: { everyday: ['league'], people: ['employee'], admin: [] },
  hrHod: { everyday: ['league'], people: ['employee', 'career', 'survey'], admin: [] },
  admin: { everyday: ['league'], people: ['employee', 'career', 'survey'], admin: ['guest_id', 'guest_id_devices', 'settings'] },
  // The shared sysadmin account has role Admin: the same tiles. What it adds (sign-in methods, a custom password) has no tile.
  sysadmin: { everyday: ['league'], people: ['employee', 'career', 'survey'], admin: ['guest_id', 'guest_id_devices', 'settings'] },
};

const flat = (groups: Record<Group, string[]>) => [...groups.everyday, ...groups.people, ...groups.admin];

function visibleByGroup(role: RoleName, options: CapOptions = {}): Record<string, string[]> {
  const entries = registry.visibleGroups(waveDCapList(role, options));
  return Object.fromEntries(entries.map((entry) => [entry.group, entry.modules.map((manifest) => manifest.id)]));
}

describe('registry.visibleGroups with the capability sets of the plan', () => {
  it.each(ROLE_NAMES.map((role) => [role] as const))('%s: the visible Wave D tiles and their groups', (role) => {
    const byGroup = visibleByGroup(role);
    const wanted = EXPECTED[role];
    expect({ everyday: byGroup.everyday ?? [], people: byGroup.people ?? [], admin: byGroup.admin ?? [] }).toEqual(wanted);
    // This wave has nothing in the Operations group.
    expect(byGroup.operations).toBeUndefined();
  });

  it('builds up as the plan says: an Employee has only National League, a HOD adds Employees, the HR HOD adds Careers and Surveys, an Admin adds Settings, Guest ID and Guest ID devices', () => {
    const ids = (role: RoleName) => registry.visibleModules(waveDCapList(role)).map((manifest) => manifest.id);
    const employee = ids('employee');
    const hod = ids('hod');
    const hrHod = ids('hrHod');
    const admin = ids('admin');

    expect(employee).toEqual(['league']);
    expect(hod.filter((id) => !employee.includes(id))).toEqual(['employee']);
    expect(hrHod.filter((id) => !hod.includes(id)).sort()).toEqual(['career', 'survey']);
    expect(admin.filter((id) => !hrHod.includes(id)).sort()).toEqual(['guest_id', 'guest_id_devices', 'settings']);
    // Each step keeps everything the step before it had.
    for (const [smaller, larger] of [[employee, hod], [hod, hrHod], [hrHod, admin]] as const) {
      for (const id of smaller) expect(larger).toContain(id);
    }
  });

  it('shows the shared Security account National League only', () => {
    expect(registry.visibleModules(waveDCapList('security')).map((manifest) => manifest.id)).toEqual(['league']);
  });

  it('draws no tile for the four modules that are reached from inside others, whoever the person is', () => {
    for (const role of ROLE_NAMES) {
      const shown = registry.visibleModules(waveDCapList(role, { leagueEditor: true, guestIdAccess: true, surveyManagement: true })).map((manifest) => manifest.id);
      for (const id of ['department', 'feed_settings', 'signin_admin', 'activity_log']) expect(shown).not.toContain(id);
    }
  });

  it('follows the flags the server reads: the survey flag gives a HOD Surveys, the Guest ID flag gives a HOD Guest ID but not Guest ID devices', () => {
    const hod = registry.visibleModules(waveDCapList('hod', { surveyManagement: true, guestIdAccess: true })).map((manifest) => manifest.id);
    expect(hod).toEqual(['league', 'employee', 'survey', 'guest_id']);
    expect(hod).not.toContain('guest_id_devices');
    expect(hod).not.toContain('career');
  });

  it('keeps Surveys from an Admin without the survey flag, as the server does (only the flag, the sysadmin account and the HR head manage surveys)', () => {
    const admin = registry.visibleModules(waveDCapList('admin', { surveyManagement: false })).map((manifest) => manifest.id);
    expect(admin).not.toContain('survey');
    expect(admin).toContain('career');
  });

  it('hides a tile whose mobile-menu switch is off, though the person may still open the module by route', () => {
    for (const id of TILE_IDS) {
      const caps = waveDCapList('admin').filter((key) => key !== `${id}.menu`);
      expect(registry.visibleModules(caps).map((manifest) => manifest.id)).not.toContain(id);
      expect(caps).toContain(`${id}.access`);
    }
  });

  it('keeps the rest of each fixture list: only the keys of the eleven modules are replaced', () => {
    for (const role of ROLE_NAMES) {
      const list = waveDCapList(role);
      expect(list).toContain('me.access');
      expect(list).toContain('feed.access');
    }
  });
});

describe('the Apps tab, drawn for each person', () => {
  const tileIds = (root: ReturnType<typeof within>) => root.queryAllByTestId(/^app-[a-z_]+$/).map((node) => String(node.props.testID).replace(/^app-/, ''));

  async function openApps(role: RoleName) {
    return renderWithApp(<AppsScreen registry={registry} />, {
      server: createFakeServer(),
      session: waveDMe(role),
      manifests: WAVE_D_MANIFESTS,
    });
  }

  it.each((['employee', 'hod', 'hrHod', 'admin'] as RoleName[]).map((role) => [role] as const))(
    '%s: the tiles under each group, in launcher order, each a labelled button, and no other Wave D tile',
    async (role) => {
      await openApps(role);
      const wanted = EXPECTED[role];

      const everyday = within(await screen.findByTestId('apps-group-everyday'));
      expect(tileIds(everyday)).toEqual(wanted.everyday);
      expect(screen.queryByTestId('apps-group-operations')).toBeNull();
      if (wanted.people.length > 0) expect(tileIds(within(screen.getByTestId('apps-group-people')))).toEqual(wanted.people);
      else expect(screen.queryByTestId('apps-group-people')).toBeNull();
      if (wanted.admin.length > 0) expect(tileIds(within(screen.getByTestId('apps-group-admin')))).toEqual(wanted.admin);
      else expect(screen.queryByTestId('apps-group-admin')).toBeNull();

      const titles = Object.fromEntries(WAVE_D_MANIFESTS.map((manifest) => [manifest.id, manifest.title]));
      for (const id of flat(wanted)) expect(screen.getByTestId(`app-${id}`).props.accessibilityLabel).toBe(titles[id]);
      for (const id of WAVE_D_IDS.filter((other) => !flat(wanted).includes(other))) expect(screen.queryByTestId(`app-${id}`)).toBeNull();
    },
  );

  it('opens the module when its tile is pressed, at the entry route of the manifest', async () => {
    const app = await openApps('admin');
    await fireEvent.press(await screen.findByTestId('app-settings'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/settings');
    await fireEvent.press(screen.getByTestId('app-guest_id_devices'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/guest_id_devices');
  });

  it('finds a tile by what a person types: "football" finds National League for an Employee, "staff" finds Employees for a HOD', async () => {
    await openApps('hod');
    await screen.findByTestId('app-employee');
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'staff');
    expect(await screen.findByTestId('app-employee')).toBeTruthy();
    expect(screen.queryByTestId('app-league')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'football');
    expect(await screen.findByTestId('app-league')).toBeTruthy();
    expect(screen.queryByTestId('app-employee')).toBeNull();
  });
});
