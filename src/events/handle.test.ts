import { describe, expect, spyOn, test } from 'bun:test';
import {
  fakeFetch,
  issue,
  json,
  pullRequest,
  quietDiscord,
  quietImages,
  release,
  repository,
  testConfig,
} from '../../test/helpers';
import type { Env } from '../config';
import type { ChannelMessage, DiscordApi } from '../discord';
import { createGitHub, type IssuesEvent } from '../github';
import type { Task } from '../interactions';
import { createDeliveryLog, handleGitHubEvent } from './handle';

const channelsEnv: Env = {
  DISCORD_BOT_TOKEN: 'bot',
  GITHUB_WEBHOOK_SECRET: 'secret',
  DISCORD_ISSUE_CHANNEL: '100',
  DISCORD_RELEASE_CHANNEL: '300',
  DISCORD_MERGE_CHANNEL: '400',
};

const issuesEvent = (action: string, labels: string[] = ['bug']): IssuesEvent => ({
  action,
  issue: issue(12, { labels: labels.map((name) => ({ name })) }),
  sender: { login: 'ana' },
  repository,
});

const comment = (overrides: Record<string, unknown> = {}) => ({
  html_url: 'https://github.com/acme/widgets/issues/12#issuecomment-1',
  body: 'Looking into it',
  user: { login: 'ana', type: 'User' },
  author_association: 'COLLABORATOR',
  ...overrides,
});

const commentEvent = (overrides: Record<string, unknown> = {}) => ({
  action: 'created',
  issue: issue(12),
  comment: comment(),
  repository,
  ...overrides,
});

const announced: ChannelMessage = {
  id: '555',
  author: { id: 'app-1' },
  embeds: [{ author: { name: 'New issue' }, url: 'https://github.com/acme/widgets/issues/12' }],
};

const github = fakeFetch((call) => {
  if (call.url.endsWith('/graphql')) {
    return json({
      data: {
        repository: {
          pullRequest: { closingIssuesReferences: { nodes: [] }, commits: { nodes: [] } },
        },
      },
    });
  }
  if (call.url.endsWith('/issues/3')) return json(issue(3));
  return json({}, 500);
});

const setup = (env: Env = channelsEnv, discord: Partial<DiscordApi> = {}) => {
  const config = testConfig(env);
  const calls: string[] = [];
  const posts: { channelId: string; message: Parameters<DiscordApi['postMessage']>[1] }[] = [];
  const tasks: Promise<void>[] = [];
  const searches = { count: 0 };
  const handle = handleGitHubEvent({
    config,
    github: createGitHub(config.github, github.fetcher),
    discord: quietDiscord({
      listMessages: async () => {
        searches.count += 1;
        return [];
      },
      postMessage: async (channelId, message) => {
        calls.push(`post ${channelId} ${message.message_reference?.message_id ?? '-'}`);
        posts.push({ channelId, message });
      },
      editMessage: async (channelId, messageId) => {
        calls.push(`edit ${channelId} ${messageId}`);
      },
      ...discord,
    }),
    images: quietImages(),
    later: (task: Task) => {
      tasks.push(task());
    },
  });
  const run = async (event: string, payload: unknown) => {
    const result = handle(event, payload);
    await Promise.all(tasks);
    return { result, calls, posts, searches };
  };
  return run;
};

describe('handleGitHubEvent', () => {
  test('posts every new issue in the issues channel, whatever its labels', async () => {
    const run = setup();
    const { result, posts } = await run('issues', issuesEvent('opened', ['bug']));
    await run('issues', issuesEvent('opened', []));
    expect(result).toBe('accepted');
    expect(posts.map((post) => post.channelId)).toEqual(['100', '100']);
    expect(posts[0]?.message.embeds?.[0]?.title).toBe('#12 Issue 12');
  });

  test('posts a published release in the release channel', async () => {
    const { result, posts } = await setup()('release', {
      action: 'published',
      release: release('v1.0.0'),
      repository,
    });
    expect(result).toBe('accepted');
    expect(posts.map((post) => post.channelId)).toEqual(['300']);
  });

  test('posts a pull request merged into the default branch in the merge channel', async () => {
    const { result, posts } = await setup()('pull_request', {
      action: 'closed',
      pull_request: pullRequest(9),
      repository,
    });
    expect(result).toBe('accepted');
    expect(posts.map((post) => post.channelId)).toEqual(['400']);
    expect(posts[0]?.message.embeds?.[0]?.fields?.map((field) => field.name)).toContain(
      'Closes (1)'
    );
  });

  test('still posts the merge when the closed issues cannot be read', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const failing = fakeFetch(() => json({}, 500));
    const config = testConfig(channelsEnv);
    const posts: string[] = [];
    const tasks: Promise<void>[] = [];
    const handle = handleGitHubEvent({
      config,
      github: createGitHub(config.github, failing.fetcher),
      discord: quietDiscord({
        postMessage: async (channelId) => {
          posts.push(channelId);
        },
      }),
      images: quietImages(),
      later: (task: Task) => {
        tasks.push(task());
      },
    });
    handle('pull_request', { action: 'closed', pull_request: pullRequest(9), repository });
    await Promise.all(tasks);
    expect(posts).toEqual(['400']);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test.each([
    ['issues', issuesEvent('labeled')],
    ['issues', issuesEvent('transferred')],
    [
      'issues',
      { ...issuesEvent('opened'), repository: { ...repository, full_name: 'other/repo' } },
    ],
    ['issue_comment', commentEvent({ action: 'edited' })],
    ['issue_comment', commentEvent({ issue: issue(12, { pull_request: {} }) })],
    ['issue_comment', commentEvent({ comment: comment({ user: { login: 'bot', type: 'Bot' } }) })],
    ['issue_comment', commentEvent({ comment: comment({ author_association: 'NONE' }) })],
    ['issue_comment', commentEvent({ issue: issue(12, { author_association: 'NONE' }) })],
    ['release', { action: 'created', release: release('v1'), repository }],
    ['release', { action: 'published', release: release('v1', { draft: true }), repository }],
    ['pull_request', { action: 'opened', pull_request: pullRequest(9), repository }],
    [
      'pull_request',
      { action: 'closed', pull_request: pullRequest(9, { merged: false }), repository },
    ],
    [
      'pull_request',
      { action: 'closed', pull_request: pullRequest(9, { base: { ref: 'dev' } }), repository },
    ],
    ['push', { repository }],
    ['issues', null],
  ])('ignores %s events it does not post %#', async (event, payload) => {
    const { result, posts } = await setup()(event, payload);
    expect(result).toBe('ignored');
    expect(posts).toEqual([]);
  });

  test('ignores everything when no channels are set', async () => {
    const run = setup({ DISCORD_BOT_TOKEN: 'bot', GITHUB_WEBHOOK_SECRET: 's' });
    expect((await run('issues', issuesEvent('opened'))).result).toBe('ignored');
    expect((await run('issues', issuesEvent('closed'))).result).toBe('ignored');
    expect((await run('issue_comment', commentEvent())).result).toBe('ignored');
    expect(
      (await run('release', { action: 'published', release: release('v1'), repository })).result
    ).toBe('ignored');
    expect(
      (await run('pull_request', { action: 'closed', pull_request: pullRequest(9), repository }))
        .result
    ).toBe('ignored');
  });

  test('skips issues from people outside the repository by default', async () => {
    const outsider = {
      ...issuesEvent('opened'),
      issue: issue(12, { author_association: 'NONE' }),
    };
    expect((await setup()('issues', outsider)).result).toBe('ignored');
    expect((await setup()('issues', { ...outsider, action: 'closed' })).result).toBe('ignored');
    const open = await setup({ ...channelsEnv, POST_ISSUES_FROM: 'anyone' })('issues', outsider);
    expect(open.result).toBe('accepted');
  });
});

describe('replies under the issue post', () => {
  const withPost = { listMessages: async () => [announced] };

  test('replies when an issue is closed', async () => {
    const { result, calls } = await setup(channelsEnv, withPost)('issues', issuesEvent('closed'));
    expect(result).toBe('accepted');
    expect(calls).toEqual(['post 100 555']);
  });

  test('strips the post of a deleted issue, then replies', async () => {
    const { calls } = await setup(channelsEnv, withPost)('issues', issuesEvent('deleted'));
    expect(calls).toEqual(['edit 100 555', 'post 100 555']);
  });

  test('replies to a comment with who wrote it and what it says', async () => {
    const { result, posts } = await setup(channelsEnv, withPost)('issue_comment', commentEvent());
    expect(result).toBe('accepted');
    expect(posts[0]?.message).toMatchObject({
      message_reference: { message_id: '555', fail_if_not_exists: false },
      embeds: [{ author: { name: 'ana commented' }, description: 'Looking into it' }],
    });
  });

  test('takes comments from anyone when issues are open to anyone', async () => {
    const outsider = commentEvent({ comment: comment({ author_association: 'NONE' }) });
    const run = setup({ ...channelsEnv, POST_ISSUES_FROM: 'anyone' }, withPost);
    expect((await run('issue_comment', outsider)).result).toBe('accepted');
  });

  test('remembers the post, so later comments skip the search', async () => {
    const searches = { count: 0 };
    const run = setup(channelsEnv, {
      listMessages: async () => {
        searches.count += 1;
        return [announced];
      },
    });
    await run('issue_comment', commentEvent());
    await run('issue_comment', commentEvent());
    const { calls } = await run('issues', issuesEvent('closed'));
    expect(searches.count).toBe(1);
    expect(calls).toEqual(['post 100 555', 'post 100 555', 'post 100 555']);
  });

  test('posts on its own when there is no post to reply to', async () => {
    const { calls, searches } = await setup()('issue_comment', commentEvent());
    expect(calls).toEqual(['post 100 -']);
    expect(searches.count).toBe(1);
  });

  test('keeps going when one post fails', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    const failing = {
      ...withPost,
      editMessage: async () => {
        throw new Error('Discord answered 404 for PATCH');
      },
    };
    const { calls } = await setup(channelsEnv, failing)('issues', issuesEvent('deleted'));
    expect(calls).toEqual(['post 100 555']);
    expect(error).toHaveBeenCalledWith('Could not post in channel 100', expect.any(Error));
    error.mockRestore();
  });
});

describe('createDeliveryLog', () => {
  test('spots repeated deliveries and forgets the oldest', () => {
    const isRepeat = createDeliveryLog(2);
    expect(isRepeat(undefined)).toBe(false);
    expect(isRepeat('a')).toBe(false);
    expect(isRepeat('a')).toBe(true);
    expect(isRepeat('b')).toBe(false);
    expect(isRepeat('c')).toBe(false);
    expect(isRepeat('a')).toBe(false);
    expect(isRepeat('c')).toBe(true);
  });
});
