/**
 * Gallery entries for the controls: one story per control, each with its own state so it can be tried in the dev
 * gallery (F-APP-11 lists every `stories` array and wraps each story in a ThemeProvider, so the same story shows in
 * light and dark). The demo texts are made up.
 */
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from '@/ui/primitives/Text';
import type { Story } from '@/ui/primitives/stories';
import { useTheme } from '@/ui/theme';

import { Checkbox } from './Checkbox';
import { CheckRow } from './CheckRow';
import { Chip } from './Chip';
import { ChipGroup } from './ChipGroup';
import { Field } from './Field';
import { GlassButton } from './GlassButton';
import { LinkButton } from './LinkButton';
import { OTP_LENGTH, OtpBoxes } from './OtpBoxes';
import { PinDots } from './PinDots';
import { PinPad } from './PinPad';
import { SearchField } from './SearchField';
import { Segmented } from './Segmented';
import { Stepper } from './Stepper';
import { Switch } from './Switch';
import { TextArea } from './TextArea';
import type { CodeStatus } from './feedback';

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  const theme = useTheme();
  return (
    <View style={{ gap: theme.space.sm, marginBottom: theme.space.xl }}>
      <Text role="caption" tone="muted">
        {title}
      </Text>
      {children}
    </View>
  );
}

/** Coloured stripes behind the glass buttons, so the blur or the opaque fill can be seen. */
function Stage({ children }: { children: React.ReactNode }) {
  const theme = useTheme();
  const stripes = [theme.color.coral, theme.color.teal, theme.color.sky, theme.color.pink];
  return (
    <View style={styles.stage}>
      {stripes.map((colour, index) => (
        <View key={colour} style={[styles.stripe, { left: index * 70, backgroundColor: colour }]} />
      ))}
      <View style={styles.stageRow}>{children}</View>
    </View>
  );
}

function GlassButtonStory() {
  const [taps, setTaps] = useState(0);
  return (
    <Block title="Round and text forms on glass (a tap count is kept)">
      <Stage>
        <GlassButton icon="bell" accessibilityLabel="Notifications, 3 unread" badge={3} onPress={() => setTaps((n) => n + 1)} />
        <GlassButton icon="chev-l" accessibilityLabel="Back" onPress={() => setTaps((n) => n + 1)} />
        <GlassButton label="Mark all read" onPress={() => setTaps((n) => n + 1)} />
        <GlassButton label="Limit" disabled />
        <GlassButton icon="bell" accessibilityLabel="Notifications" disabled />
      </Stage>
      <Text role="caption" tone="muted">
        Taps: {taps}
      </Text>
    </Block>
  );
}

function LinkButtonStory() {
  return (
    <Block title="Links in sky ink, 17 pt and 15 pt, with an icon, disabled">
      <LinkButton label="Use password instead" />
      <LinkButton label="Not now" size="sm" />
      <LinkButton label="See it in Apps" size="sm" icon="chev-r" />
      <LinkButton label="Send a new code in 0:24" disabled />
    </Block>
  );
}

function FieldStory() {
  const [id, setId] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('Test Person');
  const idError = id.length > 0 && id.length < 4 ? 'Enter the 4 digits after TEST.' : undefined;
  return (
    <>
      <Block title="Prefix, hint and error (type fewer than four digits)">
        <Field
          label="Employee ID"
          prefix="TEST"
          value={id}
          onChange={(text) => setId(text.replace(/\D/g, '').slice(0, 4))}
          placeholder="0001"
          inputMode="numeric"
          hint="Digits only. A full ID looks like TEST0001."
          error={idError}
        />
      </Block>
      <Block title="Secure, with the reveal button">
        <Field label="Password" secure value={password} onChange={setPassword} placeholder="Password" />
      </Block>
      <Block title="Disabled">
        <Field label="Name" value={name} onChange={setName} disabled hint="Ask the office to change this." />
      </Block>
    </>
  );
}

function TextAreaStory() {
  const [note, setNote] = useState('');
  return (
    <Block title="Grows with the text, up to 200 pt, then scrolls">
      <TextArea label="Note (optional)" value={note} onChange={setNote} placeholder="For example, a date that works better." hint="Only your manager sees this." />
      <TextArea label="With an error" value="" onChange={() => {}} error="Tell us why you need it." />
    </Block>
  );
}

function SegmentedStory() {
  const [status, setStatus] = useState('pending');
  const [kind, setKind] = useState('test');
  return (
    <>
      <Block title="Three segments with a count">
        <Segmented
          accessibilityLabel="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'pending', label: 'Pending', count: 3 },
            { value: 'approved', label: 'Approved' },
            { value: 'rejected', label: 'Rejected', count: 12 },
          ]}
        />
      </Block>
      <Block title="Four segments">
        <Segmented
          accessibilityLabel="ID type"
          value={kind}
          onChange={setKind}
          options={[
            { value: 'test', label: 'TEST' },
            { value: 'demo', label: 'DEMO' },
            { value: 'ext', label: 'EXT' },
            { value: 'other', label: 'Other ID' },
          ]}
        />
      </Block>
      <Block title="Disabled">
        <Segmented accessibilityLabel="Period" value="a" onChange={() => {}} disabled options={[{ value: 'a', label: 'Month' }, { value: 'b', label: 'Week' }]} />
      </Block>
    </>
  );
}

function SwitchStory() {
  const [haptics, setHaptics] = useState(true);
  const [email, setEmail] = useState(false);
  return (
    <Block title="On and off marks, the knob on a soft spring, disabled">
      <View style={styles.row}>
        <Switch accessibilityLabel="Haptics" value={haptics} onChange={setHaptics} />
        <Text>Haptics {haptics ? 'on' : 'off'}</Text>
      </View>
      <View style={styles.row}>
        <Switch accessibilityLabel="Email me" value={email} onChange={setEmail} />
        <Text>Email me {email ? 'on' : 'off'}</Text>
      </View>
      <View style={styles.row}>
        <Switch accessibilityLabel="Locked on" value onChange={() => {}} disabled />
        <Text tone="muted">Disabled, on</Text>
      </View>
    </Block>
  );
}

const REASONS = [
  { value: 'staff', label: 'Short-staffed' },
  { value: 'roster', label: 'Clashes with roster' },
  { value: 'detail', label: 'Need more detail' },
  { value: 'other', label: 'Other' },
];

function ChipStory() {
  const [reason, setReason] = useState<string | null>(null);
  const [methods, setMethods] = useState<string[]>(['wa']);
  const [single, setSingle] = useState(false);
  return (
    <>
      <Block title="Pick one">
        <ChipGroup accessibilityLabel="Reason" options={REASONS} value={reason} onChange={setReason} />
      </Block>
      <Block title="Pick several, with icons">
        <ChipGroup
          multiple
          accessibilityLabel="Notify me by"
          options={[
            { value: 'wa', label: 'WhatsApp', icon: 'msg' },
            { value: 'email', label: 'Email', icon: 'mail' },
            { value: 'push', label: 'Push', icon: 'bell', disabled: true },
          ]}
          value={methods}
          onChange={setMethods}
        />
      </Block>
      <Block title="A single chip">
        <View style={styles.row}>
          <Chip label="Only mine" selected={single} onPress={() => setSingle((value) => !value)} />
          <Chip label="Disabled" selected={false} disabled />
        </View>
      </Block>
    </>
  );
}

const CHECKS = ['Bed made', 'Bathroom clean', 'Minibar restocked'];

function CheckboxStory() {
  const [checks, setChecks] = useState<boolean[]>([true, false, false]);
  const [terms, setTerms] = useState(false);
  return (
    <>
      <Block title="Check rows: the whole row is the touch target">
        {CHECKS.map((label, index) => (
          <CheckRow
            key={label}
            label={label}
            value={checks[index]}
            onChange={(next) => setChecks((current) => current.map((v, i) => (i === index ? next : v)))}
          />
        ))}
        <CheckRow label="Locked by the supervisor" value disabled onChange={() => {}} />
      </Block>
      <Block title="A box on its own">
        <View style={styles.row}>
          <Checkbox accessibilityLabel="Accept the terms" value={terms} onChange={setTerms} />
          <Text>{terms ? 'Accepted' : 'Not accepted'}</Text>
        </View>
      </Block>
    </>
  );
}

function StepperStory() {
  const [water, setWater] = useState(0);
  const [towels, setTowels] = useState(9);
  return (
    <Block title="Counts, limits and the pop">
      <View style={styles.row}>
        <Stepper label="Still water" value={water} onChange={setWater} max={9} />
        <Text>Still water</Text>
      </View>
      <View style={styles.row}>
        <Stepper label="Towels" value={towels} onChange={setTowels} max={9} />
        <Text>Towels (at the limit)</Text>
      </View>
      <View style={styles.row}>
        <Stepper label="Locked" value={2} onChange={() => {}} disabled />
        <Text tone="muted">Disabled</Text>
      </View>
    </Block>
  );
}

const APPS = ['Exit pass', 'Housekeeping', 'CoraAudit', 'WiFi', 'City ledger', 'Settings'];

function SearchFieldStory() {
  const [query, setQuery] = useState('');
  const matches = APPS.filter((name) => name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <Block title="Focus it: Cancel slides in; type: the clear button shows">
      <SearchField value={query} onChange={setQuery} placeholder="Search 6 apps" />
      <Text role="caption" tone="muted">
        {matches.length ? matches.join(', ') : 'No apps match.'}
      </Text>
    </Block>
  );
}

const STATUSES = ['idle', 'error', 'ok'] as const;

function PinPadStory() {
  const [pin, setPin] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const press = (digit: string) => {
    setStatus('idle');
    setPin((current) => (current.length < 6 ? current + digit : current));
  };
  return (
    <>
      <Block title="Type digits (haptic light), then try a result">
        <View style={styles.center}>
          <PinDots filled={pin.length} status={status} />
        </View>
        <View style={styles.center}>
          <PinPad onDigit={press} onDelete={() => setPin((current) => current.slice(0, -1))} onBiometric={() => setStatus('ok')} />
        </View>
      </Block>
      <Block title="Show a result on the dots">
        <View style={styles.row}>
          {STATUSES.map((value) => (
            <Chip
              key={value}
              label={value}
              selected={status === value}
              selectionRole="radio"
              onPress={() => {
                if (value === 'error') setPin('123456');
                if (value === 'idle') setPin('');
                setStatus(value);
              }}
            />
          ))}
        </View>
      </Block>
      <Block title="Disabled pad">
        <View style={styles.center}>
          <PinPad onDigit={() => {}} onDelete={() => {}} disabled />
        </View>
      </Block>
    </>
  );
}

function OtpBoxesStory() {
  const [code, setCode] = useState('');
  const [status, setStatus] = useState<CodeStatus>('idle');
  const [done, setDone] = useState('');
  return (
    <>
      <Block title="Type, paste or fill from a message: onComplete fires once with six digits">
        <OtpBoxes
          value={code}
          onChange={(next) => {
            setStatus('idle');
            setCode(next);
            if (next.length < OTP_LENGTH) setDone('');
          }}
          onComplete={(complete) => setDone(complete)}
          status={status}
        />
        <Text role="caption" tone="muted">
          {done ? `Complete: ${done}` : 'Not complete yet.'}
        </Text>
      </Block>
      <Block title="Show a result on the boxes">
        <View style={styles.row}>
          {STATUSES.map((value) => (
            <Chip key={value} label={value} selected={status === value} selectionRole="radio" onPress={() => setStatus(value)} />
          ))}
        </View>
      </Block>
      <Block title="Disabled (an expired code)">
        <OtpBoxes value="135790" onChange={() => {}} disabled />
      </Block>
    </>
  );
}

export const stories: Story[] = [
  { id: 'controls-glass-button', title: 'GlassButton', render: () => <GlassButtonStory /> },
  { id: 'controls-link-button', title: 'LinkButton', render: () => <LinkButtonStory /> },
  { id: 'controls-field', title: 'Field', render: () => <FieldStory /> },
  { id: 'controls-text-area', title: 'TextArea', render: () => <TextAreaStory /> },
  { id: 'controls-segmented', title: 'Segmented', render: () => <SegmentedStory /> },
  { id: 'controls-switch', title: 'Switch', render: () => <SwitchStory /> },
  { id: 'controls-chip', title: 'Chip and ChipGroup', render: () => <ChipStory /> },
  { id: 'controls-checkbox', title: 'Checkbox and CheckRow', render: () => <CheckboxStory /> },
  { id: 'controls-stepper', title: 'Stepper', render: () => <StepperStory /> },
  { id: 'controls-search-field', title: 'SearchField', render: () => <SearchFieldStory /> },
  { id: 'controls-pin-pad', title: 'PinPad and PinDots', render: () => <PinPadStory /> },
  { id: 'controls-otp-boxes', title: 'OtpBoxes', render: () => <OtpBoxesStory /> },
];

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  center: { alignItems: 'center', justifyContent: 'center' },
  stage: { height: 140, overflow: 'hidden', borderRadius: 18 },
  stripe: { position: 'absolute', top: 0, bottom: 0, width: 70 },
  stageRow: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, padding: 16 },
});
