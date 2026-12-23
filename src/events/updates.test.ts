import { describe, expect, test } from 'bun:test';
import { issue, repository } from '../../test/helpers';
import type { IssuesEvent, IssueUpdate } from '../github';
import type { PostFinder } from './replies';
import { isIssueUpdate, planUpdate } from './updates';

const url = 'https://github.com/acme/widgets/issues/12';

const event = (action: IssueUpdate): IssuesEvent => ({
  action,
  issue: issue(12, { state_reason: 'completed' }),
  sender: { login: 'ana' },
  repository,
});

const fakeFinder = (found?: string) => {
  const forgotten: string[] = [];
  const finder: PostFinder = {
    find: async () => found,
    forget: (channelId, forgottenUrl) => {
      forgotten.push(`${channelId} ${forgottenUrl}`);
    },
  };
  return { finder, forgotten };
};

describe('isIssueUpdate', () => {
  test('knows the actions that get a reply', () => {
    expect(['closed', 'reopened', 'deleted'].every(isIssueUpdate)).toBe(true);
    expect(isIssueUpdate('opened')).toBe(false);
    expect(isIssueUpdate('transferred')).toBe(false);
  });
});

describe('planUpdate', () => {
  test('replies to the post where the issue was announced', async () => {
    const { finder } = fakeFinder('555');
    expect(await planUpdate(finder, '100', 'closed', event('closed'))()).toEqual([
      {
        channelId: '100',
        message: expect.objectContaining({
          content: `**Closed as completed** by ana: [#12 Issue 12](${url})`,
          message_reference: { message_id: '555', fail_if_not_exists: false },
        }),
      },
    ]);
  });

  test('a deletion strips the original post, forgets it, then replies', async () => {
    const { finder, forgotten } = fakeFinder('555');
    const posts = await planUpdate(finder, '100', 'deleted', event('deleted'))();
    expect(posts.map((post) => [post.channelId, post.edit, post.message.content])).toEqual([
      ['100', '555', ''],
      ['100', undefined, '**Deleted** by ana: #12 Issue 12'],
    ]);
    expect(posts[0]?.message.embeds?.[0]?.author?.name).toBe('Deleted issue');
    expect(posts[1]?.message.message_reference?.message_id).toBe('555');
    expect(forgotten).toEqual([`100 ${url}`]);
  });

  test('posts on its own when the original post is not found', async () => {
    const { finder, forgotten } = fakeFinder();
    const posts = await planUpdate(finder, '100', 'deleted', event('deleted'))();
    expect(posts).toHaveLength(1);
    expect(posts[0]?.message.message_reference).toBeUndefined();
    expect(forgotten).toEqual([]);
  });
});
