/**
 * Every survey screen blocks screenshots and screen recording while it is shown, and no survey query is ever written to the
 * phone's disk. The results and the words people wrote are HR data (wave D plan section 4.3, rule 2).
 */
import { screen } from '@testing-library/react-native';
import { usePreventScreenCapture } from 'expo-screen-capture';

import { createRegistry } from '@/lib/modules';
import { createPersister } from '@/lib/query';
import { renderWithApp } from '@/testing';

import manifest from '../module';
import { RoundScreen } from '../screens/RoundScreen';
import { ResultsScreen } from '../screens/ResultsScreen';
import { RoundsScreen } from '../screens/RoundsScreen';
import { SuggestionsScreen } from '../screens/SuggestionsScreen';
import { SURVEY_CAPS, surveyPortal } from '../testing/portal';

const prevent = usePreventScreenCapture as jest.Mock;

const keysOf = () => prevent.mock.calls.map((call) => call[0] as string);

describe('screenshots', () => {
  it.each([
    ['the rounds', <RoundsScreen key="a" />, 'survey-rounds-screen'],
    ['a round', <RoundScreen key="b" id="2" />, 'survey-round-screen'],
    ['the results', <ResultsScreen key="c" id="2" />, 'survey-results-screen'],
    ['the suggestions', <SuggestionsScreen key="d" id="2" />, 'survey-suggestions-screen'],
  ])('are blocked on %s', async (_name, element, testID) => {
    const { server } = surveyPortal();
    prevent.mockClear();

    await renderWithApp(element, { session: 'hrHod', caps: SURVEY_CAPS, server });
    await screen.findByTestId(testID);

    const keys = keysOf();
    expect(keys.length).toBeGreaterThanOrEqual(1);
    // A key of the module's own, never the shared `default`: closing one survey screen must not let screenshots through
    // while another is still on show.
    expect(keys.every((key) => key.startsWith('survey:'))).toBe(true);
  });

  it('are blocked even for a person who has no access, so the "no access" card never shows survey data either', async () => {
    const { server } = surveyPortal();
    prevent.mockClear();

    await renderWithApp(<RoundScreen id="2" />, { session: 'employee', caps: ['survey.access'], server });
    await screen.findByTestId('forbidden-state');

    expect(keysOf().length).toBeGreaterThanOrEqual(1);
  });

  it('use one key for each mounted screen', async () => {
    const { server } = surveyPortal();
    prevent.mockClear();

    await renderWithApp(
      <>
        <RoundsScreen />
        <RoundScreen id="2" />
      </>,
      { session: 'hrHod', caps: SURVEY_CAPS, server },
    );
    await screen.findByTestId('survey-round-screen');

    expect(new Set(keysOf()).size).toBe(2);
  });
});

describe('no survey query is persisted', () => {
  it('is decided by the manifest: persist is false, so the persister drops every key that starts with "survey"', () => {
    expect(manifest.persist).toBe(false);

    // The shell builds the persister from the registry's list, exactly like this.
    const persistence = createPersister({
      getUserId: () => 7,
      isSharedDevice: () => false,
      noPersistModules: createRegistry([manifest], { strict: true }).noPersistModules(),
    });
    const done = (key: readonly unknown[]) =>
      ({ queryKey: key, state: { status: 'success', data: { data: [], meta: {} } }, meta: undefined }) as never;

    for (const key of [
      ['survey', 'list'],
      ['survey', 'detail', 2],
      ['survey', 'results', 2, {}],
      ['survey', 'results', 2, { gender: 'female' }],
      ['survey', 'suggestions', 2, {}],
    ]) {
      expect(persistence.dehydrateOptions.shouldDehydrateQuery?.(done(key))).toBe(false);
    }
    // The same filter keeps another module's cache on the disk, so the rule is about this module only.
    expect(persistence.dehydrateOptions.shouldDehydrateQuery?.(done(['department', 'list']))).toBe(true);
  });

  it('is also said by every query itself (meta.persist is false), so a change to the manifest cannot let one through', async () => {
    const { server } = surveyPortal();
    const app = await renderWithApp(
      <>
        <RoundsScreen />
        <RoundScreen id="2" />
        <ResultsScreen id="2" />
        <SuggestionsScreen id="2" />
      </>,
      { session: 'hrHod', caps: SURVEY_CAPS, server },
    );
    await screen.findByTestId('section-row-pride');
    await screen.findByTestId('suggestion-group-facilities_suggestions');

    const surveyQueries = app.client.getQueryCache().findAll({ queryKey: ['survey'] });
    // The list, the round, the results and the suggestions.
    expect(surveyQueries.length).toBeGreaterThanOrEqual(4);
    for (const query of surveyQueries) expect(query.meta).toMatchObject({ persist: false });
  });
});
