/**
 * C-INT-01 acceptance 5. The Wave C routes named by wave-A.md section 2.6 are screens this wave owns, and they open for
 * the role the card is shown to. Each card carries that role's capability set: an employee card the module's access, an
 * admin card also the capability its screen reads. The link gate is checked for every card; for the three admin cards the
 * screen itself is rendered with that set (its own gate opens) and with the set minus the admin capability (it does not).
 * The six notices that change a Home number also invalidate ['home', 'summary'].
 */
import fs from 'node:fs';
import { createElement, type ReactElement } from 'react';
import { configure, screen, waitFor } from '@testing-library/react-native';

import { resolveLink } from '@/lib/links';
import { createCaps, type ModuleManifest } from '@/lib/modules';
import { resetNetMonitor } from '@/lib/net';
import { AuditHomeScreen } from '@/modules/audit/core/AuditHomeScreen';
import { ADMIN_CAP as LEDGER_ADMIN_CAP } from '@/modules/city_ledger/hooks';
import { LedgerScreen } from '@/modules/city_ledger/screens/LedgerScreen';
import { HkEntryScreen } from '@/modules/hk/rooms/HkEntryScreen';
import { createFakeServer, fakeNotice, renderWithApp, type FakeServer, type RoleName } from '@/testing';

import { MANIFESTS, WAVE_A_FILE, linkDeps, registry, routeFileExists } from './kit';

configure({ asyncUtilTimeout: 8000 });
jest.setTimeout(60000);

interface Card {
  id: string;
  module: string;
  route: string;
  role: RoleName;
  /** The capabilities of the role the card is shown to, as far as this card is concerned. */
  caps: string[];
}

/** Section 2.6 rows whose module is Wave C. The employee cards are on everybody's Home; the admin cards on the Admin Home. */
const CARDS: Card[] = [
  { id: 'my_room', module: 'my_room', route: '/m/my_room', role: 'employee', caps: ['my_room.access'] },
  { id: 'service_charge', module: 'service_charge', route: '/m/service_charge', role: 'employee', caps: ['service_charge.access'] },
  { id: 'city_ledger', module: 'city_ledger', route: '/m/city_ledger', role: 'employee', caps: ['city_ledger.access'] },
  { id: 'tripadvisor', module: 'ta_mentions', route: '/m/ta_mentions', role: 'employee', caps: ['ta_mentions.access'] },
  { id: 'reviews', module: 'ta_mentions', route: '/m/ta_mentions', role: 'employee', caps: ['ta_mentions.access'] },
  { id: 'audits', module: 'audit', route: '/m/audit', role: 'admin', caps: ['audit.access', 'audit.menu'] },
  { id: 'housekeeping', module: 'hk', route: '/m/hk', role: 'admin', caps: ['hk.access', 'hk.menu', 'hk.admin'] },
  { id: 'ledger_alerts', module: 'city_ledger', route: '/m/city_ledger/admin', role: 'admin', caps: ['city_ledger.access', LEDGER_ADMIN_CAP] },
];

/**
 * The three admin screens and their own gates. `opened` waits for the sign that the gate let the person in; `closedTestId`
 * is the screen's forbidden state; `gate` is the capability the screen reads, taken out for the closed case.
 */
interface AdminGate {
  card: string;
  gate: string;
  screen: () => ReactElement;
  closedTestId: string;
  opened: (server: FakeServer, replace: jest.SpyInstance | undefined) => void;
}

const ADMIN_GATES: AdminGate[] = [
  {
    card: 'audits',
    gate: 'audit.access',
    screen: () => createElement(AuditHomeScreen, {}),
    closedTestId: 'audit-home-forbidden',
    opened: (server) => expect(server.requests(/\/audit\/read\//).length).toBeGreaterThan(0),
  },
  {
    card: 'housekeeping',
    gate: 'hk.admin',
    screen: () => createElement(HkEntryScreen, {}),
    closedTestId: 'hk-no-access',
    opened: (_server, replace) => expect(replace).toHaveBeenCalledWith('/m/hk/admin'),
  },
  {
    card: 'ledger_alerts',
    gate: LEDGER_ADMIN_CAP,
    screen: () => createElement(LedgerScreen, { adminRoute: true }),
    closedTestId: 'ledger-forbidden',
    opened: (server) => expect(server.requests('GET /admin/city-ledger').length).toBeGreaterThan(0),
  },
];

const HOME_NOTICES: { module: string; entity: string }[] = [
  { module: 'city_ledger', entity: 'ledger' },
  { module: 'service_charge', entity: 'charge' },
  { module: 'ta_mentions', entity: 'batch' },
  { module: 'my_room', entity: 'room' },
  { module: 'audit', entity: 'inspection' },
  { module: 'hk', entity: 'visit' },
];

function cardOf(id: string): Card {
  const card = CARDS.find((entry) => entry.id === id);
  if (!card) throw new Error(`no card ${id}`);
  return card;
}

function manifestOf(id: string): ModuleManifest {
  const manifest = MANIFESTS.find((entry) => entry.id === id);
  if (!manifest) throw new Error(`no manifest ${id}`);
  return manifest;
}

async function renderGate(gate: AdminGate, caps: string[]) {
  const card = cardOf(gate.card);
  const server = createFakeServer();
  const app = await renderWithApp(gate.screen(), { session: card.role, caps, server, manifests: [manifestOf(card.module)] });
  return { app, server };
}

beforeEach(() => {
  resetNetMonitor();
});

describe('Wave C home seam', () => {
  const plan = fs.readFileSync(WAVE_A_FILE, 'utf8');

  it('section 2.6 names each of these routes', () => {
    for (const card of CARDS) {
      expect(plan).toContain(`\`${card.id}\``);
      expect(plan).toContain(`\`${card.route}\``);
    }
  });

  it.each(CARDS)('$id: $route is a screen, and the link opens with the capabilities of the $role role', (card) => {
    expect(routeFileExists(card.route)).toBe(true);
    const allowed = { resolveWebUrl: registry.resolveWebUrl, can: createCaps(card.caps).can };
    expect(resolveLink({ route: card.route }, allowed)).toEqual({ route: card.route });
    // The same screen stays closed for a person without that module.
    expect(resolveLink({ route: card.route }, { resolveWebUrl: registry.resolveWebUrl, can: createCaps([]).can })).toEqual({ fallback: 'inbox' });
  });

  it('every admin card has a screen gate below, and its capability set holds that gate', () => {
    const adminCards = CARDS.filter((card) => card.role === 'admin').map((card) => card.id);
    expect(ADMIN_GATES.map((gate) => gate.card).sort()).toEqual(adminCards.sort());
    for (const gate of ADMIN_GATES) expect(cardOf(gate.card).caps).toContain(gate.gate);
    expect(LEDGER_ADMIN_CAP).toBe('city_ledger.admin');
  });

  describe.each(ADMIN_GATES)('the $card card screen', (gate) => {
    it('opens with the admin capability set', async () => {
      const { app, server } = await renderGate(gate, cardOf(gate.card).caps);
      await waitFor(() => gate.opened(server, app.router?.replace));
      expect(screen.queryByTestId(gate.closedTestId)).toBeNull();
    });

    it('shows its forbidden state without the capability it reads', async () => {
      await renderGate(
        gate,
        cardOf(gate.card).caps.filter((cap) => cap !== gate.gate),
      );
      expect(await screen.findByTestId(gate.closedTestId)).toBeTruthy();
    });
  });

  it('the six home notices invalidate the home summary and their own module', () => {
    for (const item of HOME_NOTICES) {
      const manifest = manifestOf(item.module);
      const keys = manifest.onNotice?.(fakeNotice(item.module, item.entity, 1, 'updated')) ?? [];
      const roots = keys.map((key) => (Array.isArray(key) ? key : []));
      expect(roots).toContainEqual(['home', 'summary']);
      expect(roots.some((key) => key[0] === item.module)).toBe(true);
    }
  });

  it('the everyday link deps can open the same screens', () => {
    for (const card of CARDS) expect(resolveLink({ route: card.route }, linkDeps)).toEqual({ route: card.route });
  });
});
