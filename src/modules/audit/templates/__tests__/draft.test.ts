/**
 * The draft of the builder on the phone (task C-APP-AUD-04): what comes back from storage is the state that went in.
 */
import { draftOf, reviveDraft } from '../builder/draft';
import { buildSavePayload, toBuilderState } from '../builder/payload';

describe('reviveDraft', () => {
  it('keeps a question whose type the app does not know, so a later save does not delete it on the server', () => {
    // A type the website may add later. Everything here is made up.
    const state = toBuilderState({
      id: 7,
      name: 'Pool safety check',
      sections: [{ id: 11, name: 'Before opening', questions: [{ id: 101, type: 'yes_no_na', label: 'Is the gate closed?' }, { id: 102, type: 'barcode_scan', label: 'Scan the pump tag', options_json: { format: 'qr' } }] }],
    });
    const stored = JSON.parse(JSON.stringify(draftOf(state))) as unknown;
    const revived = reviveDraft(stored);
    expect(revived?.state).toEqual(state);
    expect(revived?.state.sections[0]?.questions).toHaveLength(2);
    expect(buildSavePayload(revived?.state ?? state).sections[0]?.questions[1]).toMatchObject({ id: 102, type: 'barcode_scan', options_json: { format: 'qr' } });
  });

  it('keeps a weight of 0 through storage', () => {
    const state = toBuilderState({ id: 9, name: 'Minibar', sections: [{ id: 31, name: 'Room', questions: [{ id: 301, type: 'text', label: 'Room status', scoring_weight: '0.00' }] }] });
    expect(reviveDraft(JSON.parse(JSON.stringify(draftOf(state))))?.state.sections[0]?.questions[0]?.scoring_weight).toBe(0);
  });

  it('still leaves out a question without a type', () => {
    const revived = reviveDraft({ state: { id: 7, name: 'x', sections: [{ key: 'sec-1', name: 'A', questions: [{ key: 'q-1', type: '', label: 'Q' }, { key: 'q-2', type: 'text', label: 'R' }] }] }, baseline: '{}' });
    expect(revived?.state.sections[0]?.questions.map((question) => question.key)).toEqual(['q-2']);
  });
});
