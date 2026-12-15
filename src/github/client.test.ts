import { describe, expect, spyOn, test } from 'bun:test';
import {
  type Call,
  fakeFetch,
  issue,
  json,
  milestone,
  pullRequest,
  testConfig,
} from '../../test/helpers';
import { createGitHub, isNotFound, pickMilestone } from './client';

const projectPage = (items: unknown[], hasNextPage = false, endCursor: string | null = null) => ({
  data: {
    repositoryOwner: {
      projectV2: {
        id: 'P_1',
        title: 'Roadmap',
        url: 'https://github.com/users/acme/projects/6',
        field: { options: [{ name: 'Todo' }, { name: 'Doing' }, { name: 'Done' }] },
        items: { pageInfo: { hasNextPage, endCursor }, nodes: items },
      },
    },
  },
});

const graphqlQuery = (call: Call) => (call.body as { query: string }).query;

describe('createGitHub', () => {
  test('sends the token and API version', async () => {
    const { fetcher, calls } = fakeFetch(() => json([]));
    await createGitHub(testConfig().github, fetcher).releases();
    expect(calls[0]?.url).toBe('https://api.github.com/repos/acme/widgets/releases?per_page=10');
    expect(calls[0]?.headers.get('authorization')).toBe('Bearer test-token');
    expect(calls[0]?.headers.get('x-github-api-version')).toBe('2022-11-28');
  });

  test('lists issues without pull requests', async () => {
    const { fetcher, calls } = fakeFetch(() => json([issue(1), issue(2, { pull_request: {} })]));
    const issues = await createGitHub(testConfig().github, fetcher).issues('open', 'bug');
    expect(issues.map((item) => item.number)).toEqual([1]);
    expect(calls[0]?.url).toContain('state=open');
    expect(calls[0]?.url).toContain('labels=bug');
  });

  test('gets one issue and milestones', async () => {
    const { fetcher, calls } = fakeFetch((call) =>
      call.url.includes('/issues/7') ? json(issue(7)) : json([milestone(1)])
    );
    const github = createGitHub(testConfig().github, fetcher);
    expect((await github.issue(7)).number).toBe(7);
    expect(await github.milestones('closed')).toHaveLength(1);
    expect(calls[1]?.url).toContain('state=closed');
  });

  test('caches labels for a minute', async () => {
    let time = 0;
    const { fetcher, calls } = fakeFetch(() => json([{ name: 'bug' }]));
    const github = createGitHub(testConfig().github, fetcher, () => time);
    expect(await github.labels()).toEqual(['bug']);
    time = 30_000;
    await github.labels();
    expect(calls).toHaveLength(1);
    time = 61_000;
    await github.labels();
    expect(calls).toHaveLength(2);
  });

  test('creates an issue with the configured defaults and current milestone', async () => {
    const { fetcher, calls } = fakeFetch((call) => {
      if (call.url.includes('/milestones')) {
        return json([
          milestone(3, { due_on: null }),
          milestone(2, { due_on: '2027-02-01T00:00:00Z' }),
          milestone(1, { due_on: '2027-01-01T00:00:00Z' }),
        ]);
      }
      return json(issue(10), 201);
    });
    const config = testConfig({
      GITHUB_ASSIGNEES: 'octocat',
      GITHUB_LABELS: 'from-discord,bug',
      GITHUB_MILESTONE: 'current',
    });
    const created = await createGitHub(config.github, fetcher).createIssue({
      title: 'Crash',
      body: 'Steps',
      labels: ['bug'],
    });
    expect(created).toEqual({ issue: issue(10), addedToProject: false });
    expect(calls[1]?.method).toBe('POST');
    expect(calls[1]?.body).toEqual({
      title: 'Crash',
      body: 'Steps',
      labels: ['from-discord', 'bug'],
      assignees: ['octocat'],
      milestone: 1,
    });
  });

  test('uses the milestone picked in the form', async () => {
    const { fetcher, calls } = fakeFetch(() => json(issue(1), 201));
    const github = createGitHub(testConfig({ GITHUB_MILESTONE: '4' }).github, fetcher);
    await github.createIssue({ title: 't', body: '', labels: [], milestone: 2 });
    await github.createIssue({ title: 't', body: '', labels: [], milestone: null });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.body).toMatchObject({ milestone: 2 });
    expect(calls[1]?.body).not.toHaveProperty('milestone');
  });

  test('caches open milestones for a minute', async () => {
    let time = 0;
    const { fetcher, calls } = fakeFetch(() => json([milestone(1)]));
    const github = createGitHub(testConfig().github, fetcher, () => time);
    expect(await github.openMilestones()).toEqual([milestone(1)]);
    time = 30_000;
    await github.openMilestones();
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain('state=open');
    time = 61_000;
    await github.openMilestones();
    expect(calls).toHaveLength(2);
  });

  test('pickMilestone follows the setting', () => {
    const open = [milestone(2, { due_on: '2027-02-01T00:00:00Z' }), milestone(1)];
    expect(pickMilestone(undefined, open)).toBeUndefined();
    expect(pickMilestone('7', open)).toBe(7);
    expect(pickMilestone('current', open)).toBe(2);
    expect(pickMilestone('current', [])).toBeUndefined();
  });

  test('uses a fixed milestone number and skips an empty current milestone', async () => {
    const fixed = fakeFetch(() => json(issue(1), 201));
    await createGitHub(testConfig({ GITHUB_MILESTONE: '4' }).github, fixed.fetcher).createIssue({
      title: 't',
      body: '',
      labels: [],
    });
    expect(fixed.calls[0]?.body).toMatchObject({ milestone: 4 });

    const none = fakeFetch((call) =>
      call.url.includes('/milestones') ? json([]) : json(issue(1))
    );
    await createGitHub(
      testConfig({ GITHUB_MILESTONE: 'current' }).github,
      none.fetcher
    ).createIssue({ title: 't', body: '', labels: [] });
    expect(none.calls[1]?.body).not.toHaveProperty('milestone');
  });

  test('adds new issues to the project', async () => {
    const { fetcher, calls } = fakeFetch((call) => {
      if (!call.url.endsWith('/graphql')) return json(issue(5), 201);
      return graphqlQuery(call).includes('addProjectV2ItemById')
        ? json({ data: { addProjectV2ItemById: { item: { id: 'item' } } } })
        : json({ data: { repositoryOwner: { projectV2: { id: 'P_1' } } } });
    });
    const github = createGitHub(testConfig({ GITHUB_PROJECT: 'acme/6' }).github, fetcher);
    const first = await github.createIssue({ title: 't', body: '', labels: [] });
    await github.createIssue({ title: 't', body: '', labels: [] });
    expect(first.addedToProject).toBe(true);
    const projectLookups = calls.filter(
      (call) => call.url.endsWith('/graphql') && !graphqlQuery(call).includes('mutation')
    );
    expect(projectLookups).toHaveLength(1);
    expect(calls.at(-1)?.body).toMatchObject({ variables: { project: 'P_1', content: 'I_5' } });
  });

  test('still reports the issue when the project cannot be reached', async () => {
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    const { fetcher } = fakeFetch((call) =>
      call.url.endsWith('/graphql') ? json({ errors: [{ message: 'no access' }] }) : json(issue(5))
    );
    const github = createGitHub(testConfig({ GITHUB_PROJECT: 'acme/6' }).github, fetcher);
    expect((await github.createIssue({ title: 't', body: '', labels: [] })).addedToProject).toBe(
      false
    );
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  test('reports a missing project id as not added', async () => {
    const { fetcher } = fakeFetch((call) =>
      call.url.endsWith('/graphql')
        ? json({ data: { repositoryOwner: null } })
        : json(issue(5), 201)
    );
    const github = createGitHub(testConfig({ GITHUB_PROJECT: 'acme/6' }).github, fetcher);
    expect((await github.createIssue({ title: 't', body: '', labels: [] })).addedToProject).toBe(
      false
    );
  });

  test('reads every page of the project board', async () => {
    const { fetcher, calls } = fakeFetch((call) => {
      const after = (call.body as { variables: { after: string | null } }).variables.after;
      return after
        ? json(
            projectPage([
              {
                status: { name: 'Doing' },
                content: { title: 'B', number: 2, url: 'u2', state: 'OPEN' },
              },
              { status: null, content: { title: 'Draft' } },
            ])
          )
        : json(
            projectPage(
              [
                {
                  status: { name: 'Todo' },
                  content: { title: 'A', number: 1, url: 'u1', state: 'OPEN' },
                },
                {
                  status: { name: 'Done' },
                  content: { title: 'C', number: 3, url: 'u3', state: 'CLOSED' },
                },
                { status: { name: 'Todo' }, content: null },
              ],
              true,
              'cursor-1'
            )
          );
    });
    const project = await createGitHub(
      testConfig({ GITHUB_PROJECT: 'acme/6' }).github,
      fetcher
    ).project();
    expect(calls).toHaveLength(2);
    expect(project).toEqual({
      title: 'Roadmap',
      url: 'https://github.com/users/acme/projects/6',
      statuses: ['Todo', 'Doing', 'Done'],
      items: [
        { status: 'Todo', title: 'A', number: 1, url: 'u1', open: true },
        { status: 'Done', title: 'C', number: 3, url: 'u3', open: false },
        { status: 'Doing', title: 'B', number: 2, url: 'u2', open: true },
        { status: 'No status', title: 'Draft', number: undefined, url: undefined, open: true },
      ],
    });
  });

  test('returns nothing for the board when no project is set', async () => {
    const { fetcher, calls } = fakeFetch(() => json({}));
    expect(await createGitHub(testConfig().github, fetcher).project()).toBeUndefined();
    expect(calls).toHaveLength(0);
  });

  test('fails when the project does not exist', async () => {
    const { fetcher } = fakeFetch(() => json({ data: { repositoryOwner: { projectV2: null } } }));
    const github = createGitHub(testConfig({ GITHUB_PROJECT: 'acme/6' }).github, fetcher);
    expect(github.project()).rejects.toThrow('Project not found');
  });

  test('fails when GraphQL returns no data', async () => {
    const { fetcher } = fakeFetch(() => json({}));
    const github = createGitHub(testConfig({ GITHUB_PROJECT: 'acme/6' }).github, fetcher);
    expect(github.project()).rejects.toThrow('GitHub returned no data');
  });

  test('marks errors with the HTTP status', async () => {
    const { fetcher } = fakeFetch(() => undefined);
    const error = await createGitHub(testConfig().github, fetcher)
      .issue(404)
      .catch((caught: unknown) => caught);
    expect(isNotFound(error)).toBe(true);
    expect(isNotFound(new Error('other'))).toBe(false);
  });

  test('finds the issues a merged pull request closes', async () => {
    const { fetcher, calls } = fakeFetch((call) => {
      if (call.url.endsWith('/graphql')) {
        return json({
          data: {
            repository: {
              pullRequest: {
                closingIssuesReferences: { nodes: [{ number: 3 }] },
                commits: {
                  nodes: [
                    { commit: { message: 'fix: crash\n\nFixes #5' } },
                    { commit: { message: 'chore: tidy, closes other/repo#9' } },
                    { commit: { message: 'feat: link #6 and resolves #8' } },
                  ],
                },
              },
            },
          },
        });
      }
      if (call.url.endsWith('/issues/6')) return json(issue(6, { pull_request: {} }));
      if (call.url.endsWith('/issues/8')) return undefined;
      return json(issue(Number(call.url.split('/').pop())));
    });
    const closed = await createGitHub(testConfig().github, fetcher).closedBy(
      pullRequest(10, { body: 'Closes #4 and fixes #3' })
    );
    expect(closed.map((item) => item.number)).toEqual([3, 4, 5]);
    expect(calls[0]?.body).toMatchObject({
      variables: { owner: 'acme', repo: 'widgets', number: 10 },
    });
  });

  test('reads closing keywords from the body when GitHub has no pull request data', async () => {
    const { fetcher } = fakeFetch((call) =>
      call.url.endsWith('/graphql')
        ? json({ data: { repository: null } })
        : json(issue(Number(call.url.split('/').pop())))
    );
    const closed = await createGitHub(testConfig().github, fetcher).closedBy(
      pullRequest(10, { body: null })
    );
    expect(closed).toEqual([]);
    const fromBody = await createGitHub(testConfig().github, fetcher).closedBy(pullRequest(11));
    expect(fromBody.map((item) => item.number)).toEqual([3]);
  });
});
