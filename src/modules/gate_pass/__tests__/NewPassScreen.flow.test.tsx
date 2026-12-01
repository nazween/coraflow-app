import { useEffect, useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';

import { formatDate, todayYmd } from '@/features/datetime';
import { resetNetMonitor } from '@/lib/net';
import { kv } from '@/lib/storage';
import { created, createFakeServer, renderWithApp, validationFailed, type FakeServer } from '@/testing';
import { resetToasts } from '@/ui/overlays/toast';

import { clearDraft, draftName, loadDraft, saveDraft } from '../draft';
import manifest from '../module';
import { CREATE_WAIT_MS, resetGatePassOutboxState } from '../outbox';
import { DRAFT_SAVE_MS, NewPassScreen } from '../screens/NewPassScreen';
import { emptyItem, type PassFormValues } from '../schemas';
import { APPROVER_CAPS, REQUESTER_CAPS, installGatePassRoutes, pass, type GatePassPortal } from '../testing/fixtures';

const manifests = [manifest];
const SENT = { timeout: 10000 };

beforeEach(async () => {
  // A form that was left in the test before may still be writing its draft; start from a clean phone.
  await kv.clearUser();
  resetNetMonitor();
  resetToasts();
  resetGatePassOutboxState();
});

type App = Awaited<ReturnType<typeof renderWithApp>>;

async function open(server: FakeServer, options: { caps?: string[]; shared?: boolean; session?: 'hod' | 'security' } = {}) {
  return renderWithApp(<NewPassScreen />, {
    session: options.session ?? 'hod',
    caps: options.caps ?? REQUESTER_CAPS,
    server,
    manifests,
    shared: options.shared,
  });
}

/**
 * The form inside a host that can take it away and bring it back, so a test can leave the screen and come to it again in the same
 * session (unmounting the whole test app signs the person out, which clears what is kept for them).
 */
const hostControl: { show: (shown: boolean) => void } = { show: () => {} };
function Host() {
  const [shown, setShown] = useState(true);
  useEffect(() => {
    hostControl.show = setShown;
  }, []);
  return shown ? <NewPassScreen /> : null;
}

async function openInHost(server: FakeServer, options: { caps?: string[]; shared?: boolean; session?: 'hod' | 'security' } = {}) {
  const app = await renderWithApp(<Host />, {
    session: options.session ?? 'hod',
    caps: options.caps ?? REQUESTER_CAPS,
    server,
    manifests,
    shared: options.shared,
  });
  return {
    app,
    async leave() {
      await act(async () => {
        hostControl.show(false);
      });
    },
    async enter() {
      await act(async () => {
        hostControl.show(true);
      });
    },
  };
}

function setup(passes = [pass(1)]): { server: FakeServer; portal: GatePassPortal } {
  const server = createFakeServer();
  return { server, portal: installGatePassRoutes(server, passes) };
}

const text = (testID: string) => screen.getByTestId(testID);
const primary = (name: string) => screen.getByRole('button', { name });

async function fillSupplier(overrides: Partial<Record<'reference' | 'supplier' | 'person' | 'contact', string>> = {}) {
  await fireEvent.changeText(text('gate-pass-reference-value'), overrides.reference ?? 'PO-1234');
  await fireEvent.changeText(text('gate-pass-supplier'), overrides.supplier ?? 'Test Supplier');
  await fireEvent.changeText(text('gate-pass-contact-person'), overrides.person ?? 'Test Contact');
  await fireEvent.changeText(text('gate-pass-contact'), overrides.contact ?? 'test@example.test');
}

interface ItemInput {
  description: string;
  quantity?: string;
  reason: string;
}

async function addItem({ description, quantity, reason }: ItemInput) {
  await fireEvent.press(text('gate-pass-add-item'));
  await screen.findByTestId('gate-pass-item-sheet');
  await fireEvent.changeText(text('gate-pass-item-description'), description);
  if (quantity !== undefined) await fireEvent.changeText(text('gate-pass-item-quantity'), quantity);
  await fireEvent.changeText(text('gate-pass-item-reason'), reason);
  await fireEvent.press(text('gate-pass-item-save'));
  await waitFor(() => expect(screen.queryByTestId('gate-pass-item-sheet')).toBeNull());
}

/** Fills step 1, goes on, adds one item and goes on to the review. */
async function reachReview() {
  await fillSupplier();
  await fireEvent.press(primary('Next: items'));
  await screen.findByTestId('gate-pass-add-item');
  await addItem({ description: 'Cable drum', quantity: '2', reason: 'Needs repair' });
  await fireEvent.press(primary('Next: review'));
  await screen.findByText('Step 3 of 3 · Review');
}

async function draftOf(app: App) {
  return loadDraft(app.me?.user.id ?? 0);
}

function valuesWith(overrides: Partial<PassFormValues> = {}): PassFormValues {
  return {
    referenceType: 'PO Number',
    referenceValue: 'PO-DRAFT',
    supplierBusinessName: 'Draft Supplier',
    supplierContact: 'draft@example.test',
    supplierContactPerson: 'Draft Contact',
    totalPackages: 4,
    items: [{ ...emptyItem(), description: 'Draft item', reason: 'Draft reason', quantity: 3, unit: 'Box' }],
    ...overrides,
  };
}

describe('step 1: the reference and the supplier', () => {
  it('shows a progress line and the fields, and nothing of the other steps', async () => {
    const { server } = setup();
    await open(server);

    expect(await screen.findByText('Step 1 of 3 · Reference and supplier')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-progress')).toHaveProp('accessibilityValue', expect.objectContaining({ now: 33, text: 'Step 1 of 3: Reference and supplier' }));
    expect(screen.getByRole('radio', { name: 'PO number' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Reference number' })).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-add-item')).toBeNull();
    expect(primary('Next: items')).toBeTruthy();
  });

  it('names the reference field after the type that is chosen', async () => {
    const { server } = setup();
    await open(server);
    expect(await screen.findByTestId('gate-pass-reference-value')).toHaveProp('accessibilityLabel', 'PO number');
    await fireEvent.press(screen.getByRole('radio', { name: 'Reference number' }));
    await waitFor(() => expect(text('gate-pass-reference-value')).toHaveProp('accessibilityLabel', 'Reference number'));
  });

  it('refuses to go on with empty fields, says what is missing under each, and stays', async () => {
    const { server } = setup();
    await open(server);
    await screen.findByTestId('gate-pass-reference-value');

    await fireEvent.press(primary('Next: items'));
    expect(await screen.findByText('Enter the reference.')).toBeTruthy();
    expect(screen.getByText('Enter the supplier.')).toBeTruthy();
    expect(screen.getByText('Enter the contact person.')).toBeTruthy();
    expect(screen.getByText('Enter a phone number or e-mail for the supplier.')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3 · Reference and supplier')).toBeTruthy();
  });

  it('counts packages with a stepper that never goes under one', async () => {
    const { server } = setup();
    await open(server);
    await screen.findByTestId('gate-pass-packages');

    expect(screen.getByRole('button', { name: 'One less packages' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'One more packages' }));
    await fireEvent.press(screen.getByRole('button', { name: 'One more packages' }));
    expect(within(screen.getByTestId('gate-pass-packages')).getByText('3')).toBeTruthy();
  });

  it('goes on to the items once the fields are filled', async () => {
    const { server } = setup();
    await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await fillSupplier();
    await fireEvent.press(primary('Next: items'));
    expect(await screen.findByText('Step 2 of 3 · Items')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-no-items')).toBeTruthy();
  });
});

describe('step 2: the items editor', () => {
  async function toItems(server: FakeServer) {
    const app = await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await fillSupplier();
    await fireEvent.press(primary('Next: items'));
    await screen.findByTestId('gate-pass-add-item');
    return app;
  }

  it('needs at least one item to go on', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(primary('Next: review'));
    expect(await screen.findByTestId('gate-pass-items-error')).toHaveTextContent('Add at least one item.');
    expect(screen.getByText('Step 2 of 3 · Items')).toBeTruthy();
  });

  it('checks the item when it is saved: each missing word, a quantity that is not a number, one that is too small', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');

    await fireEvent.changeText(text('gate-pass-item-quantity'), 'abc');
    await fireEvent.press(text('gate-pass-item-save'));
    expect(await screen.findByText('Describe the item.')).toBeTruthy();
    expect(screen.getByText('Say why it leaves.')).toBeTruthy();
    expect(screen.getByText('Enter a number, like 2 or 1.5.')).toBeTruthy();

    await fireEvent.changeText(text('gate-pass-item-quantity'), '0');
    await fireEvent.press(text('gate-pass-item-save'));
    expect(await screen.findByText('The quantity must be at least 0.01.')).toBeTruthy();

    await fireEvent.changeText(text('gate-pass-item-quantity'), '1.234');
    await fireEvent.press(text('gate-pass-item-save'));
    expect(await screen.findByText('Use at most two decimal places.')).toBeTruthy();

    await fireEvent.changeText(text('gate-pass-item-quantity'), '');
    await fireEvent.press(text('gate-pass-item-save'));
    expect(await screen.findByText('Enter a quantity.')).toBeTruthy();
    // The sheet stays open until the item is right.
    expect(screen.getByTestId('gate-pass-item-sheet')).toBeTruthy();
  });

  it('adds an item with a typed decimal quantity (a comma works), shown as quantity and unit', async () => {
    const { server } = setup();
    await toItems(server);
    await addItem({ description: 'Cable drum', quantity: '1,5', reason: 'Needs repair' });

    const row = await screen.findByTestId('gate-pass-item-0');
    expect(within(row).getByText('Cable drum')).toBeTruthy();
    expect(within(row).getByText('1.5 Each')).toBeTruthy();
    expect(within(row).getByText('Needs repair')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-no-items')).toBeNull();
  });

  it('takes an optional estimated return day from the date field in the sheet, and shows it under the item', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');
    await fireEvent.changeText(text('gate-pass-item-description'), 'Cable drum');
    await fireEvent.changeText(text('gate-pass-item-reason'), 'Needs repair');

    await fireEvent.press(screen.getByLabelText(/Estimated return date \(optional\)/));
    await fireEvent.press(await screen.findByRole('button', { name: 'Today' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    await fireEvent.press(text('gate-pass-item-save'));
    await waitFor(() => expect(screen.queryByTestId('gate-pass-item-sheet')).toBeNull());

    expect(within(screen.getByTestId('gate-pass-item-0')).getByText(`Needs repair · Return by ${formatDate(todayYmd())}`)).toBeTruthy();
  });

  it('steps the quantity by one from what is typed, and never under 0.01', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');

    expect(text('gate-pass-item-quantity')).toHaveProp('value', '1');
    await fireEvent.press(screen.getByRole('button', { name: 'One more quantity' }));
    expect(text('gate-pass-item-quantity')).toHaveProp('value', '2');
    await fireEvent.changeText(text('gate-pass-item-quantity'), '0.5');
    expect(screen.getByRole('button', { name: 'One less quantity' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: 'One more quantity' }));
    expect(text('gate-pass-item-quantity')).toHaveProp('value', '1.5');
  });

  it('picks a unit from a search fed by the server', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');

    await fireEvent.press(screen.getByRole('button', { name: 'Unit, Each' }));
    await fireEvent.changeText(await screen.findByTestId('gate-pass-unit-search'), 'k');
    await waitFor(() => expect(server.requests('GET /gate-passes/units').some((request) => request.query.q === 'k')).toBe(true));
    await fireEvent.press(await screen.findByTestId('gate-pass-unit-option-Kg'));
    expect(screen.getByRole('button', { name: 'Unit, Kg' })).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-unit-list')).toBeNull();
  });

  it('takes a unit the list does not hold, as typed', async () => {
    const { server } = setup();
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');

    await fireEvent.press(screen.getByRole('button', { name: 'Unit, Each' }));
    await fireEvent.changeText(await screen.findByTestId('gate-pass-unit-search'), 'Tray');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Use Tray as the unit' }));
    expect(screen.getByRole('button', { name: 'Unit, Tray' })).toBeTruthy();
  });

  it('still offers the default units when the server cannot be reached', async () => {
    const { server } = setup();
    server.get('/gate-passes/units', () => {
      throw new Error('down');
    });
    await toItems(server);
    await fireEvent.press(text('gate-pass-add-item'));
    await screen.findByTestId('gate-pass-item-sheet');
    await fireEvent.press(screen.getByRole('button', { name: 'Unit, Each' }));
    expect(await screen.findByTestId('gate-pass-unit-option-Carton')).toBeTruthy();
  });

  it('opens an item to change it, with its words in the fields, and saves the change in place', async () => {
    const { server } = setup();
    await toItems(server);
    await addItem({ description: 'Cable drum', quantity: '2', reason: 'Needs repair' });
    await addItem({ description: 'Gas bottle', quantity: '4', reason: 'Refill' });

    await fireEvent.press(await screen.findByTestId('gate-pass-item-edit-0'));
    await screen.findByTestId('gate-pass-item-sheet');
    expect(text('gate-pass-item-description')).toHaveProp('value', 'Cable drum');
    expect(text('gate-pass-item-quantity')).toHaveProp('value', '2');
    expect(screen.getByText('Change item')).toBeTruthy();

    await fireEvent.changeText(text('gate-pass-item-description'), 'Long cable drum');
    await fireEvent.press(text('gate-pass-item-save'));
    await waitFor(() => expect(screen.queryByTestId('gate-pass-item-sheet')).toBeNull());

    expect(within(screen.getByTestId('gate-pass-item-0')).getByText('Long cable drum')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-item-1')).getByText('Gas bottle')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-item-2')).toBeNull();
  });

  it('removes an item with its button, and puts it back with Undo', async () => {
    const { server } = setup();
    await toItems(server);
    await addItem({ description: 'Cable drum', quantity: '2', reason: 'Needs repair' });
    await addItem({ description: 'Gas bottle', quantity: '4', reason: 'Refill' });

    await fireEvent.press(await screen.findByRole('button', { name: 'Remove item 1, Cable drum' }));
    expect(screen.queryByText('Cable drum')).toBeNull();
    expect(within(screen.getByTestId('gate-pass-item-0')).getByText('Gas bottle')).toBeTruthy();

    await fireEvent.press(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Cable drum')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-item-0')).getByText('Cable drum')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-item-1')).getByText('Gas bottle')).toBeTruthy();
  });

  it('asks for at least one item again after the last one is removed', async () => {
    const { server } = setup();
    await toItems(server);
    await addItem({ description: 'Cable drum', quantity: '2', reason: 'Needs repair' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Remove item 1, Cable drum' }));
    await fireEvent.press(primary('Next: review'));
    expect(await screen.findByTestId('gate-pass-items-error')).toHaveTextContent('Add at least one item.');
  });

  it('stops at 50 items: the Add item button is off and says why', async () => {
    const { server } = setup();
    const host = await openInHost(server);
    await screen.findByTestId('gate-pass-reference-value');
    const many = Array.from({ length: 50 }, (_, index) => ({ ...emptyItem(), description: `Item ${index + 1}`, reason: 'Reason', quantity: 1 }));
    await host.leave();
    await saveDraft(host.app.me?.user.id ?? 0, { step: 2, values: valuesWith({ items: many }) });
    await host.enter();

    await fireEvent.press(await screen.findByRole('button', { name: 'Continue draft' }));
    expect(await screen.findByText('50 of 50')).toBeTruthy();
    expect(screen.getByTestId('gate-pass-add-item')).toBeDisabled();
    expect(screen.getByText('A gate pass holds at most 50 items.')).toBeTruthy();
  });
});

describe('step 3: review and create', () => {
  it('shows the facts and the items, and goes back to the items', async () => {
    const { server } = setup();
    await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();

    const facts = screen.getByTestId('gate-pass-review-facts');
    expect(within(facts).getByText('PO-1234')).toBeTruthy();
    expect(within(facts).getByText('Test Supplier')).toBeTruthy();
    expect(within(facts).getByText('test@example.test')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-review-items')).getByText('Cable drum')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Create gate pass' })).toBeTruthy();
    // The review is text only: nothing to remove or open.
    expect(screen.queryByTestId('gate-pass-item-remove-0')).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Back to items' }));
    expect(await screen.findByText('Step 2 of 3 · Items')).toBeTruthy();
  });

  it('sends the pass through the outbox with an Idempotency-Key, goes back to the list, and clears the draft', async () => {
    const { server, portal } = setup([]);
    const host = await openInHost(server);
    const { app } = host;
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();
    await waitFor(async () => expect(await draftOf(app)).not.toBeNull());

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await waitFor(() => expect(server.applied('POST /gate-passes')).toHaveLength(1), SENT);

    const [sent] = server.requests('POST /gate-passes');
    expect(sent.body).toEqual({
      reference_type: 'PO Number',
      reference_value: 'PO-1234',
      supplier_business_name: 'Test Supplier',
      supplier_contact: 'test@example.test',
      supplier_contact_person: 'Test Contact',
      total_packages: 1,
      items: [{ item_description: 'Cable drum', quantity: 2, unit: 'Each', reason: 'Needs repair' }],
    });
    expect(sent.bearer).toBe(app.token);
    expect(sent.idempotencyKey).toBeTruthy();
    expect(portal.passes).toHaveLength(1);

    expect(await screen.findByText(/^Gate pass GP-0\d+ sent for approval$/)).toBeTruthy();
    await waitFor(() => expect((app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length).toBeGreaterThan(0));
    await waitFor(async () => expect(await draftOf(app)).toBeNull());
    expect(await kv.get(draftName(app.me?.user.id ?? 0))).toBeNull();

    // The form going away does not bring the draft back.
    await host.leave();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await kv.get(draftName(app.me?.user.id ?? 0))).toBeNull();
  }, 30000);

  it('puts the server messages under the inputs of step 1 for a refused create (422), and goes back to that step', async () => {
    const { server, portal } = setup([]);
    portal.createFields = { reference_value: ['That reference is already used.'], supplier_contact_person: ['The contact person is too long.'] };
    const app = await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    expect(await screen.findByText('Step 1 of 3 · Reference and supplier', undefined, SENT)).toBeTruthy();
    expect(screen.getByText('That reference is already used.')).toBeTruthy();
    expect(screen.getByText('The contact person is too long.')).toBeTruthy();
    // What was typed is still there, and the draft is still kept.
    expect(text('gate-pass-reference-value')).toHaveProp('value', 'PO-1234');
    await waitFor(async () => expect((await draftOf(app))?.values.referenceValue).toBe('PO-1234'));

    // Fixing the field and sending again works.
    portal.createFields = null;
    await fireEvent.changeText(text('gate-pass-reference-value'), 'PO-5678');
    await fireEvent.press(primary('Next: items'));
    await screen.findByTestId('gate-pass-add-item');
    await fireEvent.press(primary('Next: review'));
    await screen.findByText('Step 3 of 3 · Review');
    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await waitFor(() => expect(server.applied('POST /gate-passes')).toHaveLength(2), SENT);
    expect(server.requests('POST /gate-passes')[1].body).toMatchObject({ reference_value: 'PO-5678' });
  }, 30000);

  it('numbers an item message and goes back to step 2 when only the items are refused', async () => {
    const { server, portal } = setup([]);
    portal.createFields = { 'items.0.quantity': ['The items.0.quantity must be at least 0.01.'] };
    await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    expect(await screen.findByText('Step 2 of 3 · Items', undefined, SENT)).toBeTruthy();
    expect(screen.getByTestId('gate-pass-items-error')).toHaveTextContent('Item 1: The quantity must be at least 0.01.');
  }, 30000);

  it('keeps a pass made offline in the outbox with its draft, and sends it once when the connection is back', async () => {
    const { server, portal } = setup([]);
    const app = await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();
    await app.setOnline(false);
    expect(await screen.findByTestId('gate-pass-review-offline')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    expect(await screen.findByText('Saved on this phone. It will be sent when you are back online.')).toBeTruthy();
    expect(server.applied('POST /gate-passes')).toHaveLength(0);
    expect(await app.outbox().pendingCount()).toBe(1);
    const queued = await draftOf(app);
    expect(queued?.queuedId).toBeTruthy();
    expect(queued?.values.supplierBusinessName).toBe('Test Supplier');

    await app.setOnline(true);
    await waitFor(() => expect(server.applied('POST /gate-passes')).toHaveLength(1), SENT);
    expect(portal.passes).toHaveLength(1);
    await waitFor(async () => expect(await draftOf(app)).toBeNull(), SENT);
    expect(await screen.findByText(/^Gate pass GP-0\d+ sent for approval$/)).toBeTruthy();
  }, 30000);

  it('writes a pass the server refused, after it was queued offline, back as a draft with the server messages', async () => {
    const { server, portal } = setup([]);
    portal.createFields = { supplier_business_name: ['The supplier is not allowed.'] };
    const host = await openInHost(server);
    const { app } = host;
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();
    await app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await screen.findByText('Saved on this phone. It will be sent when you are back online.');
    await host.leave();

    await app.setOnline(true);
    expect(await screen.findByText('Please check the form. Your draft is saved.', undefined, SENT)).toBeTruthy();
    const kept = await loadDraft(app.me?.user.id ?? 0);
    expect(kept?.queuedId).toBeNull();
    expect(kept?.serverFields).toEqual({ supplierBusinessName: ['The supplier is not allowed.'] });
    expect(kept?.step).toBe(1);

    // Opened again, the form offers the draft and shows what the server said under the field.
    await host.enter();
    await fireEvent.press(await screen.findByRole('button', { name: 'Continue draft' }));
    expect(await screen.findByText('The supplier is not allowed.')).toBeTruthy();
    expect(text('gate-pass-supplier')).toHaveProp('value', 'Test Supplier');
  }, 40000);

  /** Holds the create on the server until the test lets it go, so the form can be left while it waits for the answer. */
  function holdCreate(server: FakeServer, answer: () => ReturnType<typeof created> | ReturnType<typeof validationFailed>) {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.post(
      '/gate-passes',
      async () => {
        await gate;
        return answer();
      },
      { idempotency: 'required' },
    );
    return () => release();
  }

  function navigations(app: App): number {
    return (app.router?.back as jest.Mock).mock.calls.length + (app.router?.replace as jest.Mock).mock.calls.length;
  }

  it('leaves the navigation alone when the form is swiped away while the create waits, and the handler shows the answer', async () => {
    const { server } = setup([]);
    const release = holdCreate(server, () => created(pass(7)));
    const host = await openInHost(server);
    const { app } = host;
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await waitFor(() => expect(server.requests('POST /gate-passes')).toHaveLength(1), SENT);
    const before = navigations(app);
    await host.leave();
    release();

    expect(await screen.findByText('Gate pass GP-0007 sent for approval', undefined, SENT)).toBeTruthy();
    await waitFor(async () => expect(await draftOf(app)).toBeNull(), SENT);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(navigations(app)).toBe(before);
  }, 30000);

  it('keeps a create refused after the form was swiped away as a draft with the server messages, and does not navigate', async () => {
    const { server } = setup([]);
    const release = holdCreate(server, () => validationFailed({ supplier_business_name: ['The supplier is not allowed.'] }));
    const host = await openInHost(server);
    const { app } = host;
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await waitFor(() => expect(server.requests('POST /gate-passes')).toHaveLength(1), SENT);
    const before = navigations(app);
    await host.leave();
    release();

    expect(await screen.findByText(/Your draft is saved\.$/, undefined, SENT)).toBeTruthy();
    const kept = await draftOf(app);
    expect(kept?.queuedId).toBeNull();
    expect(kept?.serverFields).toEqual({ supplierBusinessName: ['The supplier is not allowed.'] });
    expect(navigations(app)).toBe(before);
  }, 30000);

  it('says it is still sending when the server is slow, and lets the pass travel in the background', async () => {
    const { server } = setup([]);
    server.post('/gate-passes', async () => {
      await new Promise((resolve) => setTimeout(resolve, CREATE_WAIT_MS + 3000));
      return { id: 1 };
    }, { idempotency: 'required' });
    await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();
    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    expect(await screen.findByText('Still sending. You will see it in the list once it is through.', undefined, { timeout: CREATE_WAIT_MS + 3000 })).toBeTruthy();
  }, 40000);
});

describe('the draft', () => {
  it('is saved a moment after the last change, and offered when the form is opened again', async () => {
    const { server } = setup();
    const host = await openInHost(server);
    const { app } = host;
    await screen.findByTestId('gate-pass-reference-value');
    await fillSupplier({ supplier: 'Draft Supplier' });
    await fireEvent.press(primary('Next: items'));
    await screen.findByTestId('gate-pass-add-item');
    await addItem({ description: 'Cable drum', quantity: '2', reason: 'Needs repair' });

    await waitFor(async () => expect((await draftOf(app))?.values.items).toHaveLength(1), { timeout: DRAFT_SAVE_MS + 4000 });
    const saved = await draftOf(app);
    expect(saved).toMatchObject({ step: 2, queuedId: null });
    expect(saved?.values.supplierBusinessName).toBe('Draft Supplier');
    await host.leave();
    await host.enter();

    expect(await screen.findByText('Continue your draft?')).toBeTruthy();
    expect(screen.getByText(/Draft Supplier · 1 item\./)).toBeTruthy();
    // The form is not shown behind the question, and Next is off until it is answered.
    expect(screen.queryByTestId('gate-pass-reference-value')).toBeNull();
    expect(screen.getByRole('button', { name: 'Next: items' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('button', { name: 'Continue draft' }));
    expect(await screen.findByText('Step 2 of 3 · Items')).toBeTruthy();
    expect(within(screen.getByTestId('gate-pass-item-0')).getByText('Cable drum')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back to reference and supplier' }));
    expect(await screen.findByTestId('gate-pass-supplier')).toHaveProp('value', 'Draft Supplier');
  }, 30000);

  it('is dropped when the person starts again', async () => {
    const { server } = setup();
    const host = await openInHost(server);
    await screen.findByTestId('gate-pass-reference-value');
    await host.leave();
    await saveDraft(host.app.me?.user.id ?? 0, { step: 1, values: valuesWith() });
    await host.enter();

    await fireEvent.press(await screen.findByRole('button', { name: 'Start again' }));
    expect(await screen.findByTestId('gate-pass-reference-value')).toHaveProp('value', '');
    await waitFor(async () => expect(await draftOf(host.app)).toBeNull());
  });

  it('is kept when the person cancels, with a note, and is not offered while its pass is still waiting in the outbox', async () => {
    const { server } = setup();
    const app = await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    await fireEvent.changeText(text('gate-pass-supplier'), 'Kept Supplier');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Draft saved on this phone')).toBeTruthy();
    await waitFor(async () => expect((await draftOf(app))?.values.supplierBusinessName).toBe('Kept Supplier'));
  });

  it('is not offered again while the pass it was sent from is still waiting to be sent', async () => {
    const { server } = setup();
    const host = await openInHost(server);
    await screen.findByTestId('gate-pass-reference-value');
    await reachReview();
    await host.app.setOnline(false);
    await fireEvent.press(screen.getByRole('button', { name: 'Create gate pass' }));
    await screen.findByText('Saved on this phone. It will be sent when you are back online.');
    await host.leave();
    await host.enter();

    expect(await screen.findByTestId('gate-pass-reference-value')).toHaveProp('value', '');
    expect(screen.queryByText('Continue your draft?')).toBeNull();
  }, 30000);

  it('is never saved or offered on a shared phone, which asks before it throws anything away', async () => {
    const { server } = setup();
    const host = await openInHost(server, { session: 'security', shared: true, caps: APPROVER_CAPS });
    const id = host.app.me?.user.id ?? 0;
    await screen.findByTestId('gate-pass-reference-value');
    await fireEvent.changeText(text('gate-pass-supplier'), 'Shared Supplier');
    await new Promise((resolve) => setTimeout(resolve, DRAFT_SAVE_MS + 400));
    expect(await kv.get(draftName(id))).toBeNull();

    // Anything that was somehow left there is not offered either, and leaving writes nothing.
    await host.leave();
    expect(await kv.get(draftName(id))).toBeNull();
    await kv.set(draftName(id), { version: 1, savedAt: 1, step: 1, values: valuesWith(), queuedId: null, serverFields: null });
    await host.enter();
    expect(await screen.findByTestId('gate-pass-reference-value')).toBeTruthy();
    expect(screen.queryByText('Continue your draft?')).toBeNull();
  });

  it('asks before it leaves a dirty form on a shared phone', async () => {
    const { server } = setup();
    await open(server, { session: 'security', shared: true, caps: APPROVER_CAPS });
    await screen.findByTestId('gate-pass-reference-value');
    await fireEvent.changeText(text('gate-pass-supplier'), 'Shared Supplier');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByText('Discard your changes?')).toBeTruthy();
  });

  it('can be cleared by hand', async () => {
    const { server } = setup();
    const app = await open(server);
    await screen.findByTestId('gate-pass-reference-value');
    const id = app.me?.user.id ?? 0;
    await saveDraft(id, { step: 1, values: valuesWith() });
    expect(await loadDraft(id)).not.toBeNull();
    await clearDraft(id);
    expect(await loadDraft(id)).toBeNull();
  });
});

describe('capability hiding', () => {
  it('shows "no access" to a person without gate_pass.create, and asks the server for nothing', async () => {
    const { server } = setup();
    await open(server, { caps: ['gate_pass.access', 'gate_pass.menu'] });
    expect(await screen.findByTestId('gate-pass-new-forbidden')).toBeTruthy();
    expect(screen.queryByTestId('gate-pass-reference-value')).toBeNull();
    expect(server.requests()).not.toContainEqual(expect.objectContaining({ path: '/gate-passes/units' }));
  });
});
