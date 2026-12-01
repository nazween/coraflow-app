import { screen } from '@testing-library/react-native';

import { renderThemed } from '@/ui/primitives/testing';

import { FailureList, MAX_FAILURES_SHOWN, failureMessage, failureSpoken, failureTitle } from '../components/FailureList';
import type { ImportFailure } from '../types';

const failure = (row: number, attribute = 'date', errors = ['The date does not match the format Y-m-d.']): ImportFailure => ({ row, attribute, errors });

describe('the words of a failure', () => {
  it('names the row, says the server\'s sentence, and speaks the column too', () => {
    expect(failureTitle(failure(3))).toBe('Row 3');
    expect(failureMessage(failure(3))).toBe('The date does not match the format Y-m-d.');
    expect(failureSpoken(failure(3))).toBe('Row 3, column date: The date does not match the format Y-m-d.');
  });

  it('joins several sentences, and has plain words for a failure the server did not explain', () => {
    expect(failureMessage(failure(4, 'title', ['The title field is required.', 'Try again.']))).toBe('The title field is required. Try again.');
    expect(failureMessage(failure(0, '', []))).toBe('This row could not be imported.');
    expect(failureTitle(failure(0, '', []))).toBe('A row');
    expect(failureSpoken(failure(0, '', []))).toBe('A row: This row could not be imported.');
  });
});

describe('FailureList', () => {
  it('draws one row per failure with the row, the column and the sentence', async () => {
    await renderThemed(<FailureList failures={[failure(3), failure(7, 'title', ['The title field is required.'])]} />);
    expect(screen.getByText('Row 3')).toBeTruthy();
    expect(screen.getByText('Row 7')).toBeTruthy();
    expect(screen.getByText('date')).toBeTruthy();
    expect(screen.getByText('The title field is required.')).toBeTruthy();
    expect(screen.queryByTestId('failure-list-more')).toBeNull();
  });

  it('draws nothing for an empty list', async () => {
    await renderThemed(<FailureList failures={[]} />);
    expect(screen.queryByTestId('failure-list')).toBeNull();
  });

  it('shows the first 100 of a long list and says how many there are', async () => {
    const many = Array.from({ length: 140 }, (_, index) => failure(index + 2));
    await renderThemed(<FailureList failures={many} />);
    expect(MAX_FAILURES_SHOWN).toBe(100);
    expect(screen.getAllByTestId(/^failure-list-row-\d+$/)).toHaveLength(100);
    expect(screen.getByText('Showing the first 100 of 140 problems.')).toBeTruthy();
  });
});
