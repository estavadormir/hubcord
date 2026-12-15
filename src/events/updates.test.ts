import { describe, expect, spyOn, test } from 'bun:test';
import { issue, quietDiscord, quietImages, repository, testConfig } from '../../test/helpers';
import type { ChannelMessage, DiscordApi } from '../discord';
import { createGitHub, type IssuesEvent } from '../github';
import { findAnnouncement, isIssueUpdate, planUpdate, searchPages } from './updates';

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

describe('isIssueUpdate', () => {
  test('knows the actions that get a reply', () => {
    expect(['closed', 'reopened', 'deleted'].every(isIssueUpdate)).toBe(true);
    expect(isIssueUpdate('opened')).toBe(false);
    expect(isIssueUpdate('transferred')).toBe(false);
  });
});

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

const channelsEnv = {
  DISCORD_BOT_TOKEN: 'bot',
  GITHUB_WEBHOOK_SECRET: 'secret',
  DISCORD_LABEL_CHANNELS: 'bug:100,enhancement:200',
};

const event = (action: string, labels = ['bug']): IssuesEvent => ({
  action,
  issue: issue(12, { labels: labels.map((name) => ({ name })), state_reason: 'completed' }),
  sender: { login: 'ana' },
  repository,
});

const plannedPosts = async (
  action: 'closed' | 'reopened' | 'deleted',
  discord: DiscordApi,
  labels?: string[]
) => {
  const config = testConfig(channelsEnv);
  const work = planUpdate(
    {
      config,
      github: createGitHub(config.github),
      discord,
      images: quietImages(),
      later: () => {},
    },
    action,
    event(action, labels)
  );
  return work ? work() : undefined;
};

const found = quietDiscord({ listMessages: async () => [announcement('555')] });

describe('planUpdate', () => {
  test('replies to the post where the issue was announced', async () => {
    expect(await plannedPosts('closed', found)).toEqual([
      {
        channelId: '100',
        message: expect.objectContaining({
          content: `**Closed as completed** by ana: [#12 Issue 12](${url})`,
          message_reference: { message_id: '555', fail_if_not_exists: false },
        }),
      },
    ]);
  });

  test('a deletion first strips the original post, then replies', async () => {
    const posts = await plannedPosts('deleted', found);
    expect(posts?.map((post) => [post.channelId, post.edit, post.message.content])).toEqual([
      ['100', '555', ''],
      ['100', undefined, '**Deleted** by ana: #12 Issue 12'],
    ]);
    expect(posts?.[0]?.message.embeds?.[0]?.author?.name).toBe('Deleted issue');
    expect(posts?.[1]?.message.message_reference?.message_id).toBe('555');
  });

  test('posts on its own when the original post is not found', async () => {
    const posts = await plannedPosts('reopened', quietDiscord(), ['bug', 'enhancement']);
    expect(
      posts?.map((post) => [post.channelId, post.edit, post.message.message_reference])
    ).toEqual([
      ['100', undefined, undefined],
      ['200', undefined, undefined],
    ]);
  });

  test('posts on its own when the channel cannot be read', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const refused = quietDiscord({
      listMessages: async () => {
        throw new Error('Discord answered 403 for GET');
      },
    });
    const posts = await plannedPosts('deleted', refused);
    expect(posts).toHaveLength(1);
    expect(posts?.[0]?.message.content).toBe('**Deleted** by ana: #12 Issue 12');
    expect(warn).toHaveBeenCalledWith(
      'Could not look for the post of issue #12',
      expect.any(Error)
    );
    warn.mockRestore();
  });

  test('skips issues without a label channel', async () => {
    expect(await plannedPosts('closed', found, ['question'])).toBeUndefined();
  });
});
