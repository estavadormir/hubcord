import { describe, expect, test } from 'bun:test';
import { milestone } from '../../test/helpers';
import {
  chosenMilestone,
  formId,
  milestoneChoices,
  parseDeadline,
  readFormId,
  urgencyLabel,
} from './form';

describe('form', () => {
  test('formId and readFormId keep the deadline, message and label', () => {
    const id = formId({ due: '2027-01-15', messageId: '123', label: 'type: crash' });
    expect(id).toBe('issue:2027-01-15:123:type: crash');
    expect(readFormId(id)).toEqual({ due: '2027-01-15', messageId: '123', label: 'type: crash' });
    expect(readFormId(formId({}))).toEqual({
      due: undefined,
      messageId: undefined,
      label: undefined,
    });
  });

  test('readFormId drops values that do not look right', () => {
    expect(readFormId('issue:bug')).toEqual({
      due: undefined,
      messageId: undefined,
      label: undefined,
    });
    expect(readFormId('issue:soon:../guilds:bug').messageId).toBeUndefined();
  });

  test('parseDeadline only takes real dates', () => {
    expect(parseDeadline('2028-02-29')).toBe('2028-02-29');
    expect(parseDeadline('2027-02-29')).toBeUndefined();
    expect(parseDeadline('2027-13-01')).toBeUndefined();
    expect(parseDeadline('next week')).toBeUndefined();
  });

  test('milestoneChoices sorts by due date and marks the picked one', () => {
    const open = [
      milestone(3, { title: 'Later' }),
      milestone(2, { title: 'Beta', due_on: '2027-02-01T00:00:00Z' }),
    ];
    expect(milestoneChoices(open, 3)).toEqual([
      { label: 'No milestone', value: 'none' },
      { label: 'Beta', value: '2', description: 'Due 2027-02-01' },
      { label: 'Later', value: '3', default: true },
    ]);
    expect(milestoneChoices(open, 9)[0]).toEqual({
      label: 'No milestone',
      value: 'none',
      default: true,
    });
  });

  test('milestoneChoices fits the Discord limit of 25 options', () => {
    const many = Array.from({ length: 30 }, (_, index) => milestone(index + 1));
    expect(milestoneChoices(many)).toHaveLength(25);
  });

  test('chosenMilestone reads the picked value', () => {
    expect(chosenMilestone(undefined)).toBeUndefined();
    expect(chosenMilestone('none')).toBeNull();
    expect(chosenMilestone('4')).toBe(4);
    expect(chosenMilestone('soon')).toBeNull();
  });

  test('urgencyLabel maps urgency to a label', () => {
    expect(urgencyLabel('urgent')).toBe('priority: urgent');
    expect(urgencyLabel('high')).toBe('priority: high');
    expect(urgencyLabel('low')).toBe('priority: low');
    expect(urgencyLabel('normal')).toBeUndefined();
    expect(urgencyLabel(undefined)).toBeUndefined();
  });
});
