import { describe, expect, spyOn, test } from 'bun:test';
import type { APIInteraction } from 'discord-api-types/v10';
import {
  autocomplete,
  chatInput,
  fakeFetch,
  interaction,
  issue,
  json,
  messageCommand,
  milestone,
  modalSubmit,
  release,
  subcommand,
  testConfig,
} from '../../test/helpers';
import type { Env } from '../config';
import type { DiscordApi, Message } from '../discord';
import { createGitHub } from '../github';
import { handleInteraction } from './handle';
import type { Task } from './types';

const project = {
  data: {
    repositoryOwner: {
      projectV2: {
        id: 'P_1',
        title: 'Roadmap',
        url: 'https://github.com/users/acme/projects/6',
        field: { options: [{ name: 'Todo' }] },
        items: {
          pageInfo: { hasNextPage: false, endCursor: null },
          nodes: [
            {
              status: { name: 'Todo' },
              content: { title: 'A', number: 1, url: 'u1', state: 'OPEN' },
            },
          ],
        },
      },
    },
  },
};

const github = fakeFetch((call) => {
  if (call.url.includes('/labels')) return json([{ name: 'bug' }, { name: 'enhancement' }]);
  if (call.url.includes('/issues/404')) return undefined;
  if (call.url.includes('/issues/500')) return json({}, 500);
  if (call.url.includes('/issues/')) return json(issue(Number(call.url.split('/').pop())));
  if (call.url.includes('/issues') && call.method === 'POST') return json(issue(42), 201);
  if (call.url.includes('/issues')) return json([issue(1)]);
  if (call.url.includes('/milestones')) return json([milestone(1)]);
  if (call.url.includes('/releases')) return json([release('v1.0.0')]);
  if (call.url.endsWith('/graphql')) return json(project);
  return undefined;
});

const setup = (env: Env = {}) => {
  const config = testConfig(env);
  const edits: { token: string; message: Message }[] = [];
  const tasks: Promise<void>[] = [];
  const discord: DiscordApi = {
    editReply: async (token, message) => {
      edits.push({ token, message });
    },
    postMessage: async () => {},
    registerCommands: async () => {},
  };
  const handle = handleInteraction({
    config,
    discord,
    github: createGitHub(config.github, github.fetcher),
    later: (task: Task) => {
      tasks.push(task());
    },
  });
  const run = async (value: APIInteraction) => {
    const response = await handle(value);
    await Promise.all(tasks);
    return { response, edit: edits.at(-1)?.message };
  };
  return { run, edits };
};

describe('handleInteraction', () => {
  test('answers pings', async () => {
    const { run } = setup();
    expect((await run(interaction({ type: 1 }))).response).toEqual({ type: 1 });
  });

  test('refuses other servers', async () => {
    const { run } = setup();
    const { response } = await run(chatInput('releases', [], { guild_id: 'other' }));
    expect(response).toMatchObject({
      type: 4,
      data: { content: expect.stringContaining('only works') },
    });
    const suggestions = await run(
      autocomplete(
        'issue',
        [subcommand('new', [{ name: 'type', type: 3, value: '', focused: true }])],
        {
          guild_id: 'other',
        }
      )
    );
    expect(suggestions.response).toEqual({ type: 8, data: { choices: [] } });
  });

  test('opens the issue form with a known label', async () => {
    const { run } = setup();
    const { response } = await run(
      chatInput('issue', [subcommand('new', [{ name: 'type', type: 3, value: 'bug' }])])
    );
    expect(response).toMatchObject({ type: 9, data: { custom_id: 'issue:bug' } });
  });

  test('opens the issue form without a label', async () => {
    const { run } = setup();
    expect((await run(chatInput('issue', [subcommand('new')]))).response).toMatchObject({
      type: 9,
      data: { custom_id: 'issue:' },
    });
  });

  test('refuses an unknown label', async () => {
    const { run } = setup();
    const { response } = await run(
      chatInput('issue', [subcommand('new', [{ name: 'type', type: 3, value: 'nope' }])])
    );
    expect(response).toMatchObject({
      type: 4,
      data: { content: expect.stringContaining('no label called nope') },
    });
  });

  test('checks the write role', async () => {
    const { run } = setup({ DISCORD_WRITE_ROLE_IDS: 'role-admin' });
    const noRole = 'You do not have a role that can open issues.';
    expect((await run(chatInput('issue', [subcommand('new')]))).response).toMatchObject({
      data: { content: noRole },
    });
    expect((await run(messageCommand('Crash'))).response).toMatchObject({
      data: { content: noRole },
    });
    expect((await run(modalSubmit('issue:', 'Crash', ''))).response).toMatchObject({
      data: { content: noRole },
    });
    const allowed = await run(
      chatInput('issue', [subcommand('new')], { member: { roles: ['role-admin'] } })
    );
    expect(allowed.response).toMatchObject({ type: 9 });
  });

  test('suggests labels while typing', async () => {
    const { run } = setup();
    const { response } = await run(
      autocomplete('issue', [
        subcommand('list', [{ name: 'label', type: 3, value: 'EN', focused: true }]),
      ])
    );
    expect(response).toEqual({
      type: 8,
      data: { choices: [{ name: 'enhancement', value: 'enhancement' }] },
    });
  });

  test('prefills the form from a message', async () => {
    const { run } = setup();
    const { response } = await run(messageCommand('App crashes on start\nSteps: open it'));
    expect(response).toMatchObject({
      type: 9,
      data: {
        custom_id: 'issue:',
        components: [
          { component: { value: 'App crashes on start' } },
          { component: { value: 'App crashes on start\nSteps: open it' } },
        ],
      },
    });
  });

  test('creates the issue from the form', async () => {
    const { run } = setup();
    const { response, edit } = await run(modalSubmit('issue:bug', ' Crash ', ' Steps '));
    expect(response).toEqual({ type: 5, data: { flags: 64 } });
    expect(edit?.content).toBe('Opened [#42 Issue 42](https://github.com/acme/widgets/issues/42)');
    expect(github.calls.at(-1)?.body).toEqual({
      title: 'Crash',
      body: 'Steps\n\n---\nReported on Discord by tester',
      labels: ['bug'],
      assignees: [],
    });
  });

  test('needs a title in the form', async () => {
    const { run } = setup();
    expect((await run(modalSubmit('issue:', ' ', 'x'))).response).toMatchObject({
      data: { content: 'An issue needs a title.' },
    });
  });

  test('ignores unknown forms', async () => {
    const { run } = setup();
    expect((await run(modalSubmit('other', 't', 'b'))).response).toMatchObject({
      data: { content: 'Unknown form.' },
    });
  });

  test('replies publicly when configured', async () => {
    const { run } = setup({ PUBLIC_REPLIES: 'true' });
    expect((await run(chatInput('releases'))).response).toEqual({ type: 5, data: {} });
  });

  test.each([
    [
      'issue list',
      chatInput('issue', [subcommand('list', [{ name: 'state', type: 3, value: 'all' }])]),
      'All issues',
    ],
    [
      'issue view',
      chatInput('issue', [subcommand('view', [{ name: 'number', type: 4, value: 7 }])]),
      '#7 Issue 7',
    ],
    [
      'milestones',
      chatInput('milestones', [{ name: 'state', type: 3, value: 'bogus' }]),
      'Open milestones',
    ],
    ['releases', chatInput('releases'), 'Releases'],
  ])('%s edits the reply with an embed', async (_name, value, title) => {
    const { run } = setup();
    const { response, edit } = await run(value);
    expect(response).toEqual({ type: 5, data: { flags: 64 } });
    expect(edit?.embeds?.[0]?.title).toBe(title);
  });

  test('roadmap shows the board when a project is set', async () => {
    const { run } = setup({ GITHUB_PROJECT: 'acme/6' });
    expect((await run(chatInput('roadmap'))).edit?.embeds?.[0]?.title).toBe('Roadmap');
  });

  test('roadmap explains when no project is set', async () => {
    const { run } = setup();
    expect((await run(chatInput('roadmap'))).edit?.content).toBe('No GitHub project is set up.');
  });

  test('reports GitHub failures in the reply', async () => {
    const error = spyOn(console, 'error').mockImplementation(() => {});
    const { run } = setup();
    const missing = await run(
      chatInput('issue', [subcommand('view', [{ name: 'number', type: 4, value: 404 }])])
    );
    expect(missing.edit?.content).toBe('Not found on GitHub.');
    const broken = await run(
      chatInput('issue', [subcommand('view', [{ name: 'number', type: 4, value: 500 }])])
    );
    expect(broken.edit?.content).toBe('Something went wrong while talking to GitHub.');
    error.mockRestore();
  });

  test('autocomplete survives a GitHub failure', async () => {
    const failing = fakeFetch(() => json({}, 500));
    const config = testConfig();
    const handle = handleInteraction({
      config,
      discord: {
        editReply: async () => {},
        postMessage: async () => {},
        registerCommands: async () => {},
      },
      github: createGitHub(config.github, failing.fetcher),
      later: () => {},
    });
    const response = await handle(
      autocomplete('issue', [
        subcommand('new', [{ name: 'type', type: 3, value: '', focused: true }]),
      ])
    );
    expect(response).toEqual({ type: 8, data: { choices: [] } });
  });

  test('refuses unknown commands and interactions', async () => {
    const { run } = setup();
    expect((await run(chatInput('nope'))).response).toMatchObject({
      data: { content: 'Unknown command.' },
    });
    expect(
      (
        await run(
          interaction({ type: 2, data: { id: 'c', name: 'User', type: 2, target_id: 'u' } })
        )
      ).response
    ).toMatchObject({ data: { content: 'Unknown command.' } });
    expect((await run(interaction({ type: 3, data: { custom_id: 'x' } }))).response).toMatchObject({
      data: { content: 'This interaction is not supported.' },
    });
  });
});
