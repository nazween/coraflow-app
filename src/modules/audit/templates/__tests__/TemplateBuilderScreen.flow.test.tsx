/**
 * The template builder through the harness (acceptance 2 to 7): what it shows for a saved template and for a new one, the one payload a
 * save sends, a refused save, the moves, the draft on the phone, Publish, the outline for a person who may not change a template, and the
 * states while it loads, when it fails and when the phone is offline.
 */
import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, configure, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { State } from 'react-native-gesture-handler';
import { fireGestureHandler, getByGestureTestId } from 'react-native-gesture-handler/jest-utils';

import { apiError, forbidden, ok, validationFailed } from '@/testing';
import { resetNetMonitor } from '@/lib/net';
import { kv } from '@/lib/storage';
import { sheetStore } from '@/ui/overlays/overlayStore';
import { resetToasts, toastStore } from '@/ui/overlays/toast';

import { MANAGER_CAPS, VIEWER_CAPS, openScreen, type OpenOptions } from '../../core/testing/open';
import { draftOf, isDirty, reviveDraft } from '../builder/draft';
import { NAME_MESSAGE, RESPONSE_NAME_MESSAGE, RESPONSE_SAME_MESSAGE, toBuilderState } from '../builder/payload';
import { REFUSED_PART_MESSAGE } from '../components/BuilderParts';
import {
  ARCHIVED_MESSAGE,
  ARCHIVED_TITLE,
  CHECK_FAILED_TITLE,
  DIVERGED_TITLE,
  DISCARD_MESSAGE,
  DISCARD_TITLE,
  DRAFT_NOTE,
  DRAFT_TITLE,
  NEW_NOTE,
  NEW_TITLE,
  NOT_SAVED_YET,
  PUBLISHED_NOTE,
  PUBLISHED_TITLE,
  READ_ONLY_NOTE,
  RESTORED_TITLE,
  SAVED_MESSAGE,
  TemplateBuilderScreen,
} from '../screens/TemplateBuilderScreen';
import { YES_NO_NA, TEST_META, installTemplates, poolTemplate, question, section, type TemplatesStandIn } from '../testing/portal';
import type { Row } from '../../core/testing/fixtures';

configure({ asyncUtilTimeout: 20000 });

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rendererProxy = require('react-native/Libraries/ReactNative/RendererProxy');

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Opens the builder of `id` against one template, with the template routes of the stand-in installed before the render. */
const open = async (id: string | undefined, options: OpenOptions = {}, template: Row = poolTemplate(7)) => {
  // An object, not a local: the stand-in is made inside a callback, which the type checker does not follow.
  const made: { standIn: TemplatesStandIn | null } = { standIn: null };
  const opened = await openScreen(<TemplateBuilderScreen id={id} />, {
    caps: MANAGER_CAPS,
    ...options,
    customize: (server, portal) => {
      made.standIn = installTemplates(portal, [template]);
      options.customize?.(server, portal);
    },
  });
  return { ...opened, standIn: made.standIn };
};

/** Waits until the draft is on the phone: the kit writes it 300 ms after the last change, and at once when the screen goes away. */
const settle = () => wait(450);

const sectionNames = () => screen.getAllByTestId(/^audit-builder-section-name-/).map((input) => input.props.value as string);
const questionKeysOf = (sectionKey: string) =>
  within(screen.getByTestId(`audit-builder-questions-${sectionKey}`))
    .getAllByTestId(/^audit-builder-question-open-/)
    .map((row) => String(row.props.testID).replace('audit-builder-question-open-', ''));
const saveButton = () => screen.getByRole('button', { name: 'Save' });
const nameField = () => screen.getByTestId('audit-builder-name');

/** The grips are hidden from assistive technology (they are for a finger), so a test asks for them with hidden elements. */
const hidden = { includeHiddenElements: true };
/** The draft of the test template as the server gives it: nothing to save. */
const clean = () => draftOf(toBuilderState(poolTemplate(7)));

/** A drag of one grip: lift, travel `by` points, let go. Every row is `height` tall. */
const drag = async (testID: string, key: string, by: number, height = 100) => {
  for (const row of screen.getAllByTestId(new RegExp(`^${testID}-row-`))) {
    await fireEvent(row, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 361, height } } });
  }
  await act(async () => {
    fireGestureHandler(getByGestureTestId(`${testID}-pan-${key}`), [
      { state: State.BEGAN, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: 0 },
      { state: State.ACTIVE, translationX: 0, translationY: by },
      { state: State.END, translationX: 0, translationY: by },
    ]);
  });
};

beforeEach(async () => {
  resetNetMonitor();
  resetToasts();
  // A draft a test before this one wrote may land in the store after the harness cleaned it: every test starts without a draft.
  for (const id of ['7', '8', '99', 'new']) await kv.remove(`draft.audit:template:${id}`).catch(() => undefined);
  jest.spyOn(rendererProxy, 'findNodeHandle').mockImplementation((node: unknown) => (node ? 7 : null));
  jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
});
afterEach(async () => {
  // Let a change's write to the draft land before the screen goes away, so nothing is left writing into the next test.
  await wait(450);
  jest.restoreAllMocks();
});

describe('what the builder shows', () => {
  it('shows a saved template: its fields, its sections with their questions, what saving will do, and the bar', async () => {
    await open('7');
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('Pool safety check');
    expect(screen.getByTestId('audit-builder-category').props.value).toBe('Operations');
    expect(sectionNames()).toEqual(['Before opening', 'During the day', 'Closing']);
    expect(questionKeysOf('sec-11')).toEqual(['q-101', 'q-102']);
    expect(screen.getByTestId('audit-builder-question-text-q-101').props.children).toBe('Is the gate closed?');
    expect(within(screen.getByTestId('audit-builder-question-q-101')).getByText('Required')).toBeTruthy();
    expect(within(screen.getByTestId('audit-builder-question-q-101')).getByText('Flags No')).toBeTruthy();
    expect(screen.getByTestId('audit-builder-question-open-q-101').props.accessibilityLabel).toBe('Is the gate closed?, Yes / No / N/A, Required, Flags No, 3 responses');
    expect(screen.getByTestId('audit-builder-question-open-q-102').props.accessibilityLabel).toBe('Which rings are out?, Checkbox, 2 responses');
    expect(within(screen.getByTestId('audit-builder-note')).getByText(PUBLISHED_TITLE)).toBeTruthy();
    expect(within(screen.getByTestId('audit-builder-note')).getByText(PUBLISHED_NOTE)).toBeTruthy();
    expect(saveButton()).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy();
    expect(screen.queryByText(NOT_SAVED_YET)).toBeNull();
  });

  it("starts a new template the way the website does: no name, one empty section, and says what Save and Publish do", async () => {
    const { server } = await open(undefined);
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('');
    expect(sectionNames()).toEqual(['Section 1']);
    expect(within(screen.getByTestId('audit-builder-note')).getByText(NEW_TITLE)).toBeTruthy();
    expect(within(screen.getByTestId('audit-builder-note')).getByText(NEW_NOTE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
    expect(server.requests('GET /audit/read/get_template')).toHaveLength(0);
  });

  it('says a draft stays a draft', async () => {
    await open('7', {}, poolTemplate(7, { is_published: 0 }));
    expect(within(await screen.findByTestId('audit-builder-note')).getByText(DRAFT_TITLE)).toBeTruthy();
    expect(within(screen.getByTestId('audit-builder-note')).getByText(DRAFT_NOTE)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Publish' })).toBeTruthy();
  });
});

describe('a save', () => {
  it('sends ONE save_template with the whole template, the way the website sends it, and reads the saved template back', async () => {
    const { server, standIn, app } = await open('7');
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();

    await fireEvent.press(screen.getByTestId('audit-builder-add-question-sec-11'));
    await screen.findByTestId('audit-builder-q-text');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-text'), 'Are the toys out?');
    await fireEvent.press(screen.getByRole('switch', { name: 'Required' }));
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));

    await fireEvent.press(screen.getByTestId('audit-builder-add-section'));
    expect(sectionNames()).toEqual(['Before opening', 'During the day', 'Closing', '']);

    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template')).toHaveLength(1));
    const [sent] = server.requests('POST /audit/write/save_template');
    expect(sent.idempotencyKey).toBeTruthy();
    expect(sent.bearer).toBe(app.token);
    expect(sent.body).toEqual({
      id: 7,
      name: 'Pool safety check v2',
      description: 'Walk the whole pool before the first guest.',
      category: 'Operations',
      icon_color: '#F3955F',
      sections: [
        {
          id: 11,
          name: 'Before opening',
          sort_order: 0,
          repeat_enabled: 0,
          questions: [
            { id: 101, type: 'yes_no_na', label: 'Is the gate closed?', required: 1, scoring_weight: 1, auto_fail: 1, logic_json: null, options_json: YES_NO_NA, sort_order: 0 },
            {
              id: 102,
              type: 'checkbox',
              label: 'Which rings are out?',
              required: 0,
              scoring_weight: 1,
              auto_fail: 0,
              logic_json: null,
              options_json: { options: ['Red', 'Yellow'], scoring_enabled: true, scores: { Red: 1, Yellow: 0 }, colors: { Red: '#04BFAE', Yellow: '#E53935' }, flagged: { Yellow: true } },
              sort_order: 1,
            },
            { id: 0, type: 'yes_no_na', label: 'Are the toys out?', required: 1, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: null, sort_order: 2 },
          ],
        },
        { id: 12, name: 'During the day', sort_order: 1, repeat_enabled: 0, questions: [{ id: 103, type: 'slider', label: 'How busy is the pool?', required: 0, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: { min: 0, max: 10, step: 1 }, sort_order: 0 }] },
        { id: 13, name: 'Closing', sort_order: 2, repeat_enabled: 0, questions: [{ id: 104, type: 'text', label: 'Who took the keys over?', required: 0, scoring_weight: 1, auto_fail: 0, logic_json: null, options_json: null, sort_order: 0 }] },
        { id: 0, name: 'Section 4', sort_order: 3, repeat_enabled: 0, questions: [] },
      ],
    });

    // The website's rule: the template is changed in place, with the version one higher.
    expect(standIn?.templates[0]).toMatchObject({ id: 7, name: 'Pool safety check v2', version: 4, is_published: 1, section_count: 4, question_count: 5 });
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SAVED_MESSAGE));
    // The saved template is read again, so the new rows have their ids.
    await waitFor(() => expect(server.requests('GET /audit/read/get_template').length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(screen.queryByText(NOT_SAVED_YET)).toBeNull());
    expect(sectionNames()).toEqual(['Before opening', 'During the day', 'Closing', 'Section 4']);
  });

  it('refuses a template without a name before anything is sent', async () => {
    const { server } = await open('7');
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), '   ');
    await fireEvent.press(saveButton());
    expect(within(await screen.findByTestId('audit-builder-problems')).getByText(NAME_MESSAGE)).toBeTruthy();
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(0);
  });

  it('creates a new template, then opens the builder of the saved one', async () => {
    const { server, app, standIn } = await open(undefined);
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Jetty walk');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template')).toHaveLength(1));
    expect(server.requests('POST /audit/write/save_template')[0]?.body).toMatchObject({ id: 0, name: 'Jetty walk', sections: [{ id: 0, name: 'Section 1', questions: [] }] });
    expect(standIn?.templates[0]).toMatchObject({ id: 50, name: 'Jetty walk', is_published: 0 });
    await waitFor(() => expect(app.router?.replace).toHaveBeenLastCalledWith('/m/audit/templates/50'));
  });

  it('keeps the same Idempotency-Key for a new template whose answer was lost, so the server answers with the template it made', async () => {
    const { server, app, standIn } = await open(undefined);
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Jetty walk');
    server.dropResponse({ match: 'POST /audit/write/save_template' });
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('POST /audit/write/save_template').length).toBe(1));
    await settle();
    await waitFor(() => expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.busy).not.toBe(true));
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('POST /audit/write/save_template').length).toBe(2));
    const [first, second] = server.requests('POST /audit/write/save_template');
    expect(second?.idempotencyKey).toBe(first?.idempotencyKey);
    // The second answer is the first one again: one template, and the builder of it opens.
    expect(standIn?.templates.filter((row) => row.name === 'Jetty walk')).toHaveLength(1);
    await waitFor(() => expect(app.router?.replace).toHaveBeenLastCalledWith('/m/audit/templates/50'));
  });

  it('gives the next Save a new Idempotency-Key once the read-back said the save with the lost answer landed', async () => {
    const { server } = await open('7');
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Pool safety check v3');
    server.dropResponse({ match: 'POST /audit/write/save_template' });
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('POST /audit/write/save_template').length).toBe(1));
    // The template is read back, holds what was sent, and the save is settled.
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SAVED_MESSAGE));
    await waitFor(() => expect(screen.queryByText(NOT_SAVED_YET)).toBeNull());
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('POST /audit/write/save_template').length).toBe(2));
    const [first, second] = server.requests('POST /audit/write/save_template');
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
    expect(server.applied('POST /audit/write/save_template')).toHaveLength(2);
  });

  it('sends the same payload under a new key after an outright refusal, so the server does not answer the old refusal again', async () => {
    const { server, portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    const original = portal.overrides['write:save_template'];
    portal.overrides['write:save_template'] = forbidden('Permission denied');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    expect(await screen.findByText("You don't have access to do that.")).toBeTruthy();
    // The person is given access; the same payload goes again.
    portal.overrides['write:save_template'] = original;
    await fireEvent.press(saveButton());
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SAVED_MESSAGE));
    const [first, second] = server.requests('POST /audit/write/save_template');
    expect(second?.idempotencyKey).not.toBe(first?.idempotencyKey);
    expect(second?.body).toEqual(first?.body);
    expect(server.applied('POST /audit/write/save_template').length).toBeGreaterThanOrEqual(1);
  });

  it('keeps text typed while a save is on its way, and still says it is not saved yet', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { server, portal } = await open('7');
    const original = portal.overrides['write:save_template'];
    portal.overrides['write:save_template'] = async (request) => {
      await gate;
      return typeof original === 'function' ? original(request, server) : original;
    };
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('POST /audit/write/save_template')).toHaveLength(1));
    await fireEvent.changeText(nameField(), 'Pool safety check v2 extra');
    release();
    await waitFor(() => expect(nameField().props.value).toBe('Pool safety check v2 extra'));
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();
  });

  it('does not insert a new question again when the first save fails after the server wrote it', async () => {
    const { server, portal, standIn } = await open('7');
    await screen.findByTestId('audit-builder-name');
    await fireEvent.press(screen.getByTestId('audit-builder-add-question-sec-11'));
    await screen.findByTestId('audit-builder-q-text');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-text'), 'Are the toys out?');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));

    const original = portal.overrides['write:save_template'];
    let failed = false;
    portal.overrides['write:save_template'] = (request) => {
      const answer = typeof original === 'function' ? original(request, server) : original;
      if (!failed) {
        failed = true;
        return apiError('server_error', 'Something went wrong on the server.', 500);
      }
      return answer;
    };

    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.requests('GET /audit/read/get_template').length).toBeGreaterThanOrEqual(2));
    // Save stays off until the re-read has settled. Pressing during that would send the new question as new again.
    await waitFor(() => {
      const button = screen.getByTestId('audit-builder-bar-primary');
      expect(button.props.accessibilityState?.busy).not.toBe(true);
      expect(button.props.accessibilityState?.disabled).not.toBe(true);
    });
    const copies = () => {
      const sections = standIn?.templates[0]?.sections;
      const questions = Array.isArray(sections) ? sections.flatMap((section) => (Array.isArray(section.questions) ? section.questions : [])) : [];
      return questions.filter((question) => question.label === 'Are the toys out?');
    };
    await waitFor(() => expect(copies()).toHaveLength(1));

    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template').length).toBeGreaterThanOrEqual(2));
    const body = server.requests('POST /audit/write/save_template')[1]?.body as { sections?: { questions?: { label?: string; id?: number }[] }[] } | undefined;
    const sent = body?.sections?.flatMap((section) => section.questions ?? []).find((question) => question.label === 'Are the toys out?');
    expect(sent?.id).not.toBe(0);
    expect(copies()).toHaveLength(1);
  });
});

describe('a payload the server refuses', () => {
  it("shows the server's sentence at the top and marks the question it names; the work stays", async () => {
    const { server, portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    portal.overrides['write:save_template'] = validationFailed({ 'sections.0.questions.1.label': ['Keep each question under 60 characters.'] }, 'One question is too long.');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    const banner = await screen.findByTestId('audit-builder-refused');
    expect(within(banner).getByText('One question is too long.')).toBeTruthy();
    expect(await screen.findByTestId('audit-builder-question-refused-q-102')).toBeTruthy();
    expect(screen.queryByTestId('audit-builder-question-refused-q-101')).toBeNull();
    expect(nameField().props.value).toBe('Pool safety check v2');
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();
    expect(server.requests('POST /audit/write/save_template')[0]?.status).toBe(422);

    // The person changes what the server refused; another payload is another request. Once the server takes it, the sentence goes.
    await fireEvent.changeText(screen.getByTestId('audit-builder-section-name-sec-12'), 'Through the day');
    portal.overrides['write:save_template'] = () => ok({ id: 7 }, TEST_META);
    await fireEvent.press(saveButton());
    await waitFor(() => expect(toastStore.get().current?.message).toBe(SAVED_MESSAGE));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-refused')).toBeNull());
  });

  it('marks a section a refusal names, and says a plain sentence when it names nothing', async () => {
    const { portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    portal.overrides['write:save_template'] = validationFailed({ 'sections.1.name': ['Give this section another name.'] }, 'A section name is already in use.');
    await fireEvent.press(saveButton());
    expect(await screen.findByTestId('audit-builder-section-refused-sec-12')).toBeTruthy();
    expect(screen.queryByTestId('audit-builder-section-refused-sec-11')).toBeNull();
    // Another payload is another request: the same one under the same Idempotency-Key would only get the first answer again.
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    portal.overrides['write:save_template'] = apiError('server_error', 'Something went wrong on the server.', 500);
    await fireEvent.press(saveButton());
    await waitFor(() => expect(screen.queryByTestId('audit-builder-section-refused-sec-12')).toBeNull());
    expect(screen.getByTestId('audit-builder-refused')).toBeTruthy();
  });

  it("says the person has no access when the server answers 403", async () => {
    const { portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    portal.overrides['write:save_template'] = forbidden('Permission denied');
    await fireEvent.press(saveButton());
    expect(await screen.findByText("You don't have access to do that.")).toBeTruthy();
  });
});

describe('what the review found', () => {
  it('saves a template whose question carries no points: the "0.00" weight goes out as 0, and the field shows 0', async () => {
    const zero = poolTemplate(8, { name: 'Minibar checklist' }, [
      section(31, 'Room', [question(301, 'text', 'Room status', { scoring_weight: '0.00' }), question(302, 'yes_no_na', 'Is the fridge full?', { options_json: YES_NO_NA })]),
    ]);
    const { server } = await open('8', {}, zero);
    await screen.findByTestId('audit-builder-name');
    await fireEvent.press(screen.getByTestId('audit-builder-question-open-q-301'));
    expect((await screen.findByTestId('audit-builder-q-weight')).props.value).toBe('0');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await fireEvent.changeText(nameField(), 'Minibar checklist v2');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template')).toHaveLength(1));
    expect(screen.queryByTestId('audit-builder-problems')).toBeNull();
    const body = server.requests('POST /audit/write/save_template')[0]?.body as { sections: { questions: { id: number; scoring_weight: number }[] }[] };
    expect(body.sections[0]?.questions.map((entry) => [entry.id, entry.scoring_weight])).toEqual([
      [301, 0],
      [302, 1],
    ]);
  });

  it('takes every keystroke of a response name that starts with the name of another response', async () => {
    const { server } = await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-101'));
    await screen.findByTestId('audit-builder-q-text');
    await fireEvent.press(screen.getByTestId('audit-builder-q-add-response'));
    const field = () => screen.getByTestId('audit-builder-q-response-name-3');
    expect(field().props.value).toBe('Option 4');
    await fireEvent.changeText(field(), 'N');
    expect(field().props.value).toBe('N');
    await fireEvent.changeText(field(), 'No');
    // The field keeps what was typed and says the name is taken.
    expect(field().props.value).toBe('No');
    expect(screen.getByText(RESPONSE_SAME_MESSAGE)).toBeTruthy();
    await fireEvent.changeText(field(), 'No ');
    expect(field().props.value).toBe('No ');
    await fireEvent.changeText(field(), 'No access');
    expect(field().props.value).toBe('No access');
    expect(screen.queryByText(RESPONSE_SAME_MESSAGE)).toBeNull();
    // The "No" response kept its own score: the taken name never wrote over it.
    expect(screen.getByTestId('audit-builder-q-response-score-1').props.value).toBe('0');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template')).toHaveLength(1));
    const body = server.requests('POST /audit/write/save_template')[0]?.body as { sections: { questions: { options_json: { options: string[]; scores: Record<string, number> } }[] }[] };
    const sent = body.sections[0]?.questions[0]?.options_json;
    expect(sent?.options).toEqual(['Yes', 'No', 'N/A', 'No access']);
    expect(sent?.scores).toMatchObject({ Yes: 1, No: 0, 'N/A': 1, 'No access': 1 });
  });

  it('goes back to the last unique name when a taken name is left in the field', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-102'));
    await screen.findByTestId('audit-builder-q-text');
    const field = () => screen.getByTestId('audit-builder-q-response-name-1');
    await fireEvent.changeText(field(), 'Red');
    expect(field().props.value).toBe('Red');
    await fireEvent(field(), 'blur');
    expect(field().props.value).toBe('Yellow');
    expect(screen.queryByText(RESPONSE_SAME_MESSAGE)).toBeNull();
  });

  it('shows the next response its own score after the response with a typed score is removed', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-102'));
    await screen.findByTestId('audit-builder-q-text');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-response-score-0'), '0.5');
    expect(screen.getByTestId('audit-builder-q-response-score-0').props.value).toBe('0.5');
    await fireEvent.press(screen.getByTestId('audit-builder-q-response-remove-0'));
    await waitFor(() => expect(screen.getByTestId('audit-builder-q-response-name-0').props.value).toBe('Yellow'));
    expect(screen.getByTestId('audit-builder-q-response-score-0').props.value).toBe('0');
  });

  it('marks a question with a problem the app found in its own words, not as a refusal of the server, and clears it once fixed', async () => {
    const { server } = await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-102'));
    await screen.findByTestId('audit-builder-q-text');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-response-name-0'), '');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await fireEvent.press(saveButton());
    const mark = await screen.findByTestId('audit-builder-question-problem-q-102');
    expect(within(mark).getByText(RESPONSE_NAME_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(REFUSED_PART_MESSAGE)).toBeNull();
    expect(screen.queryByTestId('audit-builder-section-refused-sec-11')).toBeNull();
    expect(screen.queryByTestId('audit-builder-question-refused-q-102')).toBeNull();
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('audit-builder-question-open-q-102'));
    await fireEvent.changeText(await screen.findByTestId('audit-builder-q-response-name-0'), 'Green');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-question-problem-q-102')).toBeNull());
    expect(screen.queryByTestId('audit-builder-problems')).toBeNull();
  });

  it('offers Try again when the read-back after a save the server took fails, and settles once it works', async () => {
    const { server, portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    const read = portal.overrides['read:get_template'];
    portal.overrides['read:get_template'] = apiError('server_error', 'Something went wrong on the server.', 500);
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(server.applied('POST /audit/write/save_template')).toHaveLength(1));
    const banner = await screen.findByTestId('audit-builder-check-failed');
    expect(within(banner).getByText(CHECK_FAILED_TITLE)).toBeTruthy();
    expect(screen.queryByTestId('audit-builder-checking')).toBeNull();
    portal.overrides['read:get_template'] = read;
    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-check-failed')).toBeNull());
    await waitFor(() => expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.disabled).not.toBe(true));
    expect(screen.queryByTestId('audit-builder-checking')).toBeNull();
    expect(screen.queryByText(NOT_SAVED_YET)).toBeNull();
  });

  it('offers Try again when a failed save cannot be read back, and settles once the read works', async () => {
    const { server, portal } = await open('7');
    await screen.findByTestId('audit-builder-name');
    const read = portal.overrides['read:get_template'];
    portal.overrides['write:save_template'] = apiError('server_error', 'Something went wrong on the server.', 500);
    portal.overrides['read:get_template'] = apiError('server_error', 'Something went wrong on the server.', 500);
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    const banner = await screen.findByTestId('audit-builder-check-failed');
    expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.disabled).toBe(true);
    portal.overrides['read:get_template'] = read;
    await fireEvent.press(within(banner).getByRole('button', { name: 'Try again' }));
    // Nothing reached the server: the work stays, with the server's sentence, and Save can go again.
    await waitFor(() => expect(screen.queryByTestId('audit-builder-check-failed')).toBeNull());
    expect(await screen.findByTestId('audit-builder-refused')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.disabled).not.toBe(true));
    expect(nameField().props.value).toBe('Pool safety check v2');
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(1);
  });

  it('says the server holds a different copy when a failed save reads back a third one, blocks Save, and Reload takes that copy', async () => {
    const { server, portal, standIn } = await open('7');
    await screen.findByTestId('audit-builder-name');
    portal.overrides['write:save_template'] = () => {
      // Somebody else changed the template on the website, and this save failed.
      const row = standIn?.templates[0];
      if (row !== undefined) row.name = 'Changed on the website';
      return apiError('server_error', 'Something went wrong on the server.', 500);
    };
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    const banner = await screen.findByTestId('audit-builder-diverged');
    expect(within(banner).getByText(DIVERGED_TITLE)).toBeTruthy();
    expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.disabled).toBe(true);
    await fireEvent.press(saveButton());
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(1);
    await fireEvent.press(within(banner).getByRole('button', { name: 'Reload' }));
    const buttons = await screen.findAllByRole('button', { name: 'Reload' });
    await fireEvent.press(buttons[buttons.length - 1]);
    await waitFor(() => expect(nameField().props.value).toBe('Changed on the website'));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-diverged')).toBeNull());
    expect(screen.getByTestId('audit-builder-bar-primary').props.accessibilityState?.disabled).not.toBe(true);
  });
});

describe('moving sections and questions', () => {
  it('moves a section up from its menu, and offers no Move up to the first section', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-section-more-sec-11');
    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-11'));
    expect(await screen.findByRole('button', { name: 'Move down' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Move up' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await wait(500);
    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-13'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Move up' }));
    await waitFor(() => expect(sectionNames()).toEqual(['Before opening', 'Closing', 'During the day']));
    expect(within(screen.getByTestId('audit-builder-section-sec-12')).getByTestId('audit-builder-question-q-103')).toBeTruthy();
  });

  it('lets a screen reader move a section from the section name itself', async () => {
    await open('7');
    const input = await screen.findByTestId('audit-builder-section-name-sec-13');
    // The last section cannot move down, the first cannot move up.
    expect(input.props.accessibilityActions).toEqual([{ name: 'moveUp', label: 'Move section up' }]);
    expect(screen.getByTestId('audit-builder-section-name-sec-11').props.accessibilityActions).toEqual([{ name: 'moveDown', label: 'Move section down' }]);
    fireEvent(input, 'accessibilityAction', { nativeEvent: { actionName: 'moveUp' } });
    await waitFor(() => expect(sectionNames()).toEqual(['Before opening', 'Closing', 'During the day']));
    expect(screen.getByTestId('audit-builder-section-name-sec-13').props.accessibilityActions).toEqual([
      { name: 'moveUp', label: 'Move section up' },
      { name: 'moveDown', label: 'Move section down' },
    ]);
  });

  it('drags a section by its grip', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-sections-grip-sec-13', hidden);
    await drag('audit-builder-sections', 'sec-13', -160);
    await waitFor(() => expect(sectionNames()).toEqual(['Before opening', 'Closing', 'During the day']));
  });

  it('moves a question up from its menu, and to another section', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-question-more-q-102');
    await fireEvent.press(screen.getByTestId('audit-builder-question-more-q-102'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Move up' }));
    await waitFor(() => expect(questionKeysOf('sec-11')).toEqual(['q-102', 'q-101']));
    await wait(500);
    await fireEvent.press(screen.getByTestId('audit-builder-question-more-q-102'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Move to another section' }));
    await fireEvent.press(await screen.findByTestId('audit-builder-move-to-sec-12'));
    await waitFor(() => expect(questionKeysOf('sec-11')).toEqual(['q-101']));
    expect(questionKeysOf('sec-12')).toEqual(['q-103', 'q-102']);
  });

  it('drags a question by its grip, inside its section', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-questions-sec-11-grip-q-102', hidden);
    await drag('audit-builder-questions-sec-11', 'q-102', -80, 60);
    await waitFor(() => expect(questionKeysOf('sec-11')).toEqual(['q-102', 'q-101']));
  });

  it('removes a section and a question after a destructive question, and never the last section', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-section-more-sec-13');
    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-13'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText('Delete this section?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await wait(500);
    expect(sectionNames()).toEqual(['Before opening', 'During the day', 'Closing']);
    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-13'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sectionNames()).toEqual(['Before opening', 'During the day']));

    await fireEvent.press(screen.getByTestId('audit-builder-question-more-q-102'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-question-q-102')).toBeNull());

    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-12'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(sectionNames()).toEqual(['Before opening']));
    await fireEvent.press(screen.getByTestId('audit-builder-section-more-sec-11'));
    expect(await screen.findByRole('button', { name: 'Duplicate' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });
});

describe('the question sheet', () => {
  it('has the 15 types of the website, and a new type starts with the values the website gives it', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-104'));
    await screen.findByTestId('audit-builder-q-text');
    for (const label of ['Yes / No / N/A', 'Text answer', 'Number', 'Date', 'Date & Time', 'Checkbox', 'Checkbox (Timed)', 'Dropdown', 'Slider', 'Media', 'Signature', 'Snagging List', 'Vacant Villa Inspection', 'Section Header', 'Instruction']) {
      expect(within(screen.getByTestId('audit-builder-q-type')).getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(screen.getByTestId('audit-builder-q-type').props.accessibilityLabel).toBe('Type of response');
    await fireEvent.press(within(screen.getByTestId('audit-builder-q-type')).getByRole('radio', { name: 'Dropdown' }));
    expect(screen.getByTestId('audit-builder-q-response-name-0').props.value).toBe('Option 1');
    expect(screen.getByTestId('audit-builder-q-response-score-1').props.value).toBe('0');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-response-name-0'), 'Red');
    await fireEvent.press(screen.getByTestId('audit-builder-q-response-flag-1'));
    await fireEvent.press(screen.getByTestId('audit-builder-q-add-response'));
    expect(screen.getByTestId('audit-builder-q-response-name-2').props.value).toBe('Option 3');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await waitFor(() => expect(screen.getByTestId('audit-builder-question-open-q-104').props.accessibilityLabel).toBe('Who took the keys over?, Dropdown, 3 responses'));
  });

  it('edits the text and the marks of a question, and refuses a second response with a name another one has', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-103'));
    await screen.findByTestId('audit-builder-q-text');
    expect(screen.getByTestId('audit-builder-q-slider-min').props.value).toBe('0');
    expect(screen.getByTestId('audit-builder-q-slider-max').props.value).toBe('10');
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-text'), 'How busy is the pool today?');
    await fireEvent.press(screen.getByRole('switch', { name: 'Required' }));
    await fireEvent.changeText(screen.getByTestId('audit-builder-q-weight'), '2.5');
    await fireEvent.press(screen.getByTestId('audit-builder-q-done'));
    await waitFor(() => expect(screen.getByTestId('audit-builder-question-open-q-103').props.accessibilityLabel).toBe('How busy is the pool today?, Slider, Required'));
    expect(screen.getByTestId('audit-builder-section-name-sec-12').props.value).toBe('During the day');
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();
  });

  it('puts a ready-made set in a question once the person agrees to replace its own responses', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-102'));
    await screen.findByTestId('audit-builder-q-presets');
    await fireEvent.press(within(screen.getByTestId('audit-builder-q-presets')).getByRole('radio', { name: 'Pass / Fail / N/A' }));
    expect(await screen.findByText('Replace the responses?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await wait(500);
    expect(screen.getByTestId('audit-builder-q-response-name-0').props.value).toBe('Red');
    await fireEvent.press(within(screen.getByTestId('audit-builder-q-presets')).getByRole('radio', { name: 'Pass / Fail / N/A' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Replace' }));
    await waitFor(() => expect(screen.getByTestId('audit-builder-q-response-name-0').props.value).toBe('Pass'));
    expect(screen.getByTestId('audit-builder-q-response-name-2').props.value).toBe('N/A');
  });

  it('tells the question which row opened the sheet', async () => {
    await open('7');
    await fireEvent.press(await screen.findByTestId('audit-builder-question-open-q-101'));
    await screen.findByTestId('audit-builder-q-text');
    const opener = sheetStore.get().entry?.opener as { current?: { props?: { testID?: string } } | null } | undefined;
    expect(opener?.current?.props?.testID).toBe('audit-builder-question-open-q-101');
  });
});

describe('the draft on the phone', () => {
  it('keeps every change on the phone, with the copy it was clean at, so leaving loses nothing', async () => {
    await open('7');
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await settle();
    const stored = await kv.get<{ v: unknown }>('draft.audit:template:7');
    const draft = reviveDraft(stored?.v);
    expect(draft?.state.name).toBe('Pool safety check v2');
    expect(draft?.baseline).toBe(clean().baseline);
    expect(isDirty(draft ?? clean())).toBe(true);
    expect(isDirty(clean())).toBe(false);
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();
  });

  it('does not call a stored clean draft unsaved work when the person edits it later', async () => {
    await kv.set('draft.audit:template:7', { v: clean() });
    await open('7');
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('Pool safety check');
    expect(screen.queryByTestId('audit-builder-restored')).toBeNull();
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    expect(screen.queryByTestId('audit-builder-restored')).toBeNull();
    expect(screen.getByText(NOT_SAVED_YET)).toBeTruthy();
  });

  it('opens again on the work that was not saved, says so, and throws it away on request', async () => {
    await kv.set('draft.audit:template:7', { v: { state: { ...clean().state, name: 'Pool safety check v2' }, baseline: clean().baseline } });
    await open('7');
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('Pool safety check v2');
    expect(within(await screen.findByTestId('audit-builder-restored')).getByText(RESTORED_TITLE)).toBeTruthy();
    // The server's template does not write over the unsaved work.
    expect(nameField().props.value).toBe('Pool safety check v2');
    await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
    expect(await screen.findByText(DISCARD_TITLE)).toBeTruthy();
    expect(screen.getByText(DISCARD_MESSAGE)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(nameField().props.value).toBe('Pool safety check'));
    await waitFor(() => expect(screen.queryByTestId('audit-builder-restored')).toBeNull());
    expect(screen.queryByText(NOT_SAVED_YET)).toBeNull();
  });

  it('gives a stored value that is not a draft to the server state, and a row that is not a question to nothing', async () => {
    expect(reviveDraft({ v: 12 })).toBeNull();
    expect(reviveDraft({ state: { name: 'x' } })).toBeNull();
    expect(reviveDraft(null)).toBeNull();
    expect(draftOf(clean().state).baseline).toBe(clean().baseline);
    expect(reviveDraft({ state: { id: 7, name: 'x', sections: [{ key: 'sec-1', name: 'A', questions: [{ key: 'q-1', type: 'text', label: 'Q' }, { junk: true }] }] }, baseline: '{}' })?.state.sections[0]?.questions).toHaveLength(1);
    expect(reviveDraft({ state: { id: 7, name: 'x', sections: [{ key: 'sec-1', name: 'A', questions: [{ key: 'q-1', type: 'text', label: 'Q', scoring_weight: null }] }] }, baseline: '{}' })?.state.sections[0]?.questions[0]?.scoring_weight).toBeNaN();
    await kv.set('draft.audit:template:7', { v: { no: 'draft here' } });
    await open('7');
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('Pool safety check');
    expect(screen.queryByTestId('audit-builder-restored')).toBeNull();
  });
});

describe('publish', () => {
  it('publishes a saved draft from the bar without saving again, and takes a published one back to a draft', async () => {
    const { server, standIn } = await open('7', {}, poolTemplate(7, { is_published: 0 }));
    await screen.findByRole('button', { name: 'Publish' });
    await fireEvent.press(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(server.applied('POST /audit/write/publish_template')).toHaveLength(1));
    expect(server.requests('POST /audit/write/publish_template')[0]?.body).toEqual({ id: 7, publish: 1 });
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(0);
    expect(standIn?.templates[0]?.is_published).toBe(1);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Unpublish' })).toBeTruthy());
    expect(within(screen.getByTestId('audit-builder-note')).getByText(PUBLISHED_TITLE)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Unpublish' }));
    await waitFor(() => expect(server.applied('POST /audit/write/publish_template')).toHaveLength(2));
    expect(server.requests('POST /audit/write/publish_template')[1]?.body).toEqual({ id: 7, publish: 0 });
  });

  it('saves first when there are unsaved changes, then publishes', async () => {
    const { server } = await open('7', {}, poolTemplate(7, { is_published: 0 }));
    await screen.findByTestId('audit-builder-name');
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(screen.getByRole('button', { name: 'Publish' }));
    await waitFor(() => expect(server.applied('POST /audit/write/publish_template')).toHaveLength(1));
    expect(server.applied('POST /audit/write/save_template')).toHaveLength(1);
  });
});

describe('who may change a template', () => {
  it('shows a person without audit.templates an outline: no bar, no buttons, no inputs, and a note', async () => {
    const { server } = await open('7', { caps: VIEWER_CAPS });
    expect((await screen.findByTestId('audit-builder-name')).props.children).toBe('Pool safety check');
    expect(screen.getByText(READ_ONLY_NOTE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByTestId('audit-builder-add-section')).toBeNull();
    expect(screen.queryByTestId('audit-builder-section-more-sec-11')).toBeNull();
    expect(screen.queryByTestId('audit-builder-section-name-sec-11')).toBeNull();
    expect(screen.queryByTestId('audit-builder-question-open-q-101')).toBeNull();
    expect(screen.queryByTestId('audit-builder-questions-sec-11-grip-q-101')).toBeNull();
    expect(screen.getByTestId('audit-builder-question-q-101').props.accessibilityLabel).toBe('Is the gate closed?, Yes / No / N/A, Required, Flags No, 3 responses');
    expect(server.requests('GET /audit/read/get_template')).toHaveLength(1);
    expect(within(screen.getByTestId('audit-builder-question-q-101')).getByText('Yes / No / N/A')).toBeTruthy();
  });

  it('refuses the whole page to somebody who cannot open CoraAudit', async () => {
    await open('7', { caps: [] });
    expect(await screen.findByTestId('audit-builder-forbidden')).toBeTruthy();
  });

  it('shows an untitled question and an unnamed section by the stand-in the website saves them with', async () => {
    await open('8', {}, poolTemplate(8, { name: 'Empty names' }, [section(21, '', [question(201, 'text', ''), question(202, 'yes_no_na', 'Plain')])]));
    await screen.findByTestId('audit-builder-question-q-201');
    expect(screen.getByTestId('audit-builder-question-text-q-201').props.children).toBe('Untitled Question');
    expect(screen.getByTestId('audit-builder-section-more-sec-21').props.accessibilityLabel).toBe('More actions for section Section 1');
  });
});

describe('the states', () => {
  it('shows skeleton cards while the template is on its way, and the template after', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { portal } = await open('7', {
      customize: (_server, own) => {
        own.overrides['read:get_template'] = async () => {
          await gate;
          return ok({ template: poolTemplate(7) }, TEST_META);
        };
      },
    });
    await waitFor(() => expect(screen.getAllByTestId('skeleton', { includeHiddenElements: true }).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('audit-builder-name')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(portal.templates).toHaveLength(1);
    release();
    expect(await screen.findByTestId('audit-builder-name')).toBeTruthy();
  });

  it("shows \"Couldn't load the template\" with Try again, and the template after a retry that works", async () => {
    let fail = true;
    const { server } = await open('7', {
      customize: (_server, own) => {
        own.overrides['read:get_template'] = () => (fail ? apiError('server_error', 'Something went wrong on the server.', 500) : ok({ template: poolTemplate(7) }, TEST_META));
      },
    });
    expect(await screen.findByText("Couldn't load the template")).toBeTruthy();
    fail = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByTestId('audit-builder-name')).toBeTruthy();
    expect(server.requests('GET /audit/read/get_template')).toHaveLength(2);
  });

  it('says a deleted template was deleted and offers no Save or Publish', async () => {
    await open('7', {}, poolTemplate(7, { is_archived: 1 }));
    expect(await screen.findByText(ARCHIVED_TITLE)).toBeTruthy();
    expect(screen.getByText(ARCHIVED_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Unpublish' })).toBeNull();
    expect(screen.queryByText(READ_ONLY_NOTE)).toBeNull();
  });

  it('says the template is not there for an unknown id, and shows no retry', async () => {
    await open('99');
    expect(await screen.findByText('Template not found')).toBeTruthy();
    expect(screen.queryByText('Try again')).toBeNull();
    expect(screen.queryByTestId('audit-builder-missing')).toBeTruthy();
  });

  it('shows the forbidden state when the server answers 403 on the read', async () => {
    await open('7', { customize: (_server, own) => void (own.overrides['read:get_template'] = forbidden('no')) });
    expect(await screen.findByTestId('audit-builder-denied')).toBeTruthy();
  });

  it('goes on offline with the cached template, shows the banner, and sends nothing when Save is pressed', async () => {
    const { app, server } = await open('7');
    await screen.findByTestId('audit-builder-name');
    await app.setOnline(false);
    expect(await screen.findByTestId('audit-offline')).toBeTruthy();
    await fireEvent.changeText(nameField(), 'Pool safety check v2');
    await fireEvent.press(saveButton());
    await waitFor(() => expect(toastStore.get().current?.message).toBe('Needs a connection'));
    expect(server.requests('POST /audit/write/save_template')).toHaveLength(0);
    expect(nameField().props.value).toBe('Pool safety check v2');
  });

  it('opens a stored draft with unsaved work while offline, before the server can answer', async () => {
    await kv.set('draft.audit:template:7', { v: { state: { ...clean().state, name: 'Typed on the plane' }, baseline: clean().baseline } });
    const { app } = await open('7', { offline: true });
    expect((await screen.findByTestId('audit-builder-name')).props.value).toBe('Typed on the plane');
    expect(screen.getByTestId('audit-offline')).toBeTruthy();
    expect(screen.queryByTestId('audit-builder-error')).toBeNull();
    await app.setOnline(true);
    expect(await screen.findByText(RESTORED_TITLE)).toBeTruthy();
  });
});
