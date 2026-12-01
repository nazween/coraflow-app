/**
 * B-APP-30, acceptance 2: the launcher (the Apps tab) per role, with the capability sets of wave-B.md section 3. The visible Wave B
 * tiles and their groups match the plan; an Employee without flags sees no gate pass and no buggy tile.
 */
import { configure, fireEvent, screen, within } from '@testing-library/react-native';

import { createRegistry, type ModuleManifest } from '@/lib/modules';
import { AppsScreen } from '@/features/shell/AppsScreen';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { renderWithApp } from '@/testing';

import { createWaveBServer, personaMe, waveBCaps, type Persona } from './fakeWaveB';
import { WAVE_B_IDS } from './kit';

configure({ asyncUtilTimeout: 8000 });

const MANIFESTS: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const registry = createRegistry(MANIFESTS, { strict: true });

/** The tiles in launcher order for each person: wave-B.md section 3 (capabilities) and the manifests' group and order. */
const EVERYDAY_FOR_ALL = ['exit_pass', 'trip', 'event', 'activity', 'calendar'];
const EXPECTED: Record<Persona, { everyday: string[]; operations: string[] }> = {
  // Admin* has every module (gate pass: the `gatepass_approval` flag or role Admin; buggy: Admin*).
  admin: { everyday: ['exit_pass', 'gate_pass', 'buggy', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
  // The shared sysadmin account is role Admin.
  sysadmin: { everyday: ['exit_pass', 'gate_pass', 'buggy', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
  // An HOD, with or without the HR department, has neither the gate pass (no flag, no approver ID) nor buggy.
  hod: { everyday: EVERYDAY_FOR_ALL, operations: ['task'] },
  hrHod: { everyday: EVERYDAY_FOR_ALL, operations: ['task'] },
  // An Employee without flags: no gate pass, no buggy.
  employee: { everyday: EVERYDAY_FOR_ALL, operations: ['task'] },
  // The shared security account: the gate pass (role Security), no buggy.
  security: { everyday: ['exit_pass', 'gate_pass', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
  // A purchasing approver: the gate pass by approver ID.
  purchasing: { everyday: ['exit_pass', 'gate_pass', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
  hrApprover: { everyday: ['exit_pass', 'gate_pass', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
  // A person of the Gardening and Maintenance department: buggy (the quick-action rule).
  maintenance: { everyday: ['exit_pass', 'buggy', 'trip', 'event', 'activity', 'calendar'], operations: ['task'] },
};

const PERSONAS = Object.keys(EXPECTED) as Persona[];

describe('registry.visibleGroups with the capability sets of the plan', () => {
  it.each(PERSONAS)('%s: the visible Wave B tiles and their groups', (who) => {
    const groups = registry.visibleGroups(waveBCaps(who));
    const byGroup = Object.fromEntries(groups.map((entry) => [entry.group, entry.modules.map((manifest) => manifest.id)]));
    expect(byGroup.everyday).toEqual(EXPECTED[who].everyday);
    expect(byGroup.operations).toEqual(EXPECTED[who].operations);
    // Wave B has nothing in the People and Admin groups.
    expect(groups.map((entry) => entry.group)).toEqual(['everyday', 'operations']);
    expect(groups.map((entry) => entry.title)).toEqual(['Everyday', 'Operations']);
  });

  it('an Employee without flags sees no gate pass and no buggy tile; the flag alone does not turn on the other', () => {
    // The real state of the portal: buggy.access is everybody's (BuggyCapabilities), only the tile key buggy.menu is withheld.
    expect(waveBCaps('employee')).toContain('buggy.access');
    expect(waveBCaps('employee')).not.toContain('buggy.menu');
    const employee = registry.visibleModules(waveBCaps('employee')).map((manifest) => manifest.id);
    expect(employee).not.toContain('gate_pass');
    expect(employee).not.toContain('buggy');
    // A tile follows `<id>.menu`, nothing else: `gate_pass.access` without `gate_pass.menu` (the mobile_menu switch off) shows no tile.
    const switchedOff = waveBCaps('purchasing').filter((key) => key !== 'gate_pass.menu');
    expect(registry.visibleModules(switchedOff).map((manifest) => manifest.id)).not.toContain('gate_pass');
  });

  it('every one of the eight modules is visible to somebody', () => {
    const seen = new Set(PERSONAS.flatMap((who) => registry.visibleModules(waveBCaps(who)).map((manifest) => manifest.id)));
    for (const id of WAVE_B_IDS) expect(seen.has(id)).toBe(true);
  });
});

describe('the Apps tab, drawn for each person', () => {
  async function openApps(who: Persona) {
    const { server } = createWaveBServer();
    return renderWithApp(<AppsScreen registry={registry} />, { server, session: personaMe(who), manifests: MANIFESTS });
  }

  const tileIds = (root: ReturnType<typeof within>) => root.queryAllByTestId(/^app-[a-z_]+$/).map((node) => String(node.props.testID).replace(/^app-/, ''));

  it.each(PERSONAS)('%s: tiles under Everyday and Operations, in launcher order, each a labelled button', async (who) => {
    await openApps(who);
    const everyday = within(await screen.findByTestId('apps-group-everyday'));
    expect(tileIds(everyday)).toEqual(EXPECTED[who].everyday);
    expect(tileIds(within(screen.getByTestId('apps-group-operations')))).toEqual(EXPECTED[who].operations);
    expect(screen.queryByTestId('apps-group-people')).toBeNull();
    expect(screen.queryByTestId('apps-group-admin')).toBeNull();

    const titles = Object.fromEntries(MANIFESTS.map((manifest) => [manifest.id, manifest.title]));
    for (const id of [...EXPECTED[who].everyday, ...EXPECTED[who].operations]) {
      expect(screen.getByTestId(`app-${id}`).props.accessibilityLabel).toBe(titles[id]);
    }
    // Not drawn: every Wave B tile the plan keeps from this person.
    for (const id of WAVE_B_IDS.filter((other) => ![...EXPECTED[who].everyday, ...EXPECTED[who].operations].includes(other))) {
      expect(screen.queryByTestId(`app-${id}`)).toBeNull();
    }
  });

  it('a tile opens the module entry (the gate pass tile of the shared security account)', async () => {
    const app = await openApps('security');
    await fireEvent.press(await screen.findByTestId('app-gate_pass'));
    expect(app.router?.push).toHaveBeenCalledWith('/m/gate_pass');
  });

  it('Search finds a Wave B tile by its keywords, and says nothing is found for a tile the person does not have', async () => {
    await openApps('employee');
    await fireEvent.changeText(await screen.findByTestId('apps-search'), 'leave');
    expect(screen.getByTestId('app-exit_pass')).toBeTruthy();
    expect(screen.queryByTestId('app-trip')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('apps-search'), 'jetty');
    // "jetty" is a keyword of the gate pass, which an Employee does not have.
    expect(screen.queryByTestId('app-gate_pass')).toBeNull();
    expect(screen.getByTestId('apps-empty')).toBeTruthy();
  });
});
