import { isSharedDevice } from '@/lib/auth';
import { kv } from '@/lib/storage';

import { clearDraft, clearDraftOfEntry, draftName, loadDraft, saveDraft } from '../draft';
import { EMPTY_FORM, emptyItem, type PassFormValues } from '../schemas';

jest.mock('@/lib/auth', () => ({ ...jest.requireActual('@/lib/auth'), isSharedDevice: jest.fn(() => false) }));

const shared = isSharedDevice as jest.MockedFunction<typeof isSharedDevice>;

function values(overrides: Partial<PassFormValues> = {}): PassFormValues {
  return {
    ...EMPTY_FORM,
    referenceValue: 'PO-1',
    supplierBusinessName: 'Test Supplier',
    items: [{ ...emptyItem(), description: 'Cable drum', reason: 'Needs repair', quantity: 2.5, unit: 'Kg', estimatedReturnDate: '2026-12-15' }],
    ...overrides,
  };
}

beforeEach(async () => {
  shared.mockReturnValue(false);
  await kv.clearUser();
});

describe('the draft', () => {
  it('is kept under the person and read back as it was', async () => {
    await saveDraft(7, { step: 2, values: values() }, 1_700_000_000_000);
    const draft = await loadDraft(7);
    expect(draft).toMatchObject({ version: 1, savedAt: 1_700_000_000_000, step: 2, queuedId: null, serverFields: null });
    expect(draft?.values.supplierBusinessName).toBe('Test Supplier');
    expect(draft?.values.items[0]).toMatchObject({ description: 'Cable drum', quantity: 2.5, unit: 'Kg', estimatedReturnDate: '2026-12-15' });
    expect(draftName(7)).toBe('gate_pass.draft.7');
  });

  it('is one person\'s own: another person on the phone finds nothing', async () => {
    await saveDraft(7, { step: 1, values: values() });
    expect(await loadDraft(8)).toBeNull();
    expect(await loadDraft(7)).not.toBeNull();
  });

  it('goes with the person\'s other data when they sign out', async () => {
    await saveDraft(7, { step: 1, values: values() });
    await kv.clearUser();
    expect(await loadDraft(7)).toBeNull();
  });

  it('is never written on a shared phone, and never offered from one', async () => {
    shared.mockReturnValue(true);
    await saveDraft(7, { step: 1, values: values() });
    expect(await kv.get(draftName(7))).toBeNull();

    shared.mockReturnValue(false);
    await saveDraft(7, { step: 1, values: values() });
    shared.mockReturnValue(true);
    expect(await loadDraft(7)).toBeNull();
  });

  it('is removed when the form holds nothing any more', async () => {
    await saveDraft(7, { step: 1, values: values() });
    await saveDraft(7, { step: 1, values: EMPTY_FORM });
    expect(await kv.get(draftName(7))).toBeNull();
  });

  it('is cleared on request', async () => {
    await saveDraft(7, { step: 1, values: values() });
    await clearDraft(7);
    expect(await loadDraft(7)).toBeNull();
  });

  it('keeps the entry of a pass that was sent from it, and the server messages of one that was refused', async () => {
    await saveDraft(7, { step: 3, values: values(), queuedId: 'entry-1', serverFields: { referenceValue: ['Used already.'] } });
    expect(await loadDraft(7)).toMatchObject({ step: 3, queuedId: 'entry-1', serverFields: { referenceValue: ['Used already.'] } });
  });

  it('is cleared for an entry only while it is still the draft that entry was sent from', async () => {
    await saveDraft(7, { step: 3, values: values(), queuedId: 'entry-1' });
    await clearDraftOfEntry(7, 'entry-2');
    expect(await loadDraft(7)).not.toBeNull();
    await clearDraftOfEntry(7, 'entry-1');
    expect(await loadDraft(7)).toBeNull();
  });

  it('is read as none when what is stored is not a draft, and fills in what an older version left out', async () => {
    await kv.set(draftName(7), 'junk');
    expect(await loadDraft(7)).toBeNull();
    await kv.set(draftName(7), { version: 2, values: {} });
    expect(await loadDraft(7)).toBeNull();
    await kv.set(draftName(7), { version: 1, values: { supplierBusinessName: 'Old Supplier', items: [{ description: 'Only a name' }] } });
    const draft = await loadDraft(7);
    expect(draft?.step).toBe(1);
    expect(draft?.values.totalPackages).toBe(1);
    expect(draft?.values.referenceType).toBe('PO Number');
    expect(draft?.values.items[0]).toMatchObject({ description: 'Only a name', unit: 'Each', quantity: 1, reason: '' });
    expect(draft?.values.items[0].key).toBeTruthy();
  });

  it('never throws, even when the store does', async () => {
    const spy = jest.spyOn(kv, 'set').mockRejectedValueOnce(new Error('disk full'));
    await expect(saveDraft(7, { step: 1, values: values() })).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
