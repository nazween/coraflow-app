/**
 * B-APP-30, acceptance 4: the Inbox sections of Wave B, inside Wave A's host (`InboxScreen`, task A-APP-30).
 *
 * With `{counts: {"exit_pass.pending": 3, "gate_pass.pending": 1, "task.open": 2, "buggy.pending": 1}, badge: 7, rows: []}` from the
 * fake `GET /inbox/counts`: an HR HOD sees Exit passes (3) and Tasks (2); a purchasing approver also sees Gate passes (1); a
 * maintenance manager Buggy requests (1); an Employee only Tasks. Each section appears once under the host's title and count, and
 * its component draws no second title or count.
 */
import { configure, screen, waitFor, within } from '@testing-library/react-native';

import { createRegistry, type InboxCounts, type ModuleManifest } from '@/lib/modules';
import activity from '@/modules/activity/module';
import buggy from '@/modules/buggy/module';
import calendar from '@/modules/calendar/module';
import event from '@/modules/event/module';
import exitPass from '@/modules/exit_pass/module';
import gatePass from '@/modules/gate_pass/module';
import notification from '@/modules/notification/module';
import { InboxScreen } from '@/modules/notification/screens/InboxScreen';
import task from '@/modules/task/module';
import trip from '@/modules/trip/module';
import { page, renderWithApp } from '@/testing';
import { ThemeProvider } from '@/ui';

import { PEOPLE, SEED, createWaveBServer, makePass, makeTask, personaMe, waveBCaps, type Persona } from './fakeWaveB';

configure({ asyncUtilTimeout: 8000 });

const WAVE_B: ModuleManifest[] = [exitPass, gatePass, trip, event, activity, task, buggy, calendar];
const MANIFESTS: ModuleManifest[] = [...WAVE_B, { ...notification, persist: false }];

/** What the fake GET /inbox/counts answers in this file (the numbers of the acceptance item). */
const COUNTS: InboxCounts = {
  counts: { 'exit_pass.pending': 3, 'gate_pass.pending': 1, 'task.open': 2, 'buggy.pending': 1 },
  badge: 7,
  rows: [],
};

/** Title and count of each Wave B section the person must see, in registry order. */
const SECTIONS: Record<Persona, { module: string; title: string; count: number }[]> = {
  hrHod: [
    { module: 'exit_pass', title: 'Exit passes', count: 3 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  hrApprover: [
    { module: 'exit_pass', title: 'Exit passes', count: 3 },
    { module: 'gate_pass', title: 'Gate passes', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  purchasing: [
    { module: 'gate_pass', title: 'Gate passes', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  maintenance: [
    { module: 'buggy', title: 'Buggy requests', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  employee: [{ module: 'task', title: 'Tasks', count: 2 }],
  // The rest of the fixture people, for completeness: what the plan's capability sets give them.
  hod: [
    { module: 'exit_pass', title: 'Exit passes', count: 3 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  admin: [
    { module: 'exit_pass', title: 'Exit passes', count: 3 },
    { module: 'buggy', title: 'Buggy requests', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  sysadmin: [
    { module: 'exit_pass', title: 'Exit passes', count: 3 },
    { module: 'buggy', title: 'Buggy requests', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
  security: [
    { module: 'gate_pass', title: 'Gate passes', count: 1 },
    { module: 'task', title: 'Tasks', count: 2 },
  ],
};

describe('registry.inboxSections for the persons of the plan', () => {
  const registry = createRegistry(MANIFESTS, { strict: true });

  it.each(Object.keys(SECTIONS) as Persona[])('%s: the sections and their counts', (who) => {
    const sections = registry
      .inboxSections(waveBCaps(who))
      .filter((section) => WAVE_B.some((manifest) => manifest.id === section.module))
      .map((section) => ({ module: section.module as string, title: section.title, count: section.count(COUNTS) }));
    expect(sections).toEqual(SECTIONS[who]);
  });

  it('an HR HOD shows Exit passes (3) and Tasks (2) only; the purchasing approver also Gate passes (1); a maintenance manager Buggy requests (1); an Employee only Tasks', () => {
    const titles = (who: Persona) => registry.inboxSections(waveBCaps(who)).filter((section) => section.module !== 'notification').map((section) => `${section.title} (${section.count(COUNTS)})`);
    expect(titles('hrHod')).toEqual(['Exit passes (3)', 'Tasks (2)']);
    expect(titles('hrApprover')).toEqual(['Exit passes (3)', 'Gate passes (1)', 'Tasks (2)']);
    expect(titles('maintenance')).toEqual(['Buggy requests (1)', 'Tasks (2)']);
    expect(titles('employee')).toEqual(['Tasks (2)']);
  });

  it('a section whose key is missing from the answer counts 0, not NaN', () => {
    const sections = registry.inboxSections(waveBCaps('admin'));
    for (const section of sections) expect(section.count({ counts: {}, badge: 0, rows: [] })).toBe(0);
  });
});

describe('the sections inside the Inbox screen of Wave A', () => {
  async function openInbox(who: Persona, prepare?: (wave: ReturnType<typeof createWaveBServer>['wave']) => void) {
    const { server, wave } = createWaveBServer();
    wave.inbox.counts = COUNTS.counts;
    wave.inbox.badge = COUNTS.badge;
    // The Notifications section of the host: no notifications.
    server.get('/notifications', page([]));
    prepare?.(wave);
    const app = await renderWithApp(
      <ThemeProvider reduceMotion>
        <InboxScreen />
      </ThemeProvider>,
      { server, session: personaMe(who), manifests: MANIFESTS },
    );
    return { app, server, wave };
  }

  it.each(['hrHod', 'hrApprover', 'purchasing', 'maintenance', 'employee'] as Persona[])(
    '%s: each Wave B section appears once, under the host title and count, and draws no second title or count',
    async (who) => {
      await openInbox(who);
      const expected = SECTIONS[who];
      await waitFor(() => expect(screen.getAllByTestId(/^inbox-section-/).length).toBe(expected.length + 1));

      // Registry order, the Notifications section last.
      const ids = screen.getAllByTestId(/^inbox-section-/).map((node) => String(node.props.testID).replace('inbox-section-', ''));
      expect(ids).toEqual([...expected.map((section) => section.module), 'notification']);

      for (const section of expected) {
        const root = within(screen.getByTestId(`inbox-section-${section.module}`));
        // One header, the host's: the title of the manifest. The component draws no header of its own.
        const headers = root.getAllByRole('header');
        expect(headers).toHaveLength(1);
        expect(headers[0].props.children).toBe(section.title);
        expect(root.getAllByText(section.title)).toHaveLength(1);
        // One count, the host's, from the key in InboxCounts.
        expect(root.getAllByText(String(section.count))).toHaveLength(1);
      }
      // A section the person does not have is not drawn, and not a single title appears twice on the screen.
      for (const manifest of WAVE_B) {
        if (!expected.some((section) => section.module === manifest.id)) expect(screen.queryByTestId(`inbox-section-${manifest.id}`)).toBeNull();
      }
      for (const section of expected) expect(screen.getAllByText(section.title)).toHaveLength(1);
    },
  );

  it('each section reads its own rows: the first three, and See all', async () => {
    await openInbox('hrApprover', (wave) => {
      // Five passes wait at the HR step, five gate passes at the purchasing step, five tasks for the person.
      for (let i = 0; i < 4; i += 1) wave.exitPass.passes.push(makePass({ id: 300 + i, stage: 'hr_pending', owner: PEOPLE.colleague1, departure: 4 }));
      for (let i = 0; i < 4; i += 1) wave.tasks.tasks.push(makeTask(400 + i, { title: `Test Extra Task ${i}`, assigned_to: { ...PEOPLE.hrHod, id: 9009, staff_id: 'TEST0009' } }));
    });
    await waitFor(() => expect(screen.getByTestId('exit-pass-inbox')).toBeTruthy());

    const exit = within(screen.getByTestId('inbox-section-exit_pass'));
    expect(exit.getAllByTestId(/^exit-pass-inbox-row-/)).toHaveLength(3);
    expect(exit.getByTestId('exit-pass-inbox-see-all')).toBeTruthy();
    // The count over the rows is the server's number (3), not the number of rows (5 wait in the store).
    expect(exit.getAllByText('3')).toHaveLength(1);

    await waitFor(() => expect(screen.getByTestId('task-inbox')).toBeTruthy());
    expect(within(screen.getByTestId('task-inbox')).getAllByText(/^Test Extra Task/)).toHaveLength(3);
    expect(screen.getByTestId('task-inbox-see-all')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-inbox')).toBeTruthy();
  });

  it('the count over a section follows the answer of /inbox/counts, and a missing key shows no count at all', async () => {
    const { wave } = await openInbox('hrHod', (state) => {
      state.inbox.counts = { 'exit_pass.pending': 0 };
    });
    await screen.findByTestId('inbox-section-exit_pass');
    const root = within(screen.getByTestId('inbox-section-exit_pass'));
    // A count of 0 is not drawn (the host leaves the aside out), and `task.open` is missing: the Tasks section has no count either.
    expect(root.queryByText('0')).toBeNull();
    expect(within(screen.getByTestId('inbox-section-task')).queryByText('0')).toBeNull();
    expect(wave.inbox.counts).toEqual({ 'exit_pass.pending': 0 });
  });

  it('a pass that is in the store but not the person\'s to approve is not listed in the section', async () => {
    await openInbox('hrHod');
    await waitFor(() => expect(screen.getByTestId('exit-pass-inbox')).toBeTruthy());
    // Of the five seeded passes only the one at the HR step (102) waits for the HR HOD.
    expect(screen.getAllByTestId(/^exit-pass-inbox-row-/)).toHaveLength(1);
    expect(screen.getByTestId(`exit-pass-inbox-row-${SEED.pass.waitingHr}`)).toBeTruthy();
  });
});
