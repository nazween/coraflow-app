import {
  EMPTY_FORM,
  MAX_ITEMS,
  buildCreateBody,
  emptyItem,
  formatQuantity,
  hasContent,
  hasTooManyDecimals,
  itemFormSchema,
  limitText,
  mapServerFields,
  parseApprovalsPending,
  parseGatePass,
  parseGatePassRows,
  parseQrLinks,
  parseQuantity,
  parseUnits,
  passFormSchema,
  quantityLabel,
  referenceStepSchema,
  resolveStage,
  valuesFromCreateBody,
  type ItemValues,
  type PassFormValues,
} from '../schemas';
import { item, pass, pending, wireRow } from '../testing/fixtures';

function filledItem(overrides: Partial<ItemValues> = {}): ItemValues {
  return { key: 'k1', serialNumber: '', description: 'Cable drum', quantity: 2, unit: 'Each', reason: 'Needs repair', estimatedReturnDate: '', ...overrides };
}

function filledForm(overrides: Partial<PassFormValues> = {}): PassFormValues {
  return {
    referenceType: 'PO Number',
    referenceValue: 'PO-1234',
    supplierBusinessName: 'Test Supplier',
    supplierContact: 'test@example.test',
    supplierContactPerson: 'Test Contact',
    totalPackages: 3,
    items: [filledItem()],
    ...overrides,
  };
}

describe('what the server sends', () => {
  it('reads a list row, with the number of items, the stage and the buttons', () => {
    const [row] = parseGatePassRows([wireRow(pending(1, { stage: 'finance' }))]);
    expect(row).toMatchObject({
      id: 11,
      number: 'GP-0001',
      stage: 'finance',
      status: 'Pending Approval',
      items_count: 2,
      my_step: 'purchasing',
      can: { approve: true, reject: true },
    });
    expect(row.prepared_by).toMatchObject({ staff_id: 'TEST0004', name: 'Test Preparer' });
    expect(row.supplier.business_name).toBe('Test Supplier 01');
  });

  it('leaves out a row that has no usable id and keeps the others', () => {
    const rows = parseGatePassRows([{ number: 'GP-0009' }, { id: 0, number: 'GP-0010' }, wireRow(pass(2)), 'junk', null]);
    expect(rows.map((row) => row.number)).toEqual(['GP-0002']);
  });

  it('turns an answer that is not a list into no rows', () => {
    expect(parseGatePassRows(null)).toEqual([]);
    expect(parseGatePassRows({ data: [] })).toEqual([]);
  });

  it('reads one pass in full: items, the four steps, the receiver and the items-received block', () => {
    const parsed = parseGatePass(pass(3, { stage: 'completed' }));
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items[1]).toMatchObject({ description: 'Test Item 02', quantity: 1.5, unit: 'Kg', estimated_return_date: '2026-12-15' });
    expect(parsed.steps.map((step) => step.key)).toEqual(['prepared', 'purchasing', 'finance', 'security']);
    expect(parsed.receiver).toMatchObject({ name: 'Test Receiver' });
    expect(parsed.items_received).toMatchObject({ name: 'Test Collector', date: '2026-11-24' });
  });

  it('throws for a pass with no id, so the screen shows "Couldn\'t load"', () => {
    expect(() => parseGatePass({ number: 'GP-0001' })).toThrow();
  });

  it('falls back to safe words for values the app does not know', () => {
    const parsed = parseGatePass({
      ...pass(4),
      stage: 'something-new',
      steps: [{ key: 'purchasing', label: 'Purchasing & Store', state: 'sideways', by: null, at: null, remarks: null }],
      can: 'yes',
      my_step: 'warehouse',
    });
    expect(parsed.stage).toBe('purchasing');
    expect(parsed.steps[0].state).toBe('waiting');
    expect(parsed.can).toEqual({ approve: false, reject: false });
    expect(parsed.my_step).toBeNull();
  });

  it('works the stage out from the status when the server names none this app knows', () => {
    expect(resolveStage('', 'Rejected')).toBe('rejected');
    expect(resolveStage('?', 'Completed')).toBe('completed');
    expect(resolveStage('?', 'Approved')).toBe('receiver_pending');
    expect(resolveStage('?', 'Pending Approval')).toBe('purchasing');
    expect(resolveStage('security', 'Pending Approval')).toBe('security');
  });

  it('never carries a signature, a token or an ID card number, even if a server sent one', () => {
    const parsed = parseGatePass({
      ...pass(5),
      receiver: { name: 'Test Receiver', contact: '7000000', submitted_at: null, signature: 'data:image/png;base64,AAAA', id_card: 'A000000', token: 'abc' },
      receiver_token: 'secret-token',
    });
    expect(JSON.stringify(parsed)).not.toMatch(/signature|id_card|secret-token|"token"/);
  });

  it('reads the two form links, with null for one that does not exist yet', () => {
    expect(parseQrLinks({ receiver: { url: 'https://portal.example.test/gatepass/public/receiver/x', used: false }, items_received: null })).toEqual({
      receiver: { url: 'https://portal.example.test/gatepass/public/receiver/x', used: false },
      items_received: null,
    });
    expect(parseQrLinks({ receiver: { url: '', used: false } }).receiver).toBeNull();
    expect(parseQrLinks(undefined)).toEqual({ receiver: null, items_received: null });
  });

  it('reads the count, and the units without empty entries or repeats', () => {
    expect(parseApprovalsPending({ approvals_pending: 4 })).toBe(4);
    expect(parseApprovalsPending({ approvals_pending: 'x' })).toBe(0);
    expect(parseApprovalsPending(null)).toBe(0);
    expect(parseUnits(['Box', ' box ', '', 'Kg', 3, null])).toEqual(['Box', 'Kg']);
    expect(parseUnits('Box')).toEqual([]);
  });
});

describe('quantities', () => {
  it('reads what is typed: whole numbers, decimals, a comma as the decimal sign', () => {
    expect(parseQuantity('12')).toBe(12);
    expect(parseQuantity(' 1.5 ')).toBe(1.5);
    expect(parseQuantity('1,5')).toBe(1.5);
    expect(parseQuantity('.25')).toBe(0.25);
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(parseQuantity('1.2.3')).toBeNull();
    expect(parseQuantity('-2')).toBeNull();
  });

  it('shows a quantity with no trailing zeros and at most two decimals', () => {
    expect(formatQuantity(2)).toBe('2');
    expect(formatQuantity(1.5)).toBe('1.5');
    expect(formatQuantity(0.25)).toBe('0.25');
    expect(formatQuantity(0.1 + 0.2)).toBe('0.3');
    expect(quantityLabel(1.5, 'Kg')).toBe('1.5 Kg');
  });

  it('sees more than two decimals', () => {
    expect(hasTooManyDecimals(1.234)).toBe(true);
    expect(hasTooManyDecimals(1.23)).toBe(false);
    expect(hasTooManyDecimals(2)).toBe(false);
  });
});

describe('the items editor rules', () => {
  it('accepts a complete item and trims the words', () => {
    const parsed = itemFormSchema.parse(filledItem({ description: '  Cable drum  ', reason: ' Needs repair ' }));
    expect(parsed.description).toBe('Cable drum');
    expect(parsed.reason).toBe('Needs repair');
  });

  it('asks for each missing word', () => {
    const result = itemFormSchema.safeParse(filledItem({ description: ' ', unit: '', reason: '' }));
    expect(result.success).toBe(false);
    const messages = Object.fromEntries((result.success ? [] : result.error.issues).map((issue) => [String(issue.path[0]), issue.message]));
    expect(messages).toMatchObject({ description: 'Describe the item.', unit: 'Choose a unit.', reason: 'Say why it leaves.' });
  });

  it('refuses a quantity under 0.01, over the limit, or with more than two decimals', () => {
    const message = (quantity: number) => {
      const result = itemFormSchema.safeParse(filledItem({ quantity }));
      return result.success ? null : result.error.issues[0].message;
    };
    expect(message(0)).toBe('The quantity must be at least 0.01.');
    expect(message(0.005)).toBe('The quantity must be at least 0.01.');
    expect(message(100_000_000)).toBe('That quantity is too large.');
    expect(message(1.234)).toBe('Use at most two decimal places.');
    expect(message(0.01)).toBeNull();
    expect(message(12.5)).toBeNull();
  });

  it('takes an optional return day only as YYYY-MM-DD', () => {
    expect(itemFormSchema.safeParse(filledItem({ estimatedReturnDate: '2026-12-15' })).success).toBe(true);
    expect(itemFormSchema.safeParse(filledItem({ estimatedReturnDate: '15-12-2026' })).success).toBe(false);
  });
});

describe('the three-step form rules', () => {
  it('step 1 wants the reference, the supplier, the contact, the contact person and at least one package', () => {
    const result = referenceStepSchema.safeParse({ ...EMPTY_FORM, totalPackages: 0 });
    expect(result.success).toBe(false);
    const paths = (result.success ? [] : result.error.issues).map((issue) => String(issue.path[0]));
    expect(paths).toEqual(
      expect.arrayContaining(['referenceValue', 'supplierBusinessName', 'supplierContact', 'supplierContactPerson', 'totalPackages']),
    );
  });

  it('step 2 wants at least one item and at most 50', () => {
    const none = passFormSchema.safeParse(filledForm({ items: [] }));
    expect(none.success ? '' : none.error.issues[0].message).toBe('Add at least one item.');
    const many = Array.from({ length: MAX_ITEMS + 1 }, (_, index) => filledItem({ key: `k${index}` }));
    const tooMany = passFormSchema.safeParse(filledForm({ items: many }));
    expect(tooMany.success ? '' : tooMany.error.issues[0].message).toBe('A gate pass holds at most 50 items.');
  });

  it('accepts a complete form', () => {
    expect(passFormSchema.safeParse(filledForm()).success).toBe(true);
  });

  it('refuses a half package and more than a million', () => {
    expect(passFormSchema.safeParse(filledForm({ totalPackages: 1.5 })).success).toBe(false);
    expect(passFormSchema.safeParse(filledForm({ totalPackages: 1_000_001 })).success).toBe(false);
  });
});

describe('the request body', () => {
  it('has exactly the keys of the server rules, trimmed, and leaves out an empty serial number and return day', () => {
    const body = buildCreateBody(
      filledForm({
        referenceValue: ' PO-1234 ',
        items: [filledItem({ description: ' Cable drum ' }), filledItem({ key: 'k2', serialNumber: ' SN-9 ', estimatedReturnDate: '2026-12-15', quantity: 1.5, unit: 'Kg' })],
      }),
    );
    expect(body).toEqual({
      reference_type: 'PO Number',
      reference_value: 'PO-1234',
      supplier_business_name: 'Test Supplier',
      supplier_contact: 'test@example.test',
      supplier_contact_person: 'Test Contact',
      total_packages: 3,
      items: [
        { item_description: 'Cable drum', quantity: 2, unit: 'Each', reason: 'Needs repair' },
        { serial_number: 'SN-9', item_description: 'Cable drum', quantity: 1.5, unit: 'Kg', reason: 'Needs repair', estimated_return_date: '2026-12-15' },
      ],
    });
    // The row keys that only tell rows apart on screen are never sent.
    expect(JSON.stringify(body)).not.toContain('"key"');
  });

  it('comes back as form values for a create the server refused', () => {
    const values = filledForm({ items: [filledItem({ serialNumber: 'SN-1', estimatedReturnDate: '2026-12-15' })] });
    const back = valuesFromCreateBody(buildCreateBody(values));
    expect(back).not.toBeNull();
    expect(back?.referenceValue).toBe('PO-1234');
    expect(back?.items[0]).toMatchObject({ description: 'Cable drum', serialNumber: 'SN-1', estimatedReturnDate: '2026-12-15', quantity: 2, unit: 'Each' });
    expect(valuesFromCreateBody(null)).toBeNull();
    expect(valuesFromCreateBody({ items: 'no' })).toBeNull();
  });

  it('knows when a form holds anything worth keeping', () => {
    expect(hasContent(EMPTY_FORM)).toBe(false);
    expect(hasContent({ ...EMPTY_FORM, supplierBusinessName: 'x' })).toBe(true);
    expect(hasContent({ ...EMPTY_FORM, totalPackages: 2 })).toBe(true);
    expect(hasContent({ ...EMPTY_FORM, items: [emptyItem()] })).toBe(true);
    expect(hasContent({ ...EMPTY_FORM, referenceValue: '   ' })).toBe(false);
  });

  it('starts a new item with the default unit and one of it', () => {
    expect(emptyItem()).toMatchObject({ unit: 'Each', quantity: 1, description: '', reason: '' });
    expect(emptyItem().key).not.toBe(emptyItem().key);
  });
});

describe('a refused create (422)', () => {
  it('puts the reference and supplier messages under their fields, and points at step 1', () => {
    const mapped = mapServerFields({
      reference_value: ['The reference value field is required.'],
      supplier_contact_person: ['The supplier contact person field is required.'],
    });
    expect(mapped.fields).toEqual({
      referenceValue: ['The reference value field is required.'],
      supplierContactPerson: ['The supplier contact person field is required.'],
    });
    expect(mapped.step).toBe(1);
  });

  it('turns an item message into a numbered line under the items, and points at step 2', () => {
    const mapped = mapServerFields({ 'items.1.quantity': ['The items.1.quantity must be at least 0.01.'] });
    expect(mapped.fields).toEqual({ items: ['Item 2: The quantity must be at least 0.01.'] });
    expect(mapped.step).toBe(2);
  });

  it('points at the earliest step when both have messages, and drops names the form does not show', () => {
    const mapped = mapServerFields({
      'items.0.reason': ['The items.0.reason field is required.'],
      total_packages: ['The total packages must be at least 1.'],
      something_else: ['Not shown.'],
    });
    expect(Object.keys(mapped.fields).sort()).toEqual(['items', 'totalPackages']);
    expect(mapped.step).toBe(1);
  });

  it('answers nothing for an error with no fields', () => {
    expect(mapServerFields(undefined)).toEqual({ fields: {}, step: null });
    expect(mapServerFields({})).toEqual({ fields: {}, step: null });
  });
});

describe('the length of a remark or a reason', () => {
  it('keeps text of 500 characters or less as it is, and cuts a longer one to 500', () => {
    expect(limitText('Wrong items')).toBe('Wrong items');
    expect(limitText('a'.repeat(500))).toHaveLength(500);
    expect(limitText('a'.repeat(501))).toBe('a'.repeat(500));
  });

  it('counts whole characters, so an emoji at the cut is never split in half', () => {
    const cut = limitText(`${'a'.repeat(499)}\u{1F600}\u{1F600}`);
    expect(Array.from(cut)).toHaveLength(500);
    expect(cut.endsWith('\u{1F600}')).toBe(true);
  });
});

describe('fixtures', () => {
  it('a test item is made up', () => {
    expect(JSON.stringify(item(1))).not.toMatch(/@(?!example\.test)/);
  });
});
