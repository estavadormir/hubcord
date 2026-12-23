import { describe, expect, spyOn, test } from 'bun:test';
import type { APIInteraction } from 'discord-api-types/v10';
import {
  attachment,
  autocomplete,
  chatInput,
  fakeFetch,
  interaction,
  issue,
  json,
  messageCommand,
  milestone,
  modalSubmit,
  picked,
  quietDiscord,
  release,
  subcommand,
  testConfig,
} from '../../test/helpers';
import type { Env } from '../config';
import type { DiscordApi, Message, Upload } from '../discord';
import { createGitHub } from '../github';
import type { Fetch } from '../http';
import { createImageStore } from '../images';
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

const imagesEnv: Env = {
  DISCORD_BOT_TOKEN: 'bot',
  DISCORD_IMAGE_CHANNEL: '900',
  PUBLIC_URL: 'https://hubcord.test',
};

const savedId = '1500000000000000009';
const sourceId = '1500000000000000001';

const setup = (
  env: Env = {},
  overrides: Partial<DiscordApi> = {},
  fetcher: Fetch = github.fetcher
) => {
  const config = testConfig(env);
  const edits: { token: string; message: Message }[] = [];
  const tasks: Promise<void>[] = [];
  const discord = quietDiscord({
    editReply: async (token, message) => {
      edits.push({ token, message });
    },
    ...overrides,
  });
  const handle = handleInteraction({
    config,
    discord,
    github: createGitHub(config.github, fetcher),
    images: createImageStore(config, discord),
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
        [subcommand('new', [{ name: 'milestone', type: 3, value: '', focused: true }])],
        {
          guild_id: 'other',
        }
      )
    );
    expect(suggestions.response).toEqual({ type: 8, data: { choices: [] } });
  });

  const newWith = (milestone: string) =>
    chatInput('issue', [subcommand('new', [{ name: 'milestone', type: 3, value: milestone }])]);

  test('opens the issue form with a milestone picked or typed', async () => {
    const { run } = setup();
    for (const [value, id] of [
      ['1', 'issue:::1'],
      ['V1', 'issue:::1'],
      ['none', 'issue:::none'],
    ]) {
      expect((await run(newWith(value as string))).response).toMatchObject({
        type: 9,
        data: { custom_id: id },
      });
    }
  });

  test('opens the issue form without a milestone and without asking GitHub', async () => {
    const failing = fakeFetch(() => json({}, 500));
    const { run } = setup({}, {}, failing.fetcher);
    expect((await run(chatInput('issue', [subcommand('new')]))).response).toMatchObject({
      type: 9,
      data: { custom_id: 'issue:::' },
    });
    expect(failing.calls).toHaveLength(0);
  });

  test('refuses a milestone that is not open', async () => {
    const failing = fakeFetch(() => json({}, 500));
    const missing = 'There is no open milestone called';
    expect((await setup().run(newWith('Someday'))).response).toMatchObject({
      type: 4,
      data: { content: `${missing} Someday.` },
    });
    expect((await setup({}, {}, failing.fetcher).run(newWith('1'))).response).toMatchObject({
      type: 4,
      data: { content: `${missing} 1.` },
    });
  });

  test('the form offers type, urgency and files', async () => {
    const { run } = setup(imagesEnv);
    const { response } = await run(chatInput('issue', [subcommand('new')]));
    expect(response).toMatchObject({
      type: 9,
      data: {
        components: [
          { label: 'Title' },
          { label: 'Description' },
          {
            label: 'Type',
            component: {
              type: 3,
              custom_id: 'type',
              options: [
                { label: 'Bug', value: 'bug' },
                { label: 'Feature', value: 'enhancement' },
                { label: 'Question', value: 'question' },
                { label: 'Docs', value: 'documentation' },
              ],
            },
          },
          { label: 'Urgency', component: { type: 3, custom_id: 'urgency' } },
          { label: 'Files', component: { type: 19, custom_id: 'files', required: false } },
        ],
      },
    });
  });

  test('takes a deadline when it is a real date', async () => {
    const { run } = setup();
    const open = (due: string) =>
      run(chatInput('issue', [subcommand('new', [{ name: 'due', type: 3, value: due }])]));
    expect((await open('2027-01-15')).response).toMatchObject({
      type: 9,
      data: { custom_id: 'issue:2027-01-15::' },
    });
    for (const due of ['2027-02-30', '15/01/2027']) {
      expect((await open(due)).response).toMatchObject({
        type: 4,
        data: { content: 'Write the deadline as YYYY-MM-DD, like 2027-01-15.' },
      });
    }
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

  test('suggests open milestones while typing', async () => {
    const typing = (value: string) =>
      autocomplete('issue', [
        subcommand('new', [{ name: 'milestone', type: 3, value, focused: true }]),
      ]);
    expect((await setup().run(typing('V'))).response).toEqual({
      type: 8,
      data: { choices: [{ name: 'v1', value: '1' }] },
    });
    expect((await setup({ GITHUB_MILESTONE: '1' }).run(typing(''))).response).toEqual({
      type: 8,
      data: {
        choices: [
          { name: 'No milestone', value: 'none' },
          { name: 'v1', value: '1' },
        ],
      },
    });
    const failing = fakeFetch(() => json({}, 500));
    expect((await setup({}, {}, failing.fetcher).run(typing(''))).response).toEqual({
      type: 8,
      data: { choices: [] },
    });
  });

  test('prefills the form from a message', async () => {
    const { run } = setup();
    const { response } = await run(messageCommand('App crashes on start\nSteps: open it'));
    expect(response).toMatchObject({
      type: 9,
      data: {
        custom_id: 'issue:::',
        components: [
          { component: { value: 'App crashes on start' } },
          { component: { value: 'App crashes on start\nSteps: open it' } },
          { label: 'Type' },
          { label: 'Urgency' },
        ],
      },
    });
  });

  test('remembers the message when its files can be copied', async () => {
    const { run } = setup(imagesEnv);
    const withFiles = interaction({
      type: 2,
      data: {
        id: 'cmd-2',
        name: 'Create issue',
        type: 3,
        target_id: sourceId,
        resolved: {
          messages: { [sourceId]: { id: sourceId, content: '', attachments: [attachment('a-1')] } },
        },
      },
    });
    expect((await run(withFiles)).response).toMatchObject({
      type: 9,
      data: { custom_id: `issue::${sourceId}:` },
    });
    expect((await run(messageCommand('No files'))).response).toMatchObject({
      data: { custom_id: 'issue:::' },
    });
  });

  test('creates the issue from the form', async () => {
    const { run } = setup();
    const { response, edit } = await run(
      modalSubmit('issue:::', ' Crash ', ' Steps ', {}, [picked('type', ['bug'])])
    );
    expect(response).toEqual({ type: 5, data: { flags: 64 } });
    expect(edit?.content).toBe('Opened [#42 Issue 42](https://github.com/acme/widgets/issues/42)');
    expect(github.calls.at(-1)?.body).toEqual({
      title: 'Crash',
      body: 'Steps\n\n---\nReported on Discord by tester',
      labels: ['bug'],
      assignees: [],
    });
  });

  test('creates the issue with a deadline, milestone, urgency and files', async () => {
    const posts: { channelId: string; message: Message; files: Upload[] }[] = [];
    const captions: unknown[][] = [];
    const reads: string[][] = [];
    const { run } = setup(imagesEnv, {
      getMessage: async (channelId, messageId) => {
        reads.push([channelId, messageId]);
        return { id: messageId, attachments: [attachment('a-1')] as never };
      },
      postFiles: async (channelId, message, files) => {
        posts.push({ channelId, message, files });
        return {
          id: savedId,
          attachments: files.map((file) => attachment(file.name, { filename: file.name })) as never,
        };
      },
      editMessage: async (...args) => {
        captions.push(args);
      },
    });
    const { edit } = await run(
      modalSubmit(
        `issue:2027-01-15:${sourceId}:1`,
        'Crash',
        'Steps',
        {},
        [picked('type', ['bug']), picked('urgency', ['high']), picked('files', ['u-1', 'u-2'], 19)],
        {
          attachments: {
            'u-1': attachment('u-1', { filename: 'screen.png' }),
            'u-2': attachment('u-2', { filename: 'clip.mov', content_type: 'video/quicktime' }),
          },
        }
      )
    );
    expect(edit?.content).toBe('Opened [#42 Issue 42](https://github.com/acme/widgets/issues/42)');
    expect(reads).toEqual([['channel-1', sourceId]]);
    expect(posts).toHaveLength(1);
    expect(posts[0]?.channelId).toBe('900');
    expect(posts[0]?.message.content).toBe('Files for a new issue: Crash');
    expect(posts[0]?.files.map((file) => file.name)).toEqual([
      expect.stringMatching(/^[a-f0-9]{32}\.png$/),
      expect.stringMatching(/^[a-f0-9]{32}\.png$/),
      expect.stringMatching(/^[a-f0-9]{32}\.mov$/),
    ]);
    const created = github.calls.at(-1)?.body as { body: string };
    expect(created).toMatchObject({ labels: ['bug', 'priority: high'], milestone: 1 });
    const link = `https://hubcord\\.test/images/${savedId}/[a-f0-9]{32}`;
    expect(created.body).toMatch(
      new RegExp(
        [
          '^Steps\n\nDeadline: 2027-01-15\n\n\\*\\*Files\\*\\*',
          `!\\[a-1\\.png\\]\\(${link}\\.png\\)`,
          `!\\[screen\\.png\\]\\(${link}\\.png\\)`,
          `\\[clip\\.mov\\]\\(${link}\\.mov\\)\n\n---\nReported on Discord by tester$`,
        ].join('\n')
      )
    );
    expect(captions).toEqual([
      [
        '900',
        savedId,
        expect.objectContaining({
          content: 'Files for [#42 Issue 42](https://github.com/acme/widgets/issues/42)',
        }),
      ],
    ]);
  });

  test('no milestone, normal urgency and an unknown type add nothing', async () => {
    const { run } = setup({ GITHUB_MILESTONE: '1' });
    await run(
      modalSubmit('issue:::none', 'Crash', '', {}, [
        picked('type', ['wontfix']),
        picked('urgency', ['normal']),
      ])
    );
    const created = github.calls.at(-1)?.body;
    expect(created).toMatchObject({ labels: [] });
    expect(created).not.toHaveProperty('milestone');
  });

  test('tells the user when files could not be copied or saved', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const { run } = setup(imagesEnv, {
      getMessage: async () => {
        throw new Error('no access');
      },
      postFiles: async () => {
        throw new Error('too big');
      },
    });
    const { edit } = await run(
      modalSubmit(`issue::${sourceId}:`, 'Crash', '', {}, [picked('files', ['u-1'], 19)], {
        attachments: { 'u-1': attachment('u-1') },
      })
    );
    expect(edit?.content).toBe(
      [
        'Opened [#42 Issue 42](https://github.com/acme/widgets/issues/42)',
        'The files in the message could not be copied.',
        'The files could not be saved.',
      ].join('\n')
    );
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  test('leaves out files over the limit and survives a failed caption', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const { run } = setup(imagesEnv, {
      postFiles: async () => ({ id: savedId, attachments: [] }),
      editMessage: async () => {
        throw new Error('gone');
      },
    });
    const big = { size: 11 * 1024 * 1024 };
    const { edit } = await run(
      modalSubmit('issue:::', 'Crash', '', {}, [picked('files', ['u-1', 'u-2', 'u-3'], 19)], {
        attachments: {
          'u-1': attachment('u-1'),
          'u-2': attachment('u-2', big),
          'u-3': attachment('u-3', big),
        },
      })
    );
    expect(edit?.content).toContain(
      'Left out 2 files: an issue takes up to 10 files of 10 MB each.'
    );
    expect(warn).toHaveBeenCalledWith('Could not caption the files', expect.any(Error));
    warn.mockRestore();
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
      discord: quietDiscord(),
      github: createGitHub(config.github, failing.fetcher),
      images: createImageStore(config, quietDiscord()),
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
