import type { Config } from '../config';
import type { Message } from '../discord';
import { issueAnnouncement, mergeAnnouncement, releaseAnnouncement } from '../format';
import type { IssuesEvent, PullRequestEvent, ReleaseEvent, Repository } from '../github';
import type { Deps } from '../interactions';

export type Post = {
  channelId: string;
  message: Message;
};

export type EventResult = 'accepted' | 'ignored';

type Plan = () => Promise<Post[]>;

const creationWindowMs = 10_000;
const deliveryMemory = 1000;
const collaborators = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export const createDeliveryLog = (limit = deliveryMemory) => {
  const seen = new Set<string>();
  return (id: string | undefined) => {
    if (!id) return false;
    if (seen.has(id)) return true;
    seen.add(id);
    const oldest = seen.values().next().value;
    if (seen.size > limit && oldest) seen.delete(oldest);
    return false;
  };
};

const channelFor = (config: Config, label: string) =>
  config.discord.labelChannels.find((entry) => entry.label.toLowerCase() === label.toLowerCase())
    ?.channelId;

const sameRepository = (config: Config, repository?: Repository) =>
  repository?.full_name.toLowerCase() ===
  `${config.github.owner}/${config.github.repo}`.toLowerCase();

const toPosts = (channels: string[], message: Message): Post[] =>
  channels.map((channelId) => ({ channelId, message }));

export const issueChannels = (config: Config, event: IssuesEvent, now: number): string[] => {
  const labels = event.issue.labels.map((label) => label.name);
  if (event.action === 'opened') {
    return [
      ...new Set(
        labels.map((label) => channelFor(config, label)).filter((id): id is string => Boolean(id))
      ),
    ];
  }
  const added = event.label?.name;
  if (event.action !== 'labeled' || !added) return [];
  const channel = channelFor(config, added);
  if (!channel) return [];
  if (now - Date.parse(event.issue.created_at) < creationWindowMs) return [];
  const alreadyPosted = labels.some(
    (label) => label.toLowerCase() !== added.toLowerCase() && channelFor(config, label) === channel
  );
  return alreadyPosted ? [] : [channel];
};

const trustedAuthor = (config: Config, event: IssuesEvent) =>
  config.discord.postIssuesFrom === 'anyone' ||
  collaborators.includes(event.issue.author_association);

const planIssue = (config: Config, event: IssuesEvent, now: number): Plan | undefined => {
  if (!trustedAuthor(config, event)) return undefined;
  const channels = issueChannels(config, event, now);
  return channels.length
    ? async () => toPosts(channels, issueAnnouncement(event.issue))
    : undefined;
};

const planRelease = (config: Config, event: ReleaseEvent): Plan | undefined => {
  const channel = config.discord.releaseChannelId;
  if (!channel || event.action !== 'published' || event.release.draft) return undefined;
  return async () => toPosts([channel], releaseAnnouncement(event.release));
};

const planMerge = (deps: Deps, event: PullRequestEvent): Plan | undefined => {
  const channel = deps.config.discord.mergeChannelId;
  const { pull_request: pullRequest, repository } = event;
  if (!channel || event.action !== 'closed' || !pullRequest.merged) return undefined;
  if (pullRequest.base.ref !== repository.default_branch) return undefined;
  return async () => {
    const closing = await deps.github.closedBy(pullRequest).catch((error) => {
      console.warn('Could not read the issues this pull request closes', error);
      return [];
    });
    return toPosts([channel], mergeAnnouncement(pullRequest, closing));
  };
};

const plan = (deps: Deps, event: string, payload: unknown, now: number) => {
  switch (event) {
    case 'issues':
      return planIssue(deps.config, payload as IssuesEvent, now);
    case 'release':
      return planRelease(deps.config, payload as ReleaseEvent);
    case 'pull_request':
      return planMerge(deps, payload as PullRequestEvent);
    default:
      return undefined;
  }
};

export const handleGitHubEvent =
  (deps: Deps, now: () => number = Date.now) =>
  (event: string, payload: unknown): EventResult => {
    const repository = (payload as { repository?: Repository } | null)?.repository;
    if (!sameRepository(deps.config, repository)) return 'ignored';
    const work = plan(deps, event, payload, now());
    if (!work) return 'ignored';
    deps.later(async () => {
      for (const post of await work()) {
        await deps.discord.postMessage(post.channelId, post.message);
      }
    });
    return 'accepted';
  };
