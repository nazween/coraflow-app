/**
 * The manifest of the transport module (acceptance 1): what it is in the launcher, where the website's page leads, which queries a
 * change notice makes stale, and the two outbox kinds it declares.
 */
import { createRegistry, defaultNoticeKeys } from '@/lib/modules';
import { fakeNotice } from '@/testing/notices';
import { isIconName } from '@/ui/Icon';

import { KIND_REFUEL_CREATE, KIND_TRIP_CREATE } from '../api';
import { MONTH_ROOT, REPORT_ROOT, SETTINGS_ROOT, transportKeys, transportNoticeKeys } from '../keys';
import manifest from '../module';

const notice = (entity: string) => fakeNotice('transport', entity, 12, 'created');

describe('the manifest', () => {
  it('is the transport module: its id, title, group, entry, menu capability and that it persists', () => {
    expect(manifest.id).toBe('transport');
    expect(manifest.title).toBe('Transport');
    expect(manifest.group).toBe('operations');
    expect(manifest.entry).toBe('/m/transport');
    expect(manifest.menuCap).toBe('transport.menu');
    expect(manifest.persist).toBe(true);
  });

  it('has an icon the design system draws, and a place in the operations group', () => {
    expect(typeof manifest.icon).toBe('string');
    expect(isIconName(manifest.icon)).toBe(true);
    expect(typeof manifest.order).toBe('number');
    expect(Array.isArray(manifest.keywords)).toBe(true);
  });

  it('links the website page to the app screen', () => {
    expect(manifest.links).toHaveLength(1);
    expect(manifest.links![0].web).toBe('/transport');
    expect(manifest.links![0].app({})).toBe('/m/transport');
  });

  it('declares exactly the two outbox kinds of the plan, each with a handler', () => {
    expect(Object.keys(manifest.outbox ?? {}).sort()).toEqual([KIND_REFUEL_CREATE, KIND_TRIP_CREATE].sort());
    const registry = createRegistry([manifest], { strict: true });
    expect(registry.issues).toEqual([]);
    for (const kind of [KIND_TRIP_CREATE, KIND_REFUEL_CREATE]) {
      expect(typeof registry.outboxHandler('transport', kind)?.onDone).toBe('function');
      expect(typeof registry.outboxHandler('transport', kind)?.onRejected).toBe('function');
    }
  });

  it('is accepted by the registry in strict mode, and shows in the launcher for the menu key alone', () => {
    const warnings: string[] = [];
    const registry = createRegistry([manifest], { strict: true, warn: (message) => warnings.push(message) });
    expect(warnings).toEqual([]);
    expect(registry.visibleModules(['transport.menu']).map((entry) => entry.id)).toEqual(['transport']);
    expect(registry.visibleModules(['transport.access'])).toEqual([]);
  });

  it('feeds no Home card and no Inbox count: only its own queries go stale on a notice', () => {
    for (const entity of ['trip', 'refuel', 'month', 'settings']) {
      const keys = transportNoticeKeys(notice(entity));
      expect(keys.length).toBeGreaterThan(0);
      for (const key of keys) expect(key[0]).toBe('transport');
    }
  });
});

describe('which queries a change notice makes stale', () => {
  it('a trip: the month it was logged in and the report (both count its litres and cost)', () => {
    expect(transportNoticeKeys(notice('trip'))).toEqual([MONTH_ROOT, REPORT_ROOT]);
  });

  it('a refuel: the month and the report', () => {
    expect(transportNoticeKeys(notice('refuel'))).toEqual([MONTH_ROOT, REPORT_ROOT]);
  });

  it('a month closed or unlocked: the months and the report', () => {
    expect(transportNoticeKeys(notice('month'))).toEqual([MONTH_ROOT, REPORT_ROOT]);
  });

  it('the settings: the months (the gauge needs the tank), the report and the settings screen', () => {
    expect(transportNoticeKeys(notice('settings'))).toEqual([MONTH_ROOT, REPORT_ROOT, SETTINGS_ROOT]);
  });

  it('an entity the app does not know makes the whole module stale', () => {
    expect(transportNoticeKeys(notice('boat'))).toEqual([transportKeys.all()]);
  });

  it('is not the registry default (which would miss the report and the settings)', () => {
    expect(transportNoticeKeys(notice('trip'))).not.toEqual(defaultNoticeKeys(notice('trip')));
  });
});

describe('the query keys', () => {
  it('start with the module id, and match every month under one root', () => {
    expect(transportKeys.month('2026-11')).toEqual(['transport', 'month', '2026-11']);
    expect(transportKeys.settings()).toEqual(['transport', 'settings']);
    expect(transportKeys.report('2026-11')).toEqual(['transport', 'report', '2026-11']);
    expect(MONTH_ROOT).toEqual(['transport', 'month']);
    expect(SETTINGS_ROOT).toEqual(['transport', 'settings']);
    expect(REPORT_ROOT).toEqual(['transport', 'report']);
  });
});
