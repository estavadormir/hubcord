import { deletedAnnouncement, issueUpdate } from '../format';
import type { IssuesEvent, IssueUpdate } from '../github';
import { asReply, lookUp, type PostFinder } from './replies';
import type { Plan, Post } from './types';

const issueUpdates: string[] = ['closed', 'reopened', 'deleted'] satisfies IssueUpdate[];

export const isIssueUpdate = (action: string): action is IssueUpdate =>
  issueUpdates.includes(action);

export const planUpdate =
  (finder: PostFinder, channelId: string, action: IssueUpdate, event: IssuesEvent): Plan =>
  async () => {
    const { issue } = event;
    const original = await lookUp(finder, channelId, issue);
    const reply: Post = {
      channelId,
      message: asReply(issueUpdate(action, issue, event.sender), original),
    };
    if (action !== 'deleted' || !original) return [reply];
    finder.forget(channelId, issue.html_url);
    return [{ channelId, edit: original, message: deletedAnnouncement(issue) }, reply];
  };
