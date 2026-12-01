import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { FloatingActionBar } from '../FloatingActionBar';

describe.each(SCHEMES)('FloatingActionBar in %s', (scheme, colors) => {
  it('is a glass bar 12 pt in from the sides and 28 pt above the bottom, with two actions', async () => {
    await renderThemed(
      <FloatingActionBar
        secondary={{ label: 'Reject', onPress: jest.fn() }}
        primary={{ label: 'Approve', onPress: jest.fn() }}
      />,
      { scheme },
    );
    const bar = screen.getByTestId('floating-action-bar');
    expect(flat(bar.props.style)).toMatchObject({ position: 'absolute', left: 12, right: 12, bottom: 28, borderRadius: 36 });
    expect(bar.props.accessibilityRole).toBe('toolbar');
    expect(screen.getByRole('button', { name: 'Reject' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeTruthy();
  });

  it('makes the main action a coral Button with black ink, and the other a secondary one', async () => {
    await renderThemed(
      <FloatingActionBar
        secondary={{ label: 'Back', onPress: jest.fn() }}
        primary={{ label: 'Approve', onPress: jest.fn() }}
      />,
      { scheme },
    );
    const primary = flat(screen.getByTestId('floating-action-bar-primary').props.style);
    expect(primary.backgroundColor).toBe(colors.coral);
    expect(flat(screen.getByText('Approve').props.style).color).toBe('#000000');
    const secondary = flat(screen.getByTestId('floating-action-bar-secondary').props.style);
    expect(secondary.backgroundColor).toBe(colors.card);
  });

  it('makes both actions at least 44 pt high, and the main one wider', async () => {
    await renderThemed(
      <FloatingActionBar secondary={{ label: 'Back', onPress: jest.fn() }} primary={{ label: 'Next', onPress: jest.fn() }} />,
      { scheme },
    );
    expect(flat(screen.getByTestId('floating-action-bar-primary').props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(flat(screen.getByTestId('floating-action-bar-secondary').props.style).minHeight).toBeGreaterThanOrEqual(44);
    expect(flat(screen.getByTestId('floating-action-bar-primary-slot').props.style).flex).toBe(1.45);
    expect(flat(screen.getByTestId('floating-action-bar-secondary-slot').props.style).flex).toBe(1);
  });

  it('calls the action that is pressed', async () => {
    const reject = jest.fn();
    const approve = jest.fn();
    await renderThemed(
      <FloatingActionBar secondary={{ label: 'Reject', onPress: reject }} primary={{ label: 'Approve', onPress: approve }} />,
      { scheme },
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
    expect(approve).toHaveBeenCalledTimes(1);
    expect(reject).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Reject' }));
    expect(reject).toHaveBeenCalledTimes(1);
  });

  it('passes loading, disabled, icon and variant through to the Button', async () => {
    const onPress = jest.fn();
    await renderThemed(
      <FloatingActionBar
        secondary={{ label: 'Reject', variant: 'danger', icon: 'x', onPress }}
        primary={{ label: 'Approve', loading: true, loadingLabel: 'Approving', onPress }}
      />,
      { scheme },
    );
    expect(screen.getByRole('button', { name: 'Approving' }).props.accessibilityState).toMatchObject({ busy: true });
    expect(flat(screen.getByTestId('floating-action-bar-secondary').props.style).backgroundColor).toBe(colors.danger);
    expect(screen.getByTestId('icon-x', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Approving' }));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('disables an action', async () => {
    const onPress = jest.fn();
    await renderThemed(<FloatingActionBar primary={{ label: 'Save', disabled: true, onPress }} />, { scheme });
    const button = screen.getByRole('button', { name: 'Save' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('works with one action', async () => {
    await renderThemed(<FloatingActionBar primary={{ label: 'Publish', onPress: jest.fn() }} />, { scheme });
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.queryByTestId('floating-action-bar-secondary')).toBeNull();
  });

  it('can be placed higher, or anywhere, by the screen', async () => {
    await renderThemed(<FloatingActionBar primary={{ label: 'Go', onPress: jest.fn() }} bottom={96} style={{ zIndex: 50 }} />, { scheme });
    expect(flat(screen.getByTestId('floating-action-bar').props.style)).toMatchObject({ bottom: 96, zIndex: 50 });
  });
});
