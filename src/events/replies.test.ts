import { describe, expect, spyOn, test } from 'bun:test';
import { issue, quietDiscord } from '../../test/helpers';
import type { ChannelMessage } from '../discord';
import { asReply, createPostFinder, findAnnouncement, lookUp, searchPages } from './replies';

const url = 'https://github.com/acme/widgets/issues/12';

const announcement = (id: string, overrides: Partial<ChannelMessage> = {}): ChannelMessage => ({
  id,
  author: { id: 'app-1' },
  embeds: [{ author: { name: 'New issue' }, title: '#12 Issue 12', url }],
  ...overrides,
});

const filler = (from: number, count: number) =>
  Array.from({ length: count }, (_, index) => announcement(String(from - index), { embeds: [] }));

const pagedDiscord = (pages: ChannelMessage[][]) => {
  const asked: (string | undefined)[] = [];
  const discord = quietDiscord({
    listMessages: async (_channelId, before) => {
      asked.push(before);
      return pages[asked.length - 1] ?? [];
    },
  });
  return { discord, asked };
};

describe('findAnnouncement', () => {
  test('finds the bot post that links to the issue', async () => {
    const { discord, asked } = pagedDiscord([
      [
        announcement('9', { author: { id: 'someone-else' } }),
        announcement('8', { embeds: [{ author: { name: 'New issue' }, url: `${url}0` }] }),
        announcement('7', { embeds: [{ author: { name: 'Merged into main' }, url }] }),
        announcement('6'),
      ],
    ]);
    expect((await findAnnouncement(discord, 'app-1', '100', url))?.id).toBe('6');
    expect(asked).toEqual([undefined]);
  });

  test('pages back through full pages until it finds the post', async () => {
    const { discord, asked } = pagedDiscord([filler(1000, 100), [announcement('800')]]);
    expect((await findAnnouncement(discord, 'app-1', '100', url))?.id).toBe('800');
    expect(asked).toEqual([undefined, '901']);
  });

  test('stops at the last page of the channel', async () => {
    const { discord, asked } = pagedDiscord([filler(1000, 40)]);
    expect(await findAnnouncement(discord, 'app-1', '100', url)).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  test('gives up after the last page it searches', async () => {
    const pages = Array.from({ length: searchPages + 1 }, (_, page) =>
      filler(10_000 - page * 100, 100)
    );
    const { discord, asked } = pagedDiscord(pages);
    expect(await findAnnouncement(discord, 'app-1', '100', url)).toBeUndefined();
    expect(asked).toHaveLength(searchPages);
  });
});

describe('createPostFinder', () => {
  test('remembers found posts per channel and forgets them on request', async () => {
    const asked: string[] = [];
    const finder = createPostFinder(
      quietDiscord({
        listMessages: async (channelId) => {
          asked.push(channelId);
          return [announcement('6')];
        },
      }),
      'app-1'
    );
    expect(await finder.find('100', url)).toBe('6');
    expect(await finder.find('100', url)).toBe('6');
    expect(await finder.find('200', url)).toBe('6');
    finder.forget('100', url);
    expect(await finder.find('100', url)).toBe('6');
    expect(asked).toEqual(['100', '200', '100']);
  });

  test('does not remember a miss and keeps only the newest posts', async () => {
    const asked: string[] = [];
    const finder = createPostFinder(
      quietDiscord({
        listMessages: async (channelId) => {
          asked.push(channelId);
          return channelId === 'empty' ? [] : [announcement(channelId)];
        },
      }),
      'app-1',
      2
    );
    expect(await finder.find('empty', url)).toBeUndefined();
    expect(await finder.find('empty', url)).toBeUndefined();
    await finder.find('1', url);
    await finder.find('2', url);
    await finder.find('3', url);
    await finder.find('3', url);
    await finder.find('1', url);
    expect(asked).toEqual(['empty', 'empty', '1', '2', '3', '1']);
  });
});

describe('lookUp and asReply', () => {
  test('a failed search is logged and counts as no post', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const finder = createPostFinder(
      quietDiscord({
        listMessages: async () => {
          throw new Error('Discord answered 403 for GET');
        },
      }),
      'app-1'
    );
    expect(await lookUp(finder, '100', issue(12))).toBeUndefined();
    expect(warn).toHaveBeenCalledWith(
      'Could not look for the post of issue #12',
      expect.any(Error)
    );
    warn.mockRestore();
  });

  test('asReply points at the post only when there is one', () => {
    expect(asReply({ content: 'hi' })).toEqual({ content: 'hi' });
    expect(asReply({ content: 'hi' }, '6')).toEqual({
      content: 'hi',
      message_reference: { message_id: '6', fail_if_not_exists: false },
    });
  });
});
