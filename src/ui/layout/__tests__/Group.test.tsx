import React from 'react';
import { Text } from 'react-native';
import { screen } from '@testing-library/react-native';

import { SCHEMES, flat, renderThemed } from '@/ui/primitives/testing';

import { Group } from '../Group';

describe.each(SCHEMES)('Group in %s', (scheme, colors) => {
  it('has the 16 pt side margins and 26 pt of space below', async () => {
    await renderThemed(
      <Group>
        <Text>Inside</Text>
      </Group>,
      { scheme },
    );
    expect(screen.getByText('Inside')).toBeTruthy();
    expect(flat(screen.getByTestId('group').props.style)).toMatchObject({ marginHorizontal: 16, marginBottom: 26 });
  });

  it('shows a small muted note under its content when it has a footer', async () => {
    await renderThemed(
      <Group footer="These come from HR records.">
        <Text>Inside</Text>
      </Group>,
      { scheme },
    );
    const note = screen.getByText('These come from HR records.');
    expect(flat(note.props.style)).toMatchObject({ color: colors.muted, fontSize: 13, marginTop: 8, marginHorizontal: 4 });
    expect(note.props.allowFontScaling).toBe(true);
  });

  it('has no note without a footer', async () => {
    await renderThemed(
      <Group>
        <Text>Inside</Text>
      </Group>,
      { scheme },
    );
    expect(screen.getByTestId('group').children).toHaveLength(1);
  });

  it('takes a style and passes other view props on', async () => {
    await renderThemed(<Group style={{ marginBottom: 0 }} accessibilityLabel="Devices" />, { scheme });
    expect(flat(screen.getByTestId('group').props.style)).toMatchObject({ marginBottom: 0, marginHorizontal: 16 });
    expect(screen.getByTestId('group').props.accessibilityLabel).toBe('Devices');
  });
});
