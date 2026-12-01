import React, { useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import Animated, { FadeIn, FadeOut, ReduceMotion } from 'react-native-reanimated';

import { isApiError } from '@/lib/api';
import { requireOnline } from '@/lib/net';
import {
  Banner,
  Button,
  Card,
  ChipGroup,
  Field,
  Icon,
  Row,
  Sheet,
  Switch,
  Text,
  haptic,
  toast,
  useSheet,
  useTheme,
  type SheetProps,
} from '@/ui';
import { duration } from '@/ui/theme';

import { saveLimit } from '../api';
import { LIMIT_ALERT_HELPER, LIMIT_SAVED, LIMIT_SHEET_SUBTITLE, LIMIT_SHEET_TITLE, METHOD_HINT, METHOD_OPTIONS } from '../copy';
import { applyLimit } from '../hooks';
import { HOME_SUMMARY_KEY, currentKey } from '../keys';
import { amountText, parseAmount } from '../ledgerMath';
import { isNotifyMethod } from '../schemas';
import type { LedgerLimit, LimitBody, NotifyMethod } from '../types';
import { ShakeView } from './ShakeView';

type OpenerRef = NonNullable<SheetProps['opener']>;

/** What the sheet starts from: the person's limit as the ledger last said it. */
export type LimitStart = Pick<LedgerLimit, 'enabled' | 'limit'> & { methods?: NotifyMethod[] };

export interface LimitSheetProps {
  visible: boolean;
  onClose: () => void;
  current: LimitStart;
  /** The control that opened the sheet: screen reader focus goes back to it when it closes. */
  opener?: OpenerRef;
  testID?: string;
}

/**
 * The limit sheet (CL-02, ADDITIONS.md 6.3): an "Alert me" switch, the amount, and the ways to be reached (WhatsApp, Email chips). It
 * is a Sheet with the fit detent. Saving with the switch on and no amount, or no way to be reached, marks the field and shakes the
 * row with the error haptic; a good save sends PUT /city-ledger/settings, closes the sheet, moves the gauge, and shows "Limit saved".
 * Online only: offline, the press says "Needs a connection" and nothing is sent.
 */
export function LimitSheet({ visible, onClose, current, opener, testID = 'ledger-limit' }: LimitSheetProps) {
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={LIMIT_SHEET_TITLE}
      subtitle={LIMIT_SHEET_SUBTITLE}
      detents={['fit']}
      opener={opener}
    >
      <LimitForm current={current} testID={testID} />
    </Sheet>
  );
}

const FOLD = FadeIn.duration(duration.standard).reduceMotion(ReduceMotion.Never);
const UNFOLD = FadeOut.duration(duration.fade).reduceMotion(ReduceMotion.Never);

/** The body of the sheet. It is mounted when the sheet opens and goes away when it closes, so its state always starts from `current`. */
function LimitForm({ current, testID }: { current: LimitStart; testID: string }) {
  const { space, color } = useTheme();
  const sheet = useSheet();
  const client = useQueryClient();

  const [enabled, setEnabled] = useState(current.enabled);
  const [text, setText] = useState(current.limit > 0 ? amountText(current.limit) : '');
  const [methods, setMethods] = useState<NotifyMethod[]>(current.methods ?? []);
  const [amountError, setAmountError] = useState<string | undefined>(undefined);
  const [methodError, setMethodError] = useState(false);
  const [amountShake, setAmountShake] = useState(0);
  const [methodShake, setMethodShake] = useState(0);
  const [banner, setBanner] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const send = async (body: LimitBody) => {
    setSaving(true);
    setBanner(null);
    try {
      const stored = await saveLimit(body);
      applyLimit(client, stored);
      // The notice that the save causes refreshes everything too; these two make the numbers true at once.
      void client.invalidateQueries({ queryKey: currentKey(), refetchType: 'active' });
      void client.invalidateQueries({ queryKey: HOME_SUMMARY_KEY, refetchType: 'active' });
      void haptic('success');
      toast({ message: LIMIT_SAVED, tone: 'success' });
      sheet.dismiss();
    } catch (error) {
      void haptic('error');
      if (isApiError(error)) {
        const amountMessage = error.fieldError('limit');
        const methodMessage = error.fieldError('notify_methods') ?? error.fieldError('notify_methods.0');
        if (amountMessage) setAmountError(amountMessage);
        if (methodMessage) setMethodError(true);
        setBanner(error.message);
      } else {
        setBanner("Couldn't save your limit. Check your connection and try again.");
      }
    } finally {
      setSaving(false);
    }
  };

  const submit = () => {
    if (saving) return;
    if (!enabled) {
      setAmountError(undefined);
      setMethodError(false);
      requireOnline(() => void send({ notify_enabled: false, limit: null, notify_methods: [] }), { toast });
      return;
    }

    const parsed = parseAmount(text);
    const noMethod = methods.length === 0;
    setAmountError(parsed.ok ? undefined : parsed.message);
    setMethodError(noMethod);
    if (!parsed.ok || noMethod) {
      void haptic('error');
      if (!parsed.ok) setAmountShake((n) => n + 1);
      if (noMethod) setMethodShake((n) => n + 1);
      return;
    }
    requireOnline(
      () => void send({ notify_enabled: true, limit: parsed.value, notify_methods: methods.filter(isNotifyMethod) }),
      { toast },
    );
  };

  return (
    <View testID={testID} style={{ gap: space.md, paddingBottom: space.md }}>
      <Card>
        <Row
          testID={`${testID}-alert-row`}
          title="Alert me"
          subtitle={LIMIT_ALERT_HELPER}
          chevron={false}
          trailing={
            <Switch
              testID={`${testID}-alert`}
              value={enabled}
              onChange={setEnabled}
              accessibilityLabel="Alert me"
              disabled={saving}
            />
          }
        />
      </Card>

      {enabled ? (
        <Animated.View entering={FOLD} exiting={UNFOLD} testID={`${testID}-fields`} style={{ gap: space.sm }}>
          <ShakeView token={amountShake} testID={`${testID}-amount-row`}>
            <Field
              testID={`${testID}-amount`}
              label="Limit per period"
              prefix="$"
              value={text}
              onChange={(next) => {
                setText(next);
                if (amountError) setAmountError(undefined);
              }}
              keyboardType="decimal-pad"
              inputMode="decimal"
              returnKeyType="done"
              error={amountError}
              hint="The most you want to spend between the 21st and the 20th."
              disabled={saving}
            />
          </ShakeView>

          <Text
            role="caption"
            tone="muted"
            accessibilityRole="header"
            style={{ textTransform: 'uppercase', letterSpacing: 0.65, marginStart: space.xs }}
          >
            Tell me by
          </Text>
          <ShakeView token={methodShake} testID={`${testID}-methods-row`}>
            <ChipGroup
              testID={`${testID}-methods`}
              multiple
              accessibilityLabel="Tell me by"
              options={METHOD_OPTIONS}
              value={methods}
              disabled={saving}
              onChange={(next) => {
                setMethods(next.filter(isNotifyMethod));
                if (methodError && next.length > 0) setMethodError(false);
              }}
            />
          </ShakeView>
          {methods.length === 0 ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID={`${testID}-method-hint`}>
              {methodError ? <Icon name="alert" size={16} color={color.danger} /> : null}
              <Text
                role="caption"
                tone={methodError ? 'danger' : 'muted'}
                accessibilityLiveRegion={methodError ? 'polite' : undefined}
                style={{ flexShrink: 1 }}
              >
                {METHOD_HINT}
              </Text>
            </View>
          ) : null}
        </Animated.View>
      ) : null}

      {banner ? <Banner tone="danger" title="We couldn't save your limit" message={banner} testID={`${testID}-error`} /> : null}

      <Button
        testID={`${testID}-save`}
        label="Save limit"
        block
        loading={saving}
        loadingLabel="Saving"
        onPress={submit}
      />
    </View>
  );
}
