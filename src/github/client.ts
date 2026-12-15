import type { GitHubConfig, ProjectConfig } from '../config';
import { defaultFetch, type Fetch } from '../http';
import { closingNumbers } from './closing';
import {
  addToProjectMutation,
  projectIdQuery,
  projectQuery,
  pullRequestClosingQuery,
} from './queries';
import type {
  CreatedIssue,
  Issue,
  Label,
  Milestone,
  NewIssue,
  Project,
  ProjectItem,
  PullRequest,
  Release,
  State,
} from './types';

type RawProjectNode = {
  status: { name?: string } | null;
  content: { title?: string; number?: number; url?: string; state?: string } | null;
};

type RawProject = {
  id: string;
  title: string;
  url: string;
  field: { options?: { name: string }[] } | null;
  items: {
    pageInfo: { hasNextPage: boolean; endCursor: string | null };
    nodes: RawProjectNode[];
  };
};

type OwnerData<T> = { repositoryOwner: { projectV2: T | null } | null };

type ClosingData = {
  repository: {
    pullRequest: {
      closingIssuesReferences: { nodes: { number: number }[] };
      commits: { nodes: { commit: { message: string } }[] };
    } | null;
  } | null;
};

type RequestOptions = { method?: string; body?: unknown };

const cacheTtl = 60_000;
const maxProjectPages = 10;
const maxClosingIssues = 20;
const noDueDate = Number.MAX_SAFE_INTEGER;

const dueTime = (milestone: Milestone) =>
  milestone.due_on ? Date.parse(milestone.due_on) : noDueDate;

export const byDueDate = (a: Milestone, b: Milestone) => dueTime(a) - dueTime(b);

export const pickMilestone = (setting: string | undefined, open: Milestone[]) => {
  if (!setting) return undefined;
  if (setting !== 'current') return Number(setting);
  return [...open].sort(byDueDate)[0]?.number;
};

const toItem = (node: RawProjectNode): ProjectItem => ({
  status: node.status?.name ?? 'No status',
  title: node.content?.title ?? 'Untitled',
  number: node.content?.number,
  url: node.content?.url,
  open: !node.content?.state || node.content.state === 'OPEN',
});

export const isNotFound = (error: unknown) =>
  error instanceof Error && (error as { status?: number }).status === 404;

export const createGitHub = (
  config: GitHubConfig,
  fetcher: Fetch = defaultFetch,
  now: () => number = Date.now
) => {
  const repo = `/repos/${config.owner}/${config.repo}`;
  const headers = {
    accept: 'application/vnd.github+json',
    authorization: `Bearer ${config.token}`,
    'content-type': 'application/json',
    'user-agent': 'hubcord',
    'x-github-api-version': '2022-11-28',
  };

  let labelCache: { at: number; names: string[] } | undefined;
  let milestoneCache: { at: number; open: Milestone[] } | undefined;
  let projectId: string | undefined;

  const request = async <T>(path: string, options: RequestOptions = {}): Promise<T> => {
    const response = await fetcher(`${config.apiUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    if (!response.ok) {
      throw Object.assign(new Error(`GitHub answered ${response.status}`), {
        status: response.status,
      });
    }
    return (await response.json()) as T;
  };

  const graphql = async <T>(query: string, variables: Record<string, unknown>) => {
    const result = await request<{ data?: T; errors?: { message: string }[] }>('/graphql', {
      method: 'POST',
      body: { query, variables },
    });
    if (result.errors?.length || !result.data) {
      throw new Error(result.errors?.[0]?.message ?? 'GitHub returned no data');
    }
    return result.data;
  };

  const labels = async () => {
    if (labelCache && now() - labelCache.at < cacheTtl) return labelCache.names;
    const result = await request<Label[]>(`${repo}/labels?per_page=100`);
    labelCache = { at: now(), names: result.map((label) => label.name) };
    return labelCache.names;
  };

  const issues = async (state: State, label?: string) => {
    const query = new URLSearchParams({
      state,
      per_page: '50',
      ...(label ? { labels: label } : {}),
    });
    const result = await request<Issue[]>(`${repo}/issues?${query}`);
    return result.filter((issue) => !issue.pull_request).slice(0, 25);
  };

  const issue = (number: number) => request<Issue>(`${repo}/issues/${number}`);

  const milestones = (state: State) =>
    request<Milestone[]>(
      `${repo}/milestones?${new URLSearchParams({ state, sort: 'due_on', direction: 'asc', per_page: '25' })}`
    );

  const releases = () => request<Release[]>(`${repo}/releases?per_page=10`);

  const openMilestones = async () => {
    if (milestoneCache && now() - milestoneCache.at < cacheTtl) return milestoneCache.open;
    milestoneCache = { at: now(), open: await milestones('open') };
    return milestoneCache.open;
  };

  const resolveMilestone = async (chosen: NewIssue['milestone']) => {
    if (chosen !== undefined) return chosen ?? undefined;
    const open = config.milestone === 'current' ? await openMilestones() : [];
    return pickMilestone(config.milestone, open);
  };

  const resolveProjectId = async (project: ProjectConfig) => {
    projectId ??= (await graphql<OwnerData<{ id: string }>>(projectIdQuery, project))
      .repositoryOwner?.projectV2?.id;
    return projectId;
  };

  const addToProject = async (contentId: string) => {
    if (!config.project) return false;
    try {
      const id = await resolveProjectId(config.project);
      if (!id) return false;
      await graphql(addToProjectMutation, { project: id, content: contentId });
      return true;
    } catch (error) {
      console.warn('Could not add the issue to the project', error);
      return false;
    }
  };

  const createIssue = async (draft: NewIssue): Promise<CreatedIssue> => {
    const milestone = await resolveMilestone(draft.milestone);
    const created = await request<Issue>(`${repo}/issues`, {
      method: 'POST',
      body: {
        title: draft.title,
        body: draft.body,
        labels: [...new Set([...config.labels, ...draft.labels])],
        assignees: config.assignees,
        ...(milestone ? { milestone } : {}),
      },
    });
    return { issue: created, addedToProject: await addToProject(created.node_id) };
  };

  const project = async (): Promise<Project | undefined> => {
    if (!config.project) return undefined;
    const items: ProjectItem[] = [];
    let after: string | null = null;
    let found: RawProject | undefined;
    for (let page = 0; page < maxProjectPages; page++) {
      const data: OwnerData<RawProject> = await graphql(projectQuery, { ...config.project, after });
      found = data.repositoryOwner?.projectV2 ?? undefined;
      if (!found) throw new Error('Project not found');
      items.push(...found.items.nodes.filter((node) => node.content).map(toItem));
      if (!found.items.pageInfo.hasNextPage) break;
      after = found.items.pageInfo.endCursor;
    }
    if (!found) throw new Error('Project not found');
    return {
      title: found.title,
      url: found.url,
      statuses: found.field?.options?.map((option) => option.name) ?? [],
      items,
    };
  };

  const closedBy = async (pullRequest: PullRequest) => {
    const repository = `${config.owner}/${config.repo}`;
    const data = await graphql<ClosingData>(pullRequestClosingQuery, {
      owner: config.owner,
      repo: config.repo,
      number: pullRequest.number,
    });
    const found = data.repository?.pullRequest;
    const numbers = [
      ...new Set([
        ...(found?.closingIssuesReferences.nodes.map((node) => node.number) ?? []),
        ...closingNumbers(pullRequest.body ?? '', repository),
        ...(found?.commits.nodes.flatMap((node) =>
          closingNumbers(node.commit.message, repository)
        ) ?? []),
      ]),
    ]
      .sort((a, b) => a - b)
      .slice(0, maxClosingIssues);
    const results = await Promise.all(
      numbers.map((number) => issue(number).catch(() => undefined))
    );
    return results.filter((item): item is Issue => Boolean(item && !item.pull_request));
  };

  return {
    labels,
    issues,
    issue,
    milestones,
    openMilestones,
    releases,
    createIssue,
    project,
    closedBy,
  };
};

export type GitHub = ReturnType<typeof createGitHub>;
