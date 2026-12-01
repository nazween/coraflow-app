import React, { useState } from 'react';
import { View } from 'react-native';

import { DateField } from '@/features/datetime';
import { Button, Field, Sheet, Stepper, TextArea, useTheme, type SheetProps } from '@/ui';

import {
  DEFAULT_UNIT,
  MAX_LONG_TEXT,
  MAX_QUANTITY,
  MAX_TEXT,
  MIN_QUANTITY,
  emptyItem,
  formatQuantity,
  itemFormSchema,
  parseQuantity,
  type ItemValues,
} from '../schemas';
import { UnitPicker } from './UnitPicker';

type OpenerRef = NonNullable<SheetProps['opener']>;

export const NOT_A_NUMBER_MESSAGE = 'Enter a number, like 2 or 1.5.';

/** What the sheet keeps while it is open: the item's fields as text, and a message for each one that is wrong. */
export interface Entry {
  serialNumber: string;
  description: string;
  quantityText: string;
  unit: string;
  reason: string;
  estimatedReturnDate: string;
}

export type ItemErrors = Partial<Record<keyof Entry, string>>;

function entryOf(item: ItemValues): Entry {
  return {
    serialNumber: item.serialNumber,
    description: item.description,
    quantityText: formatQuantity(item.quantity),
    unit: item.unit,
    reason: item.reason,
    estimatedReturnDate: item.estimatedReturnDate,
  };
}

const ENTRY_FIELDS: readonly string[] = ['serialNumber', 'description', 'unit', 'reason', 'estimatedReturnDate'];

/**
 * Checks one item against the same rules as the server's `items.*`. Answers the item, or a message for each field that is wrong
 * (the first message of a field). A typed quantity that is not a number is its own message, so "abc" is not told "Enter a
 * quantity".
 */
export function validateItem(key: string, entry: Entry): { item: ItemValues } | { errors: ItemErrors } {
  const quantity = parseQuantity(entry.quantityText);
  const candidate = {
    key,
    serialNumber: entry.serialNumber,
    description: entry.description,
    quantity: quantity ?? undefined,
    unit: entry.unit,
    reason: entry.reason,
    estimatedReturnDate: entry.estimatedReturnDate,
  };
  const parsed = itemFormSchema.safeParse(candidate);
  if (parsed.success) {
    return {
      item: {
        key,
        serialNumber: parsed.data.serialNumber,
        description: parsed.data.description,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        reason: parsed.data.reason,
        estimatedReturnDate: parsed.data.estimatedReturnDate,
      },
    };
  }
  const errors: ItemErrors = {};
  for (const issue of parsed.error.issues) {
    const name = issue.path[0];
    if (typeof name !== 'string') continue;
    const field = name === 'quantity' ? 'quantityText' : ENTRY_FIELDS.includes(name) ? (name as keyof Entry) : null;
    if (field !== null && errors[field] === undefined) errors[field] = issue.message;
  }
  if (quantity === null && entry.quantityText.trim() !== '') errors.quantityText = NOT_A_NUMBER_MESSAGE;
  return { errors };
}

export interface ItemSheetProps {
  visible: boolean;
  /** The item being changed, or null for a new one. */
  item: ItemValues | null;
  onClose: () => void;
  /** The item is valid and the person pressed Save. The owner puts it in the list and closes the sheet. */
  onSave: (item: ItemValues) => void;
  /** The control that opened the sheet: screen reader focus goes back to it when the sheet closes. */
  opener?: OpenerRef;
}

/**
 * Where one item of the pass is typed: the description, the quantity (typed, with decimals, or stepped by one), the unit, an
 * optional serial number, why it leaves and an optional day it is expected back. It is a sheet (the form behind it keeps its
 * place) and checks the item when Save is pressed; each message sits under its field. It starts empty each time it opens (or
 * with the item being changed).
 *
 * The choices are kept here, in the owner of the sheet, and drawn by the sheet host.
 */
export function ItemSheet({ visible, item, onClose, onSave, opener }: ItemSheetProps) {
  const { space } = useTheme();
  const [key, setKey] = useState(() => item?.key ?? emptyItem().key);
  const [entry, setEntry] = useState<Entry>(() => entryOf(item ?? emptyItem()));
  const [errors, setErrors] = useState<ItemErrors>({});

  // A sheet that opens again starts from its item (or empty): what was typed for the last one must not carry over. (State
  // adjusted while rendering, React's way to reset state when a value changes.)
  const [wasVisible, setWasVisible] = useState(visible);
  if (visible !== wasVisible) {
    setWasVisible(visible);
    if (visible) {
      const start = item ?? emptyItem();
      setKey(start.key);
      setEntry(entryOf(start));
      setErrors({});
    }
  }

  const change = <K extends keyof Entry>(field: K, value: Entry[K]) => {
    setEntry((current) => ({ ...current, [field]: value }));
    setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
  };

  const quantity = parseQuantity(entry.quantityText);
  const save = () => {
    const result = validateItem(key, entry);
    if ('errors' in result) {
      setErrors(result.errors);
      return;
    }
    onSave(result.item);
  };

  const editing = item !== null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={editing ? 'Change item' : 'Add item'}
      subtitle="Say what leaves, how many, and why."
      detents={['large']}
      opener={opener}
    >
      <View testID="gate-pass-item-sheet" style={{ gap: space.md, paddingBottom: space.md }}>
        <TextArea
          testID="gate-pass-item-description"
          label="Description"
          placeholder="For example, Cable drum"
          value={entry.description}
          onChange={(text) => change('description', text)}
          error={errors.description}
          maxLength={MAX_LONG_TEXT}
          minHeight={64}
        />

        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
          <Field
            testID="gate-pass-item-quantity"
            label="Quantity"
            style={{ flex: 1 }}
            value={entry.quantityText}
            onChange={(text) => change('quantityText', text)}
            error={errors.quantityText}
            keyboardType="decimal-pad"
            inputMode="decimal"
            maxLength={String(MAX_QUANTITY).length}
            hint={`At least ${MIN_QUANTITY}`}
          />
          <View style={{ paddingTop: space.xl + space.xs }}>
            <Stepper
              testID="gate-pass-item-stepper"
              label="quantity"
              value={quantity ?? 0}
              min={MIN_QUANTITY}
              max={MAX_QUANTITY}
              onChange={(next) => change('quantityText', formatQuantity(next))}
            />
          </View>
        </View>

        <UnitPicker value={entry.unit || DEFAULT_UNIT} onChange={(unit) => change('unit', unit)} error={errors.unit} />

        <Field
          testID="gate-pass-item-serial"
          label="Serial number (optional)"
          value={entry.serialNumber}
          onChange={(text) => change('serialNumber', text)}
          error={errors.serialNumber}
          maxLength={MAX_TEXT}
          autoCapitalize="characters"
          autoCorrect={false}
        />

        <TextArea
          testID="gate-pass-item-reason"
          label="Reason"
          placeholder="For example, Needs repair at the supplier"
          value={entry.reason}
          onChange={(text) => change('reason', text)}
          error={errors.reason}
          maxLength={MAX_LONG_TEXT}
          minHeight={64}
        />

        <DateField
          testID="gate-pass-item-return"
          label="Estimated return date (optional)"
          value={entry.estimatedReturnDate}
          onChange={(day) => change('estimatedReturnDate', day)}
          error={errors.estimatedReturnDate}
          clearable
          placeholder="No return date"
          title="Estimated return date"
        />

        <Button testID="gate-pass-item-save" label={editing ? 'Save item' : 'Add item'} icon="check" block onPress={save} />
      </View>
    </Sheet>
  );
}
