import {
  NO_SCORE,
  answersLabel,
  formatAverage,
  groupSuggestions,
  languageLabel,
  linksLabel,
  percentWidth,
  scoreFraction,
  scoreLabel,
  scoreShare,
  sectionAverageFor,
} from '../format';
import type { ResultSection, Suggestion } from '../schemas';

describe('formatAverage', () => {
  it('writes an average as a number with one decimal', () => {
    expect(formatAverage(4.2)).toBe('4.2');
    expect(formatAverage(4)).toBe('4.0');
    expect(formatAverage(4.25)).toBe('4.3');
    expect(formatAverage(1)).toBe('1.0');
  });

  it('writes a dash when nobody answered, never 0', () => {
    expect(formatAverage(null)).toBe(NO_SCORE);
    expect(formatAverage(undefined)).toBe(NO_SCORE);
    expect(formatAverage(Number.NaN)).toBe(NO_SCORE);
    expect(NO_SCORE).toBe('–');
  });
});

describe('the bar', () => {
  it('is the average out of 5', () => {
    expect(scoreFraction(4.2)).toBeCloseTo(0.84);
    expect(scoreFraction(5)).toBe(1);
    expect(scoreFraction(2.5)).toBe(0.5);
  });

  it('is empty when nobody answered, and never leaves its track', () => {
    expect(scoreFraction(null)).toBe(0);
    expect(scoreFraction(7)).toBe(1);
    expect(scoreFraction(-1)).toBe(0);
  });

  it('writes its width as a percentage', () => {
    expect(percentWidth(0.84)).toBe('84%');
    expect(percentWidth(1)).toBe('100%');
    expect(percentWidth(0)).toBe('0%');
    expect(percentWidth(1 / 3)).toBe('33.33%');
    expect(percentWidth(Number.NaN)).toBe('0%');
    expect(percentWidth(3)).toBe('100%');
  });

  it('is named for a screen reader with the number, or says nobody answered', () => {
    expect(scoreLabel('Wellbeing', 4.2)).toBe('Wellbeing, average 4.2 of 5');
    expect(scoreLabel('Wellbeing', null)).toBe('Wellbeing, no answers yet');
  });
});

describe('the distribution', () => {
  it('gives each score its share of everyone who answered', () => {
    const counts: [number, number, number, number, number] = [0, 1, 0, 1, 2];
    expect(scoreShare(counts, 5)).toBe(0.5);
    expect(scoreShare(counts, 2)).toBe(0.25);
    expect(scoreShare(counts, 3)).toBe(0);
  });

  it('is empty for a question nobody answered', () => {
    expect(scoreShare([0, 0, 0, 0, 0], 5)).toBe(0);
  });

  it('refuses a score that is not on the scale', () => {
    expect(scoreShare([1, 1, 1, 1, 1], 0)).toBe(0);
    expect(scoreShare([1, 1, 1, 1, 1], 6)).toBe(0);
  });
});

describe('words for counts', () => {
  it('uses the singular for one', () => {
    expect(answersLabel(1)).toBe('1 answer');
    expect(answersLabel(0)).toBe('0 answers');
    expect(answersLabel(14)).toBe('14 answers');
    expect(linksLabel(1)).toBe('1 link');
    expect(linksLabel(11)).toBe('11 links');
  });
});

describe('sectionAverageFor', () => {
  const section: ResultSection = { key: 'pride', title: 'Pride', overall: 4, by_link: { '11': 4.3, '12': null } };
  it('reads the average of one link, or null for a link with no answers or no entry', () => {
    expect(sectionAverageFor(section, 11)).toBe(4.3);
    expect(sectionAverageFor(section, 12)).toBeNull();
    expect(sectionAverageFor(section, 99)).toBeNull();
  });
});

describe('languageLabel', () => {
  const languages = { en: 'English', dv: 'Dhivehi' };
  it('uses the name from the round, else the code in capitals', () => {
    expect(languageLabel('dv', languages)).toBe('Dhivehi');
    expect(languageLabel('bn', languages)).toBe('BN');
    expect(languageLabel('', languages)).toBe('Unknown language');
  });
});

describe('groupSuggestions', () => {
  const row = (question_key: string, text: string, department = 'Test Spa'): Suggestion => ({
    department,
    language: 'en',
    question_key,
    question: `Question ${question_key}`,
    text,
  });

  it('groups by question in the order the questions first appear, and keeps the server order inside a group', () => {
    const groups = groupSuggestions([row('b', 'one'), row('a', 'two'), row('b', 'three')]);
    expect(groups.map((group) => group.key)).toEqual(['b', 'a']);
    expect(groups[0].rows.map((item) => item.text)).toEqual(['one', 'three']);
    expect(groups[0].question).toBe('Question b');
  });

  it('leaves out a row with no text', () => {
    expect(groupSuggestions([row('a', '   '), row('a', '')])).toEqual([]);
  });

  it('falls back to the key when the question text is missing', () => {
    const groups = groupSuggestions([{ ...row('a', 'x'), question: '' }]);
    expect(groups[0].question).toBe('a');
  });
});
