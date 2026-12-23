import { describe, expect, test } from 'bun:test';
import { choices, deferred, issueModal, pong, reply } from './responses';

describe('responses', () => {
  test('pong answers a ping', () => {
    expect(pong()).toEqual({ type: 1 });
  });

  test('reply is only visible to the user', () => {
    expect(reply('hi')).toEqual({
      type: 4,
      data: { content: 'hi', flags: 64, allowed_mentions: { parse: [] } },
    });
  });

  test('deferred can be private or public', () => {
    expect(deferred(true)).toEqual({ type: 5, data: { flags: 64 } });
    expect(deferred(false)).toEqual({ type: 5, data: {} });
  });

  test('choices answer an autocomplete with names and values', () => {
    expect(choices([{ name: 'Beta (due 2027-01-15)', value: '4' }])).toEqual({
      type: 8,
      data: { choices: [{ name: 'Beta (due 2027-01-15)', value: '4' }] },
    });
  });

  test('issueModal prefills and trims fields', () => {
    const modal = issueModal({ customId: 'issue:bug', title: 't'.repeat(300), body: 'body' });
    expect(modal).toMatchObject({
      type: 9,
      data: {
        custom_id: 'issue:bug',
        components: [
          { type: 18, label: 'Title', component: { custom_id: 'title', value: 't'.repeat(256) } },
          { type: 18, label: 'Description', component: { custom_id: 'body', value: 'body' } },
        ],
      },
    });
  });

  test('issueModal adds type, urgency and file fields', () => {
    const modal = issueModal({
      customId: 'issue:::',
      types: [{ label: 'Bug', value: 'bug' }],
      urgencies: [{ label: 'Normal', value: 'normal', default: true }],
      files: true,
    });
    expect(modal).toMatchObject({
      data: {
        components: [
          { label: 'Title' },
          { label: 'Description' },
          {
            type: 18,
            label: 'Type',
            component: { type: 3, custom_id: 'type', options: [{ value: 'bug' }] },
          },
          {
            type: 18,
            label: 'Urgency',
            component: { type: 3, custom_id: 'urgency', options: [{ value: 'normal' }] },
          },
          {
            type: 18,
            label: 'Files',
            component: { type: 19, custom_id: 'files', min_values: 0, max_values: 10 },
          },
        ],
      },
    });
  });

  test('issueModal leaves empty fields out', () => {
    const modal = issueModal({ customId: 'issue:' });
    expect(JSON.stringify(modal)).not.toContain('"value"');
    expect(JSON.stringify(modal)).not.toContain('"Milestone"');
    expect(JSON.stringify(modal)).not.toContain('"Files"');
  });
});
