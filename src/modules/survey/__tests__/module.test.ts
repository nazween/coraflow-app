import { createRegistry } from '@/lib/modules';
import { fakeManifest } from '@/lib/modules/testing';

import { resultsKey, roundKey, suggestionsKey, surveyKeys, surveyNoticeKeys } from '../keys';
import manifest from '../module';

const registry = createRegistry([manifest], { strict: true });

describe('the Surveys manifest', () => {
  it('has the identity the plan gives it', () => {
    expect(manifest).toMatchObject({
      id: 'survey',
      title: 'Surveys',
      group: 'people',
      entry: '/m/survey',
      menuCap: 'survey.menu',
      persist: false,
    });
    expect(registry.issues).toEqual([]);
    expect(registry.get('survey')).toBeDefined();
  });

  it('shows a tile for a person who holds survey.menu, and for nobody else', () => {
    expect(registry.visibleModules(['survey.menu']).map((m) => m.id)).toEqual(['survey']);
    expect(registry.visibleModules(['survey.access', 'survey.manage'])).toEqual([]);
    expect(registry.visibleModules([])).toEqual([]);
  });

  it('is never written to the phone: no survey query goes to the disk', () => {
    expect(registry.noPersistModules()).toEqual(['survey']);
  });

  it("maps the website's survey pages to the module", () => {
    expect(registry.resolveWebUrl('/surveys')).toBe('/m/survey');
    expect(registry.resolveWebUrl('/surveys/12')).toBe('/m/survey/12');
    expect(registry.resolveWebUrl('https://portal.coracoraresorts.com/surveys/12?x=1')).toBe('/m/survey/12');
  });

  it('never maps the public answer page: no link pattern matches /survey/<token>', () => {
    const token = 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC2dE4fG6hJ8kL0mN2pQ';
    expect(registry.resolveWebUrl(`/survey/${token}`)).toBeNull();
    expect(registry.resolveWebUrl(`https://portal.coracoraresorts.com/survey/${token}`)).toBeNull();
    expect(registry.resolveWebUrl('/survey')).toBeNull();
    // No pattern of the manifest can match the singular path either.
    const patterns = (manifest.links ?? []).map((link) => link.web);
    expect(patterns).toEqual(['/surveys', '/surveys/:id']);
    expect(patterns.every((pattern) => !pattern.startsWith('/survey/'))).toBe(true);
  });

  it('does not clash with another module in the same registry', () => {
    const both = createRegistry([manifest, fakeManifest('employee')], { strict: true });
    expect(both.issues).toEqual([]);
    expect(both.modules.map((m) => m.id).sort()).toEqual(['employee', 'survey']);
  });
});

describe('the query keys', () => {
  it('all start with the module id and use the number of the round', () => {
    expect(surveyKeys.list()).toEqual(['survey', 'list']);
    expect(roundKey('5')).toEqual(['survey', 'detail', 5]);
    expect(resultsKey('5')).toEqual(['survey', 'results', 5, {}]);
    expect(suggestionsKey(5, { language: 'dv' })).toEqual(['survey', 'suggestions', 5, { language: 'dv' }]);
  });

  it('give one key to one set of filters, whatever order they were written in', () => {
    expect(JSON.stringify(resultsKey(5, { language: 'dv', link: '11' }))).toBe(JSON.stringify(resultsKey(5, { link: '11', language: 'dv' })));
    expect(resultsKey(5, { gender: '', level: undefined })).toEqual(resultsKey(5));
  });
});

describe('the change notices', () => {
  const notice = (action: string, id: number | null) => ({ module: 'survey', entity: 'round', id, action, version: 9 });

  it('"responded" refreshes the round and its results, and nothing else', () => {
    const wanted = [['survey', 'detail', 5], ['survey', 'results', 5]];
    expect(manifest.onNotice?.(notice('responded', 5))).toEqual(wanted);
    expect(registry.noticeKeys(notice('responded', 5))).toEqual(wanted);
  });

  it('"updated" also refreshes the list and the suggestions', () => {
    expect(registry.noticeKeys(notice('updated', 5))).toEqual([
      ['survey', 'list'],
      ['survey', 'detail', 5],
      ['survey', 'results', 5],
      ['survey', 'suggestions', 5],
    ]);
  });

  it('a notice without an id stands for every round', () => {
    expect(surveyNoticeKeys(notice('responded', null))).toEqual([['survey', 'detail'], ['survey', 'results']]);
    expect(surveyNoticeKeys(notice('updated', null))).toEqual([['survey', 'list'], ['survey', 'detail'], ['survey', 'results'], ['survey', 'suggestions']]);
  });

  it('never touches another module', () => {
    for (const action of ['responded', 'updated']) {
      for (const key of registry.noticeKeys(notice(action, 5))) expect(key[0]).toBe('survey');
    }
  });
});
