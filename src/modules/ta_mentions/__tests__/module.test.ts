/**
 * The manifest of Reviews: its identity in the launcher, the three website pages it answers for, the quick action the Home tile
 * needs, and the queries a change notice about a batch makes stale.
 */
import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';
import { iconNames } from '@/ui/Icon';

import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Reviews manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'ta_mentions',
      title: 'Reviews',
      group: 'operations',
      entry: '/m/ta_mentions',
      menuCap: 'ta_mentions.menu',
      keywords: ['tripadvisor', 'mentions', 'guest'],
      persist: true,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('ta_mentions')).toBe(manifest);
  });

  it('is drawn with an icon of the set', () => {
    expect(iconNames).toContain(manifest.icon);
  });

  it('shows in the launcher for a person who holds ta_mentions.menu, and for nobody else', () => {
    expect(registry.visibleModules(['ta_mentions.menu']).map((m) => m.id)).toEqual(['ta_mentions']);
    expect(registry.visibleModules(['ta_mentions.access'])).toEqual([]);
    expect(registry.visibleModules(['ta_mentions.log'])).toEqual([]);
  });

  it('may be written to the disk, so the lists are there without a connection', () => {
    expect(manifest.persist).toBe(true);
    expect(registry.noPersistModules()).toEqual([]);
  });

  it('maps the three website pages to the app screens', () => {
    expect(registry.resolveWebUrl('/tripadvisor-mentions')).toBe('/m/ta_mentions');
    expect(registry.resolveWebUrl('/tripadvisor-mentions/my-history')).toBe('/m/ta_mentions/mine');
    expect(registry.resolveWebUrl('/tripadvisor-mentions/batches')).toBe('/m/ta_mentions/batches');
  });

  it('maps the same pages from a full portal address, with a trailing slash or a query', () => {
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/tripadvisor-mentions/')).toBe('/m/ta_mentions');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/tripadvisor-mentions/my-history?x=1')).toBe('/m/ta_mentions/mine');
    expect(registry.resolveWebUrl('/TripAdvisor-Mentions/Batches#top')).toBe('/m/ta_mentions/batches');
  });

  it('does not take a page it does not own, so another module can answer it', () => {
    expect(registry.resolveWebUrl('/tripadvisor')).toBeNull();
    expect(registry.resolveWebUrl('/tripadvisor-mentions/batches/7/edit')).toBeNull();
  });

  it('offers one quick action, under the key the website uses for this tile, to everybody who may open the module', () => {
    expect(manifest.quickAction).toEqual({ key: 'tripadvisor', cap: 'ta_mentions.access', route: '/m/ta_mentions/mine' });

    expect(registry.quickActions(['ta_mentions.access'])).toEqual([
      { key: 'tripadvisor', cap: 'ta_mentions.access', route: '/m/ta_mentions/mine', module: 'ta_mentions', title: 'Reviews', icon: manifest.icon },
    ]);
    expect(registry.quickActions(['ta_mentions.log'])).toEqual([]);
    expect(registry.quickActions([])).toEqual([]);
  });

  it('answers a notice about a batch with every screen of the module, the two lists it changes and the form', () => {
    const notice = { module: 'ta_mentions', entity: 'batch', id: 7, action: 'created', version: 3 };

    expect(manifest.onNotice?.(notice)).toEqual([
      ['ta_mentions', 'batches'],
      ['ta_mentions', 'batch', 7],
      ['ta_mentions', 'mine'],
      ['ta_mentions', 'current'],
      ['ta_mentions', 'log'],
      ['home', 'summary'],
      ['feed', 'list'],
    ]);
    expect(registry.noticeKeys(notice)).toEqual(manifest.onNotice?.(notice));
  });

  it('makes every batch stale when the notice names none', () => {
    const notice = { module: 'ta_mentions', entity: 'batch', id: null, action: 'deleted', version: 4 };

    expect(manifest.onNotice?.(notice)).toEqual([
      ['ta_mentions', 'batches'],
      ['ta_mentions', 'batch'],
      ['ta_mentions', 'mine'],
      ['ta_mentions', 'current'],
      ['ta_mentions', 'log'],
      ['home', 'summary'],
      ['feed', 'list'],
    ]);
  });

  it('names the batch of a notice by its number, as a route names it', () => {
    // A route hands the id as text; the query key of the screen is the same for both. (The list comes first, the batch second.)
    const second = manifest.onNotice?.({ module: 'ta_mentions', entity: 'batch', id: '7', action: 'updated', version: 5 })?.[1];
    expect(second).toEqual(['ta_mentions', 'batch', 7]);
  });

  it('has no outbox kinds: logging is online only, because it posts to the staff feed', () => {
    expect(manifest.outbox).toBeUndefined();
    expect(registry.outboxHandler('ta_mentions', 'batch.save')).toBeUndefined();
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('feed')], { strict: true });
    expect(both.issues).toEqual([]);
  });
});
