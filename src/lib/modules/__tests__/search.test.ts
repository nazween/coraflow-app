import { searchModules } from '../search';
import { fakeManifest } from '../testing';

const modules = [
  fakeManifest('exit_pass', { title: 'Exit pass', keywords: ['leave', 'out', 'departure'] }),
  fakeManifest('gate_pass', { title: 'Gate pass', keywords: ['jetty', 'supplier', 'items'] }),
  fakeManifest('wifi', { title: 'WiFi', keywords: ['internet', 'password', 'code'] }),
  fakeManifest('task', { title: 'Tasks', keywords: ['todo', 'jobs', 'assign'] }),
  fakeManifest('trip', { title: 'Trips', keywords: ['excursion', 'passenger list'] }),
  fakeManifest('transport', { title: 'Transport' }),
  fakeManifest('event', { title: 'Events' }),
];

const ids = (list: readonly { id: string }[]) => list.map((m) => m.id);

describe('searchModules', () => {
  it('matches the title, without regard to case', () => {
    expect(ids(searchModules('wifi', modules))).toEqual(['wifi']);
    expect(ids(searchModules('WIFI', modules))).toEqual(['wifi']);
    expect(ids(searchModules('Gate', modules))).toEqual(['gate_pass']);
  });

  it('matches the keywords, without regard to case', () => {
    expect(ids(searchModules('JETTY', modules))).toEqual(['gate_pass']);
    expect(ids(searchModules('todo', modules))).toEqual(['task']);
    expect(ids(searchModules('Internet', modules))).toEqual(['wifi']);
  });

  it('matches in the middle of a word, after the prefix matches', () => {
    // "assign" is a keyword that starts with "ass"; in the others "ass" sits inside a word ("pass", "password").
    expect(ids(searchModules('ass', modules))).toEqual(['task', 'exit_pass', 'gate_pass', 'wifi', 'trip']);
  });

  it('puts prefix matches first: title prefix, title word prefix, keyword prefix, then anywhere inside', () => {
    const list = [
      fakeManifest('inside', { title: 'Compass rose' }),
      fakeManifest('keyword', { title: 'Zebra', keywords: ['pass'] }),
      fakeManifest('word', { title: 'Exit pass' }),
      fakeManifest('title', { title: 'Passes' }),
    ];
    expect(ids(searchModules('pass', list))).toEqual(['title', 'word', 'keyword', 'inside']);
  });

  it('keeps the order of the input among results of the same rank', () => {
    expect(ids(searchModules('tr', modules))).toEqual(['trip', 'transport']);
    expect(ids(searchModules('tr', [...modules].reverse()))).toEqual(['transport', 'trip']);
  });

  it('ignores spaces around the query and extra spaces inside it', () => {
    expect(ids(searchModules('  exit   pass ', modules))).toEqual(['exit_pass']);
  });

  it('matches a query of several words when every word is found somewhere', () => {
    expect(ids(searchModules('list passenger', modules))).toEqual(['trip']);
    expect(ids(searchModules('exit jetty', modules))).toEqual([]);
  });

  it('returns all modules, in the given order, for an empty query', () => {
    expect(ids(searchModules('', modules))).toEqual(ids(modules));
    expect(ids(searchModules('   ', modules))).toEqual(ids(modules));
    expect(searchModules('', modules)).not.toBe(modules);
  });

  it('returns nothing when nothing matches, and copes with modules that have no keywords', () => {
    expect(searchModules('zzz', modules)).toEqual([]);
    expect(searchModules('transport', modules).map((m) => m.id)).toEqual(['transport']);
    expect(searchModules('x', [])).toEqual([]);
  });

  it('does not change its input', () => {
    const copy = [...modules];
    searchModules('pass', modules);
    expect(modules).toEqual(copy);
  });
});
