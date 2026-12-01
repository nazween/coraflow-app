/**
 * The frame of the task detail: the comment box sits in a keyboard view that pads for the keyboard (as the workflow kit's FormScreen
 * does), under the scroll area, and the Back button is a labelled 44 pt control.
 */
import React from 'react';
import { Text } from 'react-native';
import { fireEvent, screen, within } from '@testing-library/react-native';

import { renderThemed } from '@/ui/primitives/testing';

import { DetailFrame } from '../components/DetailFrame';

describe('DetailFrame', () => {
  it('lifts the footer above the keyboard: it is inside a keyboard view that pads, under the scroll area', async () => {
    await renderThemed(
      <DetailFrame title="Task" onBack={() => undefined} footer={<Text>Composer</Text>}>
        <Text>Body</Text>
      </DetailFrame>,
    );
    const keyboard = screen.getByTestId('task-detail-keyboard');
    // The scroll area and the footer are both inside the keyboard view, so it pads under both when the keyboard comes up.
    expect(within(keyboard).getByTestId('task-detail-scroll')).toBeTruthy();
    expect(within(keyboard).getByTestId('task-detail-footer')).toBeTruthy();
    expect(within(screen.getByTestId('task-detail-footer')).getByText('Composer')).toBeTruthy();
    expect(within(screen.getByTestId('task-detail-scroll')).getByText('Body')).toBeTruthy();
    // The bar with Back is above the keyboard view, not in it: only the part under the bar moves.
    expect(within(keyboard).queryByTestId('task-detail-bar')).toBeNull();
  });

  it('has a Back button and the title as a header', async () => {
    const onBack = jest.fn();
    await renderThemed(
      <DetailFrame title="Task" onBack={onBack}>
        <Text>Body</Text>
      </DetailFrame>,
    );
    expect(screen.getByRole('header', { name: 'Task' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('task-detail-footer')).toBeNull();
  });
});
