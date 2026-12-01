/**
 * Shapes and rules of the Gate pass module (wave B, section 3.2; the server side is
 * `docs/coraflow-native/api-v1/gate_pass.md` in the portal repo).
 *
 *   - what the server sends, as zod schemas with the small parsers ("mappers") the api file uses: a list row, the full pass,
 *     the two public form links, the unit list and the counts. A value the app does not know falls back to a safe word
 *     instead of failing a page; a row with no usable id is left out.
 *   - the new-pass form: `passFormSchema` holds the rules the server also enforces (every field required, at least one
 *     item, at most 50, quantity of at least 0.01), split in the three steps the screen walks, so a mistake is caught before
 *     a request is sent;
 *   - the request body: `buildCreateBody()` turns the form values into exactly the keys the server accepts;
 *   - the words of a refused create: `mapServerFields()` turns the server's `items.0.quantity` into a sentence for the item list.
 *
 * Signatures, form tokens and ID card numbers are never part of any answer, and no schema here names them.
 */
import { z } from 'zod';

// ---------------------------------------------------------------------------------------------------------
// Words and values
// ---------------------------------------------------------------------------------------------------------

export const REFERENCE_TYPES = ['PO Number', 'Reference Number'] as const;
export type ReferenceType = (typeof REFERENCE_TYPES)[number];

/** The words of the reference-type control, shorter than the server's values. */
export const REFERENCE_LABELS: Record<ReferenceType, string> = {
  'PO Number': 'PO number',
  'Reference Number': 'Reference number',
};

export const STATUSES = ['Pending Approval', 'Approved', 'Rejected', 'Completed'] as const;
export type PassStatus = (typeof STATUSES)[number];

/** The step a pass waits at, or `rejected`: the server's `stage` (the two receiver stages come after the three approvals). */
export const STAGES = ['purchasing', 'finance', 'security', 'receiver_pending', 'items_received_pending', 'completed', 'rejected'] as const;
export type PassStage = (typeof STAGES)[number];

/** The three approval steps a person can hold (`my_step`). */
export const APPROVAL_STEPS = ['purchasing', 'finance', 'security'] as const;
export type ApprovalStep = (typeof APPROVAL_STEPS)[number];

/** The most items one pass holds (the server's limit). */
export const MAX_ITEMS = 50;
/** The longest text the server takes for the short fields, and for a description or a reason. */
export const MAX_TEXT = 255;
export const MAX_LONG_TEXT = 2000;
/** The most packages and the largest quantity the server accepts. */
export const MAX_PACKAGES = 1_000_000;
export const MIN_QUANTITY = 0.01;
export const MAX_QUANTITY = 99_999_999.99;
/** The longest remark of an approval and the longest reason of a rejection. */
export const MAX_REMARKS = 500;

/**
 * The text cut to at most `max` characters, as the server counts them (whole characters, so an emoji is never split into half a
 * pair, which the server could not read). The workflow's reject sheet has no limit on its note; this keeps a long one from
 * being refused after the Undo window.
 */
export function limitText(text: string, max: number = MAX_REMARKS): string {
  const characters = Array.from(text);
  return characters.length <= max ? text : characters.slice(0, max).join('');
}

// ---------------------------------------------------------------------------------------------------------
// What the server sends
// ---------------------------------------------------------------------------------------------------------

const text = z.string().nullable().catch(null);
const flag = z.boolean().catch(false);

/** A row id. Ids start at 1, so a missing or empty id (which coerces to 0) fails and the row is left out. */
const rowId = z.coerce.number().int().positive();

const personSchema = z
  .object({
    id: z.coerce.number().int().positive().nullable().catch(null),
    staff_id: z.string().catch(''),
    name: z.string().catch(''),
    department: text,
    position: text,
    avatar_url: text,
  })
  .catch({ id: null, staff_id: '', name: '', department: null, position: null, avatar_url: null });
export type PassPerson = z.infer<typeof personSchema>;

const canSchema = z
  .object({ approve: flag, reject: flag })
  .catch({ approve: false, reject: false });

/** The stage the server named, or one worked out from the status when it named none that this app knows. */
export function resolveStage(stage: string, status: string): PassStage {
  if ((STAGES as readonly string[]).includes(stage)) return stage as PassStage;
  if (status === 'Rejected') return 'rejected';
  if (status === 'Completed') return 'completed';
  if (status === 'Approved') return 'receiver_pending';
  return 'purchasing';
}

const rowFields = {
  id: rowId,
  number: z.string().catch(''),
  date: text,
  reference: z
    .object({ type: z.string().catch(''), value: z.string().catch('') })
    .catch({ type: '', value: '' }),
  prepared_by: personSchema,
  supplier: z
    .object({ business_name: z.string().catch(''), contact: z.string().catch(''), contact_person: z.string().catch('') })
    .catch({ business_name: '', contact: '', contact_person: '' }),
  total_packages: z.coerce.number().int().nullable().catch(null),
  status: z.string().catch('Pending Approval'),
  stage: z.string().catch(''),
  rejection_reason: text,
  my_step: z.enum(APPROVAL_STEPS).nullable().catch(null),
  can: canSchema,
  created_at: text,
};

export const gatePassRowSchema = z
  .object({ ...rowFields, items_count: z.coerce.number().int().min(0).catch(0) })
  .transform((row) => ({ ...row, stage: resolveStage(row.stage, row.status) }));
export type GatePassRow = z.infer<typeof gatePassRowSchema>;

const itemSchema = z.object({
  id: z.coerce.number().int().catch(0),
  serial_number: text,
  description: z.string().catch(''),
  quantity: z.coerce.number().catch(0),
  unit: z.string().catch(''),
  reason: z.string().catch(''),
  estimated_return_date: text,
});
export type PassItem = z.infer<typeof itemSchema>;

const stepSchema = z.object({
  key: z.string().catch(''),
  label: z.string().catch(''),
  state: z.enum(['done', 'now', 'waiting', 'rejected']).catch('waiting'),
  by: text,
  at: text,
  remarks: text,
});
export type PassStep = z.infer<typeof stepSchema>;

const receiverSchema = z
  .object({ name: text, contact: text, submitted_at: text })
  .nullable()
  .catch(null);

const itemsReceivedSchema = z
  .object({ name: text, contact: text, date: text, submitted_at: text })
  .nullable()
  .catch(null);

export const gatePassSchema = z
  .object({
    ...rowFields,
    items: z.array(itemSchema).catch([]),
    steps: z.array(stepSchema).catch([]),
    receiver: receiverSchema,
    items_received: itemsReceivedSchema,
  })
  .transform((pass) => ({ ...pass, stage: resolveStage(pass.stage, pass.status) }));
export type GatePass = z.infer<typeof gatePassSchema>;

const formLinkSchema = z
  .object({ url: z.string().min(1), used: flag })
  .nullable()
  .catch(null);

export const qrLinksSchema = z.object({ receiver: formLinkSchema, items_received: formLinkSchema });
export type QrLinks = z.infer<typeof qrLinksSchema>;
export type FormLink = NonNullable<QrLinks['receiver']>;

export const countsSchema = z.object({ approvals_pending: z.coerce.number().int().min(0).catch(0) });

/** A list from the server: rows that cannot be read are left out instead of failing the whole page. */
function parseList<T>(schema: z.ZodType<T>, raw: unknown): T[] {
  if (!Array.isArray(raw)) return [];
  const items: T[] = [];
  for (const entry of raw) {
    const parsed = schema.safeParse(entry);
    if (parsed.success) items.push(parsed.data);
  }
  return items;
}

export function parseGatePassRows(raw: unknown): GatePassRow[] {
  return parseList(gatePassRowSchema, raw);
}

/** One pass in full. Throws when the answer has no usable id, which the screen shows as "Couldn't load". */
export function parseGatePass(raw: unknown): GatePass {
  return gatePassSchema.parse(raw);
}

export function parseQrLinks(raw: unknown): QrLinks {
  return qrLinksSchema.parse(raw ?? {});
}

/** `{approvals_pending}`; anything else is read as none waiting. */
export function parseApprovalsPending(raw: unknown): number {
  const parsed = countsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data.approvals_pending : 0;
}

/** The unit suggestions: text only, no empty entries, no repeats. */
export function parseUnits(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const units: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const unit = entry.trim();
    if (unit === '' || seen.has(unit.toLowerCase())) continue;
    seen.add(unit.toLowerCase());
    units.push(unit);
  }
  return units;
}

// ---------------------------------------------------------------------------------------------------------
// Quantities
// ---------------------------------------------------------------------------------------------------------

/**
 * The number in what was typed: "12", "1.5" and "1,5" (a comma as the decimal sign) are numbers; "", "abc" and "1.2.3" are
 * not. Spaces around it are ignored.
 */
export function parseQuantity(input: string): number | null {
  const textValue = input.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$|^\.\d+$/.test(textValue)) return null;
  const value = Number(textValue);
  return Number.isFinite(value) ? value : null;
}

/** A quantity as text for the field and the rows: no trailing zeros, at most two decimals ("2", "1.5", "0.25"). */
export function formatQuantity(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Math.round(value * 100) / 100);
}

/** True when the number has more than two decimals ("1.234"). */
export function hasTooManyDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) > 1e-8;
}

/** "2 Box", "1.5 Kg". */
export function quantityLabel(quantity: number, unit: string): string {
  return `${formatQuantity(quantity)} ${unit}`.trim();
}

// ---------------------------------------------------------------------------------------------------------
// The new-pass form
// ---------------------------------------------------------------------------------------------------------

/** One item as the form holds it. `key` only tells rows apart on screen and in the draft; it is never sent. */
export interface ItemValues {
  key: string;
  serialNumber: string;
  description: string;
  quantity: number;
  unit: string;
  reason: string;
  /** "YYYY-MM-DD", or "" for none. */
  estimatedReturnDate: string;
}

export interface PassFormValues {
  referenceType: ReferenceType;
  referenceValue: string;
  supplierBusinessName: string;
  supplierContact: string;
  supplierContactPerson: string;
  totalPackages: number;
  items: ItemValues[];
}

export const DEFAULT_UNIT = 'Each';

export const EMPTY_FORM: PassFormValues = {
  referenceType: 'PO Number',
  referenceValue: '',
  supplierBusinessName: '',
  supplierContact: '',
  supplierContactPerson: '',
  totalPackages: 1,
  items: [],
};

let itemCounter = 0;

/** A key for a new item row. */
export function newItemKey(): string {
  itemCounter += 1;
  return `item-${Date.now().toString(36)}-${itemCounter}`;
}

/** What a new item starts as: one of the default unit, nothing else filled in. */
export function emptyItem(): ItemValues {
  return { key: newItemKey(), serialNumber: '', description: '', quantity: 1, unit: DEFAULT_UNIT, reason: '', estimatedReturnDate: '' };
}

const required = (message: string, max: number = MAX_TEXT) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(max, `Use at most ${max} characters.`);

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * One item. The same rules as the server's `items.*`; the sheet shows each message under its field. Quantity is a number the
 * sheet has already parsed, so a typed "abc" is refused by the sheet before it gets here.
 */
export const itemFormSchema = z.object({
  key: z.string(),
  serialNumber: z.string().trim().max(MAX_TEXT, `Use at most ${MAX_TEXT} characters.`),
  description: required('Describe the item.', MAX_LONG_TEXT),
  quantity: z
    .number('Enter a quantity.')
    .min(MIN_QUANTITY, 'The quantity must be at least 0.01.')
    .max(MAX_QUANTITY, 'That quantity is too large.')
    .refine((value) => !hasTooManyDecimals(value), 'Use at most two decimal places.'),
  unit: required('Choose a unit.'),
  reason: required('Say why it leaves.', MAX_LONG_TEXT),
  estimatedReturnDate: z.string().refine((value) => value === '' || ISO_DAY.test(value), 'Choose a valid date.'),
});

/** Step 1: the reference and the supplier. */
export const referenceStepSchema = z.object({
  referenceType: z.enum(REFERENCE_TYPES),
  referenceValue: required('Enter the reference.'),
  supplierBusinessName: required('Enter the supplier.'),
  supplierContact: required('Enter a phone number or e-mail for the supplier.'),
  supplierContactPerson: required('Enter the contact person.'),
  totalPackages: z
    .number('Enter the number of packages.')
    .int('Use a whole number of packages.')
    .min(1, 'There is at least one package.')
    .max(MAX_PACKAGES, 'That is too many packages.'),
});

/** Step 2: the items. */
export const itemsStepSchema = z.object({
  items: z
    .array(itemFormSchema)
    .min(1, 'Add at least one item.')
    .max(MAX_ITEMS, `A gate pass holds at most ${MAX_ITEMS} items.`),
});

/** The whole form: steps 1 and 2 together. Step 3 only reviews. */
export const passFormSchema = referenceStepSchema.extend(itemsStepSchema.shape);
export type PassFormInput = z.input<typeof passFormSchema>;

/** The form fields each step owns, to check one step before going on. */
export const STEP_FIELDS = {
  1: ['referenceType', 'referenceValue', 'supplierBusinessName', 'supplierContact', 'supplierContactPerson', 'totalPackages'],
  2: ['items'],
  3: [],
} as const;

export type StepNumber = 1 | 2 | 3;
export const STEP_TITLES: Record<StepNumber, string> = { 1: 'Reference and supplier', 2: 'Items', 3: 'Review' };

/** The body of `POST /gate-passes`: the keys of the server's rules, trimmed, with an empty optional left out. */
export interface CreateBody {
  reference_type: ReferenceType;
  reference_value: string;
  supplier_business_name: string;
  supplier_contact: string;
  supplier_contact_person: string;
  total_packages: number;
  items: {
    serial_number?: string;
    item_description: string;
    quantity: number;
    unit: string;
    reason: string;
    estimated_return_date?: string;
  }[];
}

export function buildCreateBody(values: PassFormValues): CreateBody {
  return {
    reference_type: values.referenceType,
    reference_value: values.referenceValue.trim(),
    supplier_business_name: values.supplierBusinessName.trim(),
    supplier_contact: values.supplierContact.trim(),
    supplier_contact_person: values.supplierContactPerson.trim(),
    total_packages: values.totalPackages,
    items: values.items.map((item) => ({
      ...(item.serialNumber.trim() === '' ? {} : { serial_number: item.serialNumber.trim() }),
      item_description: item.description.trim(),
      quantity: item.quantity,
      unit: item.unit.trim(),
      reason: item.reason.trim(),
      ...(item.estimatedReturnDate === '' ? {} : { estimated_return_date: item.estimatedReturnDate }),
    })),
  };
}

/** The form values a request body came from: the way back for a create the server refused. Unknown shapes give null. */
export function valuesFromCreateBody(body: unknown): PassFormValues | null {
  if (typeof body !== 'object' || body === null) return null;
  const record = body as Record<string, unknown>;
  const str = (value: unknown) => (typeof value === 'string' ? value : '');
  if (!Array.isArray(record.items)) return null;
  const referenceType = (REFERENCE_TYPES as readonly unknown[]).includes(record.reference_type)
    ? (record.reference_type as ReferenceType)
    : 'PO Number';
  const items: ItemValues[] = [];
  for (const entry of record.items) {
    if (typeof entry !== 'object' || entry === null) continue;
    const item = entry as Record<string, unknown>;
    items.push({
      key: newItemKey(),
      serialNumber: str(item.serial_number),
      description: str(item.item_description),
      quantity: typeof item.quantity === 'number' ? item.quantity : 1,
      unit: str(item.unit) || DEFAULT_UNIT,
      reason: str(item.reason),
      estimatedReturnDate: str(item.estimated_return_date),
    });
  }
  return {
    referenceType,
    referenceValue: str(record.reference_value),
    supplierBusinessName: str(record.supplier_business_name),
    supplierContact: str(record.supplier_contact),
    supplierContactPerson: str(record.supplier_contact_person),
    totalPackages: typeof record.total_packages === 'number' && record.total_packages >= 1 ? Math.floor(record.total_packages) : 1,
    items,
  };
}

/** True when the form holds something worth keeping as a draft: any text, a changed count, or an item. */
export function hasContent(values: PassFormValues): boolean {
  return (
    values.referenceValue.trim() !== '' ||
    values.supplierBusinessName.trim() !== '' ||
    values.supplierContact.trim() !== '' ||
    values.supplierContactPerson.trim() !== '' ||
    values.totalPackages !== EMPTY_FORM.totalPackages ||
    values.referenceType !== EMPTY_FORM.referenceType ||
    values.items.length > 0
  );
}

// ---------------------------------------------------------------------------------------------------------
// A refused create
// ---------------------------------------------------------------------------------------------------------

/** Server field name to form field name. */
export const FIELD_MAP: Readonly<Record<string, string>> = {
  reference_type: 'referenceType',
  reference_value: 'referenceValue',
  supplier_business_name: 'supplierBusinessName',
  supplier_contact: 'supplierContact',
  supplier_contact_person: 'supplierContactPerson',
  total_packages: 'totalPackages',
  items: 'items',
};

const ITEM_FIELD_WORDS: Record<string, string> = {
  serial_number: 'serial number',
  item_description: 'description',
  quantity: 'quantity',
  unit: 'unit',
  reason: 'reason',
  estimated_return_date: 'return date',
};

/** The form fields `applyFieldErrors` may place a message under. */
export const FORM_FIELD_NAMES = Object.values(FIELD_MAP);

export interface MappedFields {
  /** Form field name to the server's messages. An item's message is put under `items` ("Item 2: ..."). */
  fields: Record<string, string[]>;
  /** The earliest step with a message: 1 for the reference and the supplier, 2 for the items. Null when nothing was placed. */
  step: StepNumber | null;
}

/**
 * Turns the `fields` of a 422 into the form's field names. The server names an item's field `items.0.quantity`; the form
 * shows one list, so those become one line each under `items`, numbered as the person sees them ("Item 1: ..."), and the
 * raw path in the server's sentence is replaced by the field's word. Names that the form does not show are left out.
 */
export function mapServerFields(fields: Record<string, readonly string[] | string | undefined> | null | undefined): MappedFields {
  const mapped: Record<string, string[]> = {};
  let step: StepNumber | null = null;
  const note = (name: string, message: string, at: StepNumber) => {
    (mapped[name] ??= []).push(message);
    if (step === null || at < step) step = at;
  };
  for (const [serverName, value] of Object.entries(fields ?? {})) {
    const messages = (Array.isArray(value) ? value : [value]).filter((line): line is string => typeof line === 'string' && line.trim() !== '');
    if (messages.length === 0) continue;
    const itemMatch = /^items\.(\d+)\.(.+)$/.exec(serverName);
    if (itemMatch) {
      const number = Number(itemMatch[1]) + 1;
      const word = ITEM_FIELD_WORDS[itemMatch[2]] ?? itemMatch[2].replace(/_/g, ' ');
      for (const message of messages) note('items', `Item ${number}: ${message.split(serverName).join(word)}`, 2);
      continue;
    }
    const name = FIELD_MAP[serverName];
    if (name === undefined) continue;
    for (const message of messages) note(name, message, name === 'items' ? 2 : 1);
  }
  return { fields: mapped, step };
}
