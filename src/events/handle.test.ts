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
import type { Message } from '../discord';
import { createGitHub, type IssuesEvent } from '../github';
import type { Task } from '../interactions';
import { createDeliveryLog, handleGitHubEvent, issueChannels } from './handle';

const channelsEnv: Env = {
  DISCORD_BOT_TOKEN: 'bot',
  GITHUB_WEBHOOK_SECRET: 'secret',
  DISCORD_LABEL_CHANNELS: 'bug:100,crash:100,enhancement:200',
  DISCORD_RELEASE_CHANNEL: '300',
  DISCORD_MERGE_CHANNEL: '400',
};

const created = Date.parse('2026-12-01T10:00:00Z');

const issuesEvent = (action: string, labels: string[], label?: string): IssuesEvent => ({
  action,
  issue: issue(12, { labels: labels.map((name) => ({ name })) }),
  ...(label ? { label: { name: label } } : {}),
  repository,
});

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

const setup = (env: Env = channelsEnv) => {
  const config = testConfig(env);
  const posts: { channelId: string; message: Message }[] = [];
  const tasks: Promise<void>[] = [];
  const handle = handleGitHubEvent(
    {
      config,
      github: createGitHub(config.github, github.fetcher),
      discord: quietDiscord({
        postMessage: async (channelId, message) => {
          posts.push({ channelId, message });
        },
      }),
      images: quietImages(),
      later: (task: Task) => {
        tasks.push(task());
      },
    },
    () => created + 60_000
  );
  const run = async (event: string, payload: unknown) => {
    const result = handle(event, payload);
    await Promise.all(tasks);
    return { result, posts };
  };
  return run;
};

describe('issueChannels', () => {
  const config = testConfig(channelsEnv);

  test('a new issue goes to every channel its labels map to, once each', () => {
    expect(
      issueChannels(config, issuesEvent('opened', ['bug', 'crash', 'enhancement']), created)
    ).toEqual(['100', '200']);
    expect(issueChannels(config, issuesEvent('opened', ['BUG']), created)).toEqual(['100']);
    expect(issueChannels(config, issuesEvent('opened', ['question']), created)).toEqual([]);
  });

  test('a label added at creation time is skipped', () => {
    expect(issueChannels(config, issuesEvent('labeled', ['bug'], 'bug'), created + 2_000)).toEqual(
      []
    );
  });

  test('a label added later posts once per channel', () => {
    const later = created + 60_000;
    expect(issueChannels(config, issuesEvent('labeled', ['bug'], 'bug'), later)).toEqual(['100']);
    expect(issueChannels(config, issuesEvent('labeled', ['bug', 'crash'], 'crash'), later)).toEqual(
      []
    );
    expect(
      issueChannels(config, issuesEvent('labeled', ['bug', 'question'], 'question'), later)
    ).toEqual([]);
  });

  test('other issue actions post nothing', () => {
    expect(issueChannels(config, issuesEvent('closed', ['bug']), created)).toEqual([]);
    expect(issueChannels(config, issuesEvent('labeled', ['bug']), created + 60_000)).toEqual([]);
  });
});

describe('handleGitHubEvent', () => {
  test('posts a new bug in the bug channel', async () => {
    const { result, posts } = await setup()('issues', issuesEvent('opened', ['bug']));
    expect(result).toBe('accepted');
    expect(posts.map((post) => post.channelId)).toEqual(['100']);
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
    ['issues', issuesEvent('opened', ['question'])],
    [
      'issues',
      { ...issuesEvent('opened', ['bug']), repository: { ...repository, full_name: 'other/repo' } },
    ],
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

  test('ignores releases and merges when their channels are not set', async () => {
    const run = setup({
      DISCORD_BOT_TOKEN: 'bot',
      GITHUB_WEBHOOK_SECRET: 's',
      DISCORD_LABEL_CHANNELS: 'bug:1',
    });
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
      ...issuesEvent('opened', ['bug']),
      issue: issue(12, { author_association: 'NONE' }),
    };
    expect((await setup()('issues', outsider)).result).toBe('ignored');
    const open = await setup({ ...channelsEnv, POST_ISSUES_FROM: 'anyone' })('issues', outsider);
    expect(open.result).toBe('accepted');
  });
});

describe('issue updates', () => {
  const announced = {
    id: '555',
    author: { id: 'app-1' },
    embeds: [{ author: { name: 'New issue' }, url: 'https://github.com/acme/widgets/issues/12' }],
  };

  const updates = (failPost = false) => {
    const config = testConfig(channelsEnv);
    const calls: string[] = [];
    const tasks: Promise<void>[] = [];
    const handle = handleGitHubEvent({
      config,
      github: createGitHub(config.github, github.fetcher),
      discord: quietDiscord({
        listMessages: async () => [announced],
        postMessage: async (channelId, message) => {
          calls.push(`post ${channelId} ${message.message_reference?.message_id}`);
          if (failPost) throw new Error('Discord answered 500 for POST');
        },
        editMessage: async (channelId, messageId) => {
          calls.push(`edit ${channelId} ${messageId}`);
          throw new Error('Discord answered 404 for PATCH');
        },
      }),
      images: quietImages(),
      later: (task: Task) => {
        tasks.push(task());
      },
    });
    const run = async (payload: unknown) => {
      const result = handle('issues', payload);
      await Promise.all(tasks);
      return { result, calls };
    };
    return run;
  };

  test('replies under the original post when an issue is closed', async () => {
    const { result, calls } = await updates()(issuesEvent('closed', ['bug']));
    expect(result).toBe('accepted');
    expect(calls).toEqual(['post 100 555']);
  });

  test('keeps going when one post fails', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    const { calls } = await updates(true)(issuesEvent('deleted', ['bug', 'enhancement']));
    expect(calls).toEqual(['edit 100 555', 'post 100 555', 'edit 200 555', 'post 200 555']);
    expect(error).toHaveBeenCalledTimes(4);
    expect(error).toHaveBeenCalledWith('Could not post in channel 100', expect.any(Error));
    error.mockRestore();
  });

  test('skips updates to issues from people outside the repository', async () => {
    const outsider = {
      ...issuesEvent('closed', ['bug']),
      issue: issue(12, { author_association: 'NONE' }),
    };
    const { result, calls } = await updates()(outsider);
    expect(result).toBe('ignored');
    expect(calls).toEqual([]);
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
