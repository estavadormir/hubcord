import { describe, expect, test } from 'bun:test';
import { milestone } from '../../test/helpers';
import {
  findMilestone,
  formId,
  milestoneSuggestions,
  milestoneValue,
  parseDeadline,
  readFormId,
  typeChoices,
  typeLabel,
  urgencyLabel,
} from './form';

describe('form', () => {
  test('formId and readFormId keep the deadline, message and milestone', () => {
    const id = formId({ due: '2027-01-15', messageId: '123', milestone: 4 });
    expect(id).toBe('issue:2027-01-15:123:4');
    expect(readFormId(id)).toEqual({ due: '2027-01-15', messageId: '123', milestone: 4 });
    expect(readFormId(formId({ milestone: null })).milestone).toBeNull();
    expect(readFormId(formId({}))).toEqual({
      due: undefined,
      messageId: undefined,
      milestone: undefined,
    });
  });

  test('readFormId drops values that do not look right', () => {
    expect(readFormId('issue:bug')).toEqual({
      due: undefined,
      messageId: undefined,
      milestone: undefined,
    });
    expect(readFormId('issue:soon:../guilds:bug').messageId).toBeUndefined();
    expect(readFormId('issue:::type: crash').milestone).toBeUndefined();
  });

  test('parseDeadline only takes real dates', () => {
    expect(parseDeadline('2028-02-29')).toBe('2028-02-29');
    expect(parseDeadline('2027-02-29')).toBeUndefined();
    expect(parseDeadline('2027-13-01')).toBeUndefined();
    expect(parseDeadline('next week')).toBeUndefined();
  });

  test('milestoneValue reads a number, none or nothing', () => {
    expect(milestoneValue('none')).toBeNull();
    expect(milestoneValue('4')).toBe(4);
    expect(milestoneValue('')).toBeUndefined();
    expect(milestoneValue('soon')).toBeUndefined();
  });

  const open = [
    milestone(3, { title: 'Later' }),
    milestone(2, { title: 'Beta', due_on: '2027-02-01T00:00:00Z' }),
  ];

  test('milestoneSuggestions sorts by due date and filters by what was typed', () => {
    expect(milestoneSuggestions(open, '', false)).toEqual([
      { name: 'Beta (due 2027-02-01)', value: '2' },
      { name: 'Later', value: '3' },
    ]);
    expect(milestoneSuggestions(open, 'lat', true)).toEqual([
      { name: 'No milestone', value: 'none' },
      { name: 'Later', value: '3' },
    ]);
  });

  test('milestoneSuggestions fits the Discord limit of 25 choices', () => {
    const many = Array.from({ length: 30 }, (_, index) => milestone(index + 1));
    expect(milestoneSuggestions(many, '', true)).toHaveLength(25);
  });

  test('findMilestone accepts a suggestion, a typed title or none', () => {
    expect(findMilestone(open, '2')).toBe(2);
    expect(findMilestone(open, 'later')).toBe(3);
    expect(findMilestone(open, 'none')).toBeNull();
    expect(findMilestone(open, '9')).toBeUndefined();
    expect(findMilestone(open, 'Someday')).toBeUndefined();
  });

  test('typeLabel only takes the types on offer', () => {
    expect(typeChoices.map((choice) => [choice.label, choice.value])).toEqual([
      ['Bug', 'bug'],
      ['Feature', 'enhancement'],
      ['Question', 'question'],
      ['Docs', 'documentation'],
    ]);
    expect(typeLabel('enhancement')).toBe('enhancement');
    expect(typeLabel('wontfix')).toBeUndefined();
    expect(typeLabel(undefined)).toBeUndefined();
  });

  test('urgencyLabel maps urgency to a label', () => {
    expect(urgencyLabel('urgent')).toBe('priority: urgent');
    expect(urgencyLabel('high')).toBe('priority: high');
    expect(urgencyLabel('low')).toBe('priority: low');
    expect(urgencyLabel('normal')).toBeUndefined();
    expect(urgencyLabel(undefined)).toBeUndefined();
  });
});
