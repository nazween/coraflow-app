import React, { createRef } from 'react';
import { View } from 'react-native';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';

import { iconInk } from '@/ui/display/testing';
import { Badge } from '@/ui/primitives/Badge';
import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';
import { contrastRatio } from '@/ui/theme';

import { Pill } from '@/ui/display/Pill';

import { Row } from '../Row';

describe.each(SCHEMES)('Row in %s', (scheme, colors) => {
  it('shows a title, a subtitle and a value in the mockup type', async () => {
    await renderThemed(<Row title="Passkeys" subtitle="This phone" value="1 of 3" />, { scheme });
    expect(flat(screen.getByText('Passkeys').props.style)).toMatchObject({ fontSize: 16, color: colors.text });
    expect(flat(screen.getByText('This phone').props.style)).toMatchObject({ fontSize: 13, color: colors.muted });
    expect(flat(screen.getByText('1 of 3').props.style)).toMatchObject({ fontSize: 15, color: colors.lagoon, fontVariant: ['tabular-nums'] });
  });

  it('is at least 58 pt high, with the mockup padding and gap, and has no fixed height', async () => {
    await renderThemed(<Row title="Passkeys" onPress={() => {}} />, { scheme });
    const style = flat(screen.getByTestId('row').props.style);
    expect(style).toMatchObject({
      minHeight: 58,
      paddingTop: 10,
      paddingBottom: 10,
      paddingStart: 16,
      paddingEnd: 14,
      gap: 12,
      flexDirection: 'row',
      alignItems: 'center',
    });
    expect(style.height).toBeUndefined();
  });

  it('grows with the text size: every text scales, none is cut off or limited to a number of lines', async () => {
    await renderThemed(<Row title="A very long title that has to wrap onto several lines" subtitle="And a subtitle that wraps too" value="Today" />, { scheme });
    for (const text of ['A very long title that has to wrap onto several lines', 'And a subtitle that wraps too', 'Today']) {
      const node = screen.getByText(text);
      expect(node.props.allowFontScaling).toBe(true);
      expect(node.props.maxFontSizeMultiplier).toBe(1.6);
      expect(node.props.numberOfLines).toBeUndefined();
    }
    expect(flat(screen.getByTestId('row').props.style).height).toBeUndefined();
  });

  describe('a row with onPress', () => {
    it('is a button, with its words as the name, and calls onPress', async () => {
      const onPress = jest.fn();
      await renderThemed(<Row title="Passkeys" subtitle="This phone" onPress={onPress} />, { scheme });
      const row = screen.getByRole('button', { name: /Passkeys/ });
      expect(row.props.accessibilityRole).toBe('button');
      await fireEvent.press(row);
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('works with a real press and release', async () => {
      const onPress = jest.fn();
      const user = userEvent.setup();
      await renderThemed(<Row title="Passkeys" onPress={onPress} />, { scheme });
      await user.press(screen.getByRole('button'));
      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('is a button when it only has a long press', async () => {
      const onLongPress = jest.fn();
      const user = userEvent.setup();
      await renderThemed(<Row title="Reorder me" onLongPress={onLongPress} />, { scheme });
      const row = screen.getByRole('button', { name: 'Reorder me' });
      await user.longPress(row);
      expect(onLongPress).toHaveBeenCalledTimes(1);
    });

    it('shows a chevron by default, in the chevron colour at 18 pt', async () => {
      await renderThemed(<Row title="Passkeys" onPress={() => {}} />, { scheme });
      expect(screen.getByTestId('icon-chev-r', { includeHiddenElements: true }).props).toMatchObject({ width: 18, height: 18 });
      expect(iconInk('chev-r')).toBe(colors.chevron.toUpperCase());
    });

    it('can leave the chevron out, for a row with a switch or a destructive row', async () => {
      await renderThemed(<Row title="Sign out" onPress={() => {}} chevron={false} />, { scheme });
      expect(screen.queryByTestId('icon-chev-r', { includeHiddenElements: true })).toBeNull();
    });

    it('turns grey while held and goes back on release, and does not shrink', async () => {
      await renderThemed(<Row title="Passkeys" onPress={() => {}} />, { scheme });
      const row = screen.getByRole('button');
      expect(flat(row.props.style).backgroundColor).toBeUndefined();
      await fireEvent(row, 'pressIn');
      expect(flat(screen.getByRole('button').props.style).backgroundColor).toBe(colors.pressed);
      await fireEvent(screen.getByRole('button'), 'pressOut');
      expect(flat(screen.getByRole('button').props.style).backgroundColor).toBeUndefined();
    });

    it('is dimmed and does nothing when disabled, and says so', async () => {
      const onPress = jest.fn();
      await renderThemed(<Row title="Reset my code" subtitle="Needs a connection" onPress={onPress} disabled />, { scheme });
      const row = screen.getByRole('button', { name: /Reset my code/ });
      expect(row.props.accessibilityState).toMatchObject({ disabled: true });
      expect(flat(row.props.style).opacity).toBe(0.5);
      await fireEvent.press(row);
      expect(onPress).not.toHaveBeenCalled();
    });

    it('lets a switch row name its own role and state', async () => {
      await renderThemed(
        <Row title="Face ID unlock" onPress={() => {}} chevron={false} accessibilityRole="switch" accessibilityState={{ checked: true }} />,
        { scheme },
      );
      const row = screen.getByRole('switch', { name: 'Face ID unlock' });
      expect(row.props.accessibilityState).toMatchObject({ checked: true });
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('takes an explicit label and hint', async () => {
      await renderThemed(<Row title="Pass" value="3" onPress={() => {}} accessibilityLabel="Exit passes, 3 waiting" accessibilityHint="Opens the list" />, { scheme });
      const row = screen.getByRole('button', { name: 'Exit passes, 3 waiting' });
      expect(row.props.accessibilityHint).toBe('Opens the list');
    });
  });

  describe('a row without onPress', () => {
    it('is plain content: no button role, no chevron', async () => {
      await renderThemed(<Row title="Nothing is waiting on you" subtitle="New approvals show up here." />, { scheme });
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.getByTestId('row').props.accessibilityRole).toBeUndefined();
      expect(screen.queryByTestId('icon-chev-r', { includeHiddenElements: true })).toBeNull();
    });

    it('reads its title, subtitle and value as one piece, and leaves the trailing control reachable', async () => {
      await renderThemed(<Row title="Passkeys" subtitle="This phone" value="1" trailing={<Pill icon="check" label="On" tone="teal" />} />, { scheme });
      const group = screen.getByText('Passkeys').parent!.parent!;
      expect(group.props.accessible).toBe(true);
      expect(screen.getByTestId('pill').props.accessible).toBe(true);
    });

    it('can still show a chevron when asked', async () => {
      await renderThemed(<Row title="Static" chevron />, { scheme });
      expect(screen.getByTestId('icon-chev-r', { includeHiddenElements: true })).toBeTruthy();
    });

    it('is dimmed when disabled, and says so to a screen reader', async () => {
      await renderThemed(<Row title="Static" disabled accessibilityState={{ selected: true }} />, { scheme });
      expect(flat(screen.getByTestId('row').props.style).opacity).toBe(0.5);
      const group = screen.getByText('Static').parent!.parent!;
      expect(group.props.accessibilityState).toEqual({ selected: true, disabled: true });
    });

    it('passes the caller state unchanged when it is not disabled', async () => {
      await renderThemed(<Row title="Static" accessibilityState={{ selected: true }} />, { scheme });
      expect(screen.getByText('Static').parent!.parent!.props.accessibilityState).toEqual({ selected: true });
    });
  });

  describe('its leading part', () => {
    it('is a 36 pt icon circle from `icon`, in the tone it is given (grey by default)', async () => {
      await renderThemed(<Row title="Exit" icon="exit" iconTone="sand" />, { scheme });
      expect(flat(screen.getByTestId('icon-circle', { includeHiddenElements: true }).props.style)).toMatchObject({ width: 36, backgroundColor: colors.sand });
      expect(iconInk('exit')).toBe(colors.coralInk.toUpperCase());
      await screen.unmount();
      await renderThemed(<Row title="Exit" icon="exit" />, { scheme });
      expect(flat(screen.getByTestId('icon-circle', { includeHiddenElements: true }).props.style).backgroundColor).toBe(colors.fill);
    });

    it('is whatever is passed as `leading`, which wins over `icon`', async () => {
      await renderThemed(<Row title="Exit" icon="exit" leading={<View testID="my-leading" />} />, { scheme });
      expect(screen.getByTestId('my-leading')).toBeTruthy();
      expect(screen.queryByTestId('icon-circle', { includeHiddenElements: true })).toBeNull();
    });

    it('is not there without either', async () => {
      await renderThemed(<Row title="Plain" />, { scheme });
      expect(screen.queryByTestId('icon-circle', { includeHiddenElements: true })).toBeNull();
    });
  });

  describe('its trailing part', () => {
    it('shows a pill and a badge before the chevron', async () => {
      await renderThemed(<Row title="PIN" onPress={() => {}} trailing={<Pill icon="check" label="On" tone="teal" />} />, { scheme });
      expect(screen.getByText('On')).toBeTruthy();
      expect(screen.getByTestId('icon-chev-r', { includeHiddenElements: true })).toBeTruthy();
      await screen.unmount();
      await renderThemed(<Row title="Needs you" onPress={() => {}} trailing={<Badge count={3} />} />, { scheme });
      expect(screen.getByText('3')).toBeTruthy();
    });
  });

  describe('a destructive row', () => {
    it('has a red title and presses to the card colour, which keeps its red at 4.5:1', async () => {
      await renderThemed(<Row title="Sign out" destructive onPress={() => {}} chevron={false} />, { scheme });
      expect(flat(screen.getByText('Sign out').props.style).color).toBe(colors.danger);
      await fireEvent(screen.getByRole('button'), 'pressIn');
      expect(flat(screen.getByRole('button').props.style).backgroundColor).toBe(colors.pressedCard);
      expect(contrastRatio(colors.danger, colors.pressedCard)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(colors.danger, colors.card)).toBeGreaterThanOrEqual(4.5);
    });
  });

  it('holds 4.5:1 for its three inks on the card and on the pressed grey', () => {
    for (const ink of [colors.text, colors.muted, colors.lagoon]) {
      expect(contrastRatio(ink, colors.card)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(ink, colors.pressed)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('passes its ref to the row, and takes a style and a test id', async () => {
    const ref = createRef<View>();
    await renderThemed(<Row ref={ref} title="Refs" onPress={() => {}} style={{ marginTop: 3 }} testID="mine" />, { scheme });
    expect(ref.current).not.toBeNull();
    expect(flat(screen.getByTestId('mine').props.style)).toMatchObject({ marginTop: 3, minHeight: 58 });
    await screen.unmount();
    const staticRef = createRef<View>();
    await renderThemed(<Row ref={staticRef} title="Refs" />, { scheme });
    expect(staticRef.current).not.toBeNull();
  });
});
