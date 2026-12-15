import type { Config } from '../config';
import { issueAnnouncement, mergeAnnouncement, releaseAnnouncement } from '../format';
import type {
  IssueCommentEvent,
  IssuesEvent,
  PullRequestEvent,
  ReleaseEvent,
  Repository,
} from '../github';
import type { Deps } from '../interactions';
import { trusted } from './authors';
import { planComment } from './comments';
import { createPostFinder, type PostFinder } from './replies';
import type { EventResult, Plan, Post } from './types';
import { isIssueUpdate, planUpdate } from './updates';

const deliveryMemory = 1000;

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

const planIssue = (config: Config, finder: PostFinder, event: IssuesEvent): Plan | undefined => {
  const channelId = config.discord.issueChannelId;
  if (!channelId || !trusted(config, event.issue.author_association)) return undefined;
  if (isIssueUpdate(event.action)) return planUpdate(finder, channelId, event.action, event);
  if (event.action !== 'opened') return undefined;
  return async () => [{ channelId, message: issueAnnouncement(event.issue) }];
};

const planRelease = (config: Config, event: ReleaseEvent): Plan | undefined => {
  const channel = config.discord.releaseChannelId;
  if (!channel || event.action !== 'published' || event.release.draft) return undefined;
  return async () => [{ channelId: channel, message: releaseAnnouncement(event.release) }];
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
    return [{ channelId: channel, message: mergeAnnouncement(pullRequest, closing) }];
  };
};

const plan = (deps: Deps, finder: PostFinder, event: string, payload: unknown) => {
  switch (event) {
    case 'issues':
      return planIssue(deps.config, finder, payload as IssuesEvent);
    case 'issue_comment':
      return planComment(deps.config, finder, payload as IssueCommentEvent);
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

export const handleGitHubEvent = (deps: Deps) => {
  const finder = createPostFinder(deps.discord, deps.config.discord.applicationId);
  return (event: string, payload: unknown): EventResult => {
    const repository = (payload as { repository?: Repository } | null)?.repository;
    if (!sameRepository(deps.config, repository)) return 'ignored';
    const work = plan(deps, finder, event, payload);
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
};
