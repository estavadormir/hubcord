import { describe, expect, test } from 'bun:test';
import type { APIModalSubmissionComponent } from 'discord-api-types/v10';
import { modalValues, parseOptions, stateValue, stringValue } from './options';

describe('options', () => {
  test('parseOptions reads plain options', () => {
    expect(parseOptions([{ name: 'state', type: 3, value: 'closed' }])).toEqual({
      subcommand: undefined,
      values: { state: 'closed' },
      focused: undefined,
    });
  });

  test('parseOptions reads a subcommand and the focused option', () => {
    expect(
      parseOptions([
        {
          name: 'new',
          type: 1,
          options: [{ name: 'milestone', type: 3, value: 'be', focused: true }],
        },
      ])
    ).toEqual({
      subcommand: 'new',
      values: { milestone: 'be' },
      focused: { name: 'milestone', value: 'be' },
    });
    expect(parseOptions([{ name: 'new', type: 1 }]).values).toEqual({});
    expect(parseOptions().values).toEqual({});
  });

  test('stringValue trims and skips empty values', () => {
    expect(stringValue({ a: ' x ', b: ' ', c: 3 }, 'a')).toBe('x');
    expect(stringValue({ b: ' ' }, 'b')).toBeUndefined();
    expect(stringValue({ c: 3 }, 'c')).toBeUndefined();
  });

  test('stateValue falls back to open', () => {
    expect(stateValue({ state: 'closed' })).toBe('closed');
    expect(stateValue({ state: 'gone' })).toBe('open');
    expect(stateValue({})).toBe('open');
  });

  test('modalValues reads labels and action rows', () => {
    const components = [
      { type: 18, id: 1, component: { type: 4, id: 2, custom_id: 'title', value: 'T' } },
      { type: 1, id: 3, components: [{ type: 4, id: 4, custom_id: 'body', value: 'B' }] },
      { type: 18, id: 5, component: { type: 3, id: 6, custom_id: 'pick', values: ['a'] } },
      { type: 18, id: 7, component: { type: 19, id: 8, custom_id: 'files', values: ['f'] } },
      { type: 18, id: 9, component: { type: 21, id: 10, custom_id: 'radio', value: null } },
      { type: 10, id: 11 },
    ] as unknown as APIModalSubmissionComponent[];
    expect(modalValues(components)).toEqual({
      title: ['T'],
      body: ['B'],
      pick: ['a'],
      files: ['f'],
      radio: [],
    });
  });
});
