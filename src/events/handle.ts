import type { Config } from '../config';
import type { Message } from '../discord';
import { issueAnnouncement, mergeAnnouncement, releaseAnnouncement } from '../format';
import type { IssuesEvent, PullRequestEvent, ReleaseEvent, Repository } from '../github';
import type { Deps } from '../interactions';
import { channelFor, labelChannels } from './channels';
import type { EventResult, Plan, Post } from './types';
import { isIssueUpdate, planUpdate } from './updates';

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

const sameRepository = (config: Config, repository?: Repository) =>
  repository?.full_name.toLowerCase() ===
  `${config.github.owner}/${config.github.repo}`.toLowerCase();

const toPosts = (channels: string[], message: Message): Post[] =>
  channels.map((channelId) => ({ channelId, message }));

export const issueChannels = (config: Config, event: IssuesEvent, now: number): string[] => {
  if (event.action === 'opened') return labelChannels(config, event.issue.labels);
  const labels = event.issue.labels.map((label) => label.name);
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

const planIssue = (deps: Deps, event: IssuesEvent, now: number): Plan | undefined => {
  if (!trustedAuthor(deps.config, event)) return undefined;
  if (isIssueUpdate(event.action)) return planUpdate(deps, event.action, event);
  const channels = issueChannels(deps.config, event, now);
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
      return planIssue(deps, payload as IssuesEvent, now);
    case 'release':
      return planRelease(deps.config, payload as ReleaseEvent);
    case 'pull_request':
      return planMerge(deps, payload as PullRequestEvent);
    default:
      return undefined;
  }
};

const send = (deps: Deps, post: Post) =>
  post.edit
    ? deps.discord.editMessage(post.channelId, post.edit, post.message)
    : deps.discord.postMessage(post.channelId, post.message);

export const handleGitHubEvent =
  (deps: Deps, now: () => number = Date.now) =>
  (event: string, payload: unknown): EventResult => {
    const repository = (payload as { repository?: Repository } | null)?.repository;
    if (!sameRepository(deps.config, repository)) return 'ignored';
    const work = plan(deps, event, payload, now());
    if (!work) return 'ignored';
    deps.later(async () => {
      for (const post of await work()) {
        await send(deps, post).catch((error) =>
          console.error(`Could not post in channel ${post.channelId}`, error)
        );
      }
    });
    return 'accepted';
  };
