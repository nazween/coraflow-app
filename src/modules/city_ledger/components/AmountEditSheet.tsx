import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { isApiError } from '@/lib/api';
import { money } from '@/lib/format';
import { requireOnline } from '@/lib/net';
import { Banner, Button, Field, Sheet, Text, confirm, haptic, toast, useSheet, useTheme, type SheetProps } from '@/ui';

import { updateAmount } from '../api';
import { applyAmountChange, invalidateAfterAmountChange } from '../hooks';
import { amountText, outletName, parseAmount, timeAndCheck } from '../ledgerMath';
import type { LedgerTransaction } from '../types';
import { ShakeView } from './ShakeView';

type OpenerRef = NonNullable<SheetProps['opener']>;

export interface AmountEditSheetProps {
  visible: boolean;
  onClose: () => void;
  /** The charge being edited. The sheet draws nothing without one. */
  transaction: LedgerTransaction | null;
  /** Whose charge it is: the staff code the page was opened with, and a name to put in the confirmation (or the code). */
  staffId: string;
  staffName: string;
  /** The period of the page, "YYYY-MM": the cached page whose totals are updated from the answer. */
  month: string;
  opener?: OpenerRef;
  testID?: string;
}

/**
 * The amount edit sheet (CL-07): one field with the charge's amount, and Save. Saving asks first ("Change this amount?"), then sends
 * PATCH /admin/city-ledger/transactions/{id}. Online only: offline, the press says "Needs a connection" and asks nothing. The server
 * recomputes the person's totals; the page takes the new charge and the new total from the answer.
 */
export function AmountEditSheet({ visible, onClose, transaction, staffId, staffName, month, opener, testID = 'ledger-edit' }: AmountEditSheetProps) {
  if (!transaction) return null;
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Edit amount"
      subtitle={[outletName(transaction), timeAndCheck(transaction)].filter((part) => part !== '').join(' · ')}
      detents={['fit']}
      opener={opener}
    >
      <EditForm transaction={transaction} staffId={staffId} staffName={staffName} month={month} testID={testID} />
    </Sheet>
  );
}

interface EditFormProps {
  transaction: LedgerTransaction;
  staffId: string;
  staffName: string;
  month: string;
  testID: string;
}

function EditForm({ transaction, staffId, staffName, month, testID }: EditFormProps) {
  const { space } = useTheme();
  const sheet = useSheet();
  const client = useQueryClient();
  const [text, setText] = useState(amountText(transaction.amount));
  const [serverError, setServerError] = useState<string | undefined>(undefined);
  const [banner, setBanner] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const [saving, setSaving] = useState(false);

  const parsed = parseAmount(text, { allowZero: true });
  const changed = parsed.ok && Math.round(parsed.value * 100) !== Math.round(transaction.amount * 100);
  const typedError = !parsed.ok && text.trim() !== '' ? parsed.message : undefined;
  const error = serverError ?? typedError;

  const send = async (amount: number) => {
    setSaving(true);
    setBanner(null);
    setServerError(undefined);
    try {
      const change = await updateAmount(transaction.id, amount);
      applyAmountChange(client, staffId, month, change);
      invalidateAfterAmountChange(client);
      void haptic('success');
      toast({ message: 'Amount changed', tone: 'success' });
      sheet.dismiss();
    } catch (failure) {
      void haptic('error');
      if (isApiError(failure)) {
        const message = failure.fieldError('amount');
        if (message) {
          setServerError(message);
          setShake((n) => n + 1);
        }
        setBanner(failure.message);
      } else {
        setBanner("Couldn't change the amount. Check your connection and try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    if (saving) return;
    if (!parsed.ok) {
      void haptic('error');
      setShake((n) => n + 1);
      return;
    }
    if (!changed) return;
    const next = parsed.value;
    requireOnline(
      () => {
        void (async () => {
          const yes = await confirm({
            title: 'Change this amount?',
            message: `${outletName(transaction)}: ${money(transaction.amount)} will become ${money(next)}. ${staffName}'s totals are recalculated.`,
            confirmLabel: 'Change amount',
          });
          if (yes) await send(next);
        })();
      },
      { toast },
    );
  };

  return (
    <View testID={testID} style={{ gap: space.md, paddingBottom: space.md }}>
      <ShakeView token={shake}>
        <Field
          testID={`${testID}-amount`}
          label="Amount"
          prefix="$"
          value={text}
          onChange={(next) => {
            setText(next);
            if (serverError) setServerError(undefined);
          }}
          keyboardType="decimal-pad"
          inputMode="decimal"
          returnKeyType="done"
          error={error}
          hint={`Now ${money(transaction.amount)}.`}
          disabled={saving}
        />
      </ShakeView>
      <Text role="caption" tone="muted">
        Only the amount changes. The person&apos;s totals for the period are recalculated.
      </Text>
      {banner ? <Banner tone="danger" title="We couldn't change the amount" message={banner} testID={`${testID}-error`} /> : null}
      <Button
        testID={`${testID}-save`}
        label="Save amount"
        block
        loading={saving}
        loadingLabel="Saving"
        disabled={!changed}
        onPress={submit}
      />
    </View>
  );
}
