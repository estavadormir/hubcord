import { type APIEmbed, MessageFlags } from 'discord-api-types/v10';
import type { Comment, Issue, IssueUpdate, Milestone, PullRequest, Release, User } from '../github';
import { issueLine, milestoneLine } from './messages';
import { reporterOf, withoutReporter } from './reporter';
import { embed, escapeMarkdown, fieldLimit, fitLines, link, names, preview, text } from './shared';

const issuePreview = 600;
const commentPreview = 500;
const releasePreview = 1500;
const mergePreview = 1000;

const optional = (value: string) => value || undefined;

const reportedBy = (issue: Issue) => {
  const reporter = reporterOf(issue.body);
  return reporter ? `${reporter} on Discord` : `${issue.user?.login ?? 'Someone'} on GitHub`;
};

export const newIssueHeader = 'New issue';

const closedAs: Record<string, string> = {
  completed: 'Closed as completed',
  not_planned: 'Closed as not planned',
  duplicate: 'Closed as duplicate',
};

const updateNames: Record<IssueUpdate, string> = {
  closed: 'Closed',
  reopened: 'Reopened',
  deleted: 'Deleted',
};

const issueEmbed = (issue: Issue): APIEmbed => ({
  author: { name: newIssueHeader },
  title: `#${issue.number} ${issue.title}`.slice(0, 256),
  url: issue.html_url,
  description: optional(preview(withoutReporter(issue.body), issuePreview)),
  fields: [
    { name: 'Reported by', value: reportedBy(issue), inline: true },
    { name: 'Labels', value: names(issue.labels.map((label) => label.name)), inline: true },
    { name: 'Milestone', value: issue.milestone?.title ?? 'None', inline: true },
    {
      name: 'Assignees',
      value: names(issue.assignees.map((assignee) => assignee.login)),
      inline: true,
    },
  ],
});

export const issueAnnouncement = (issue: Issue) => embed(issueEmbed(issue));

export const deletedAnnouncement = (issue: Issue) =>
  embed({
    ...issueEmbed(issue),
    author: { name: 'Deleted issue' },
    url: undefined,
    description: undefined,
  });

const updateName = (action: IssueUpdate, issue: Issue) =>
  (action === 'closed' && closedAs[issue.state_reason ?? '']) || updateNames[action];

export const issueUpdate = (action: IssueUpdate, issue: Issue, by?: User) => {
  const name = `#${issue.number} ${issue.title}`;
  const target = action === 'deleted' ? escapeMarkdown(name) : link(name, issue.html_url);
  const who = escapeMarkdown(by?.login ?? 'someone');
  return {
    ...text(`**${updateName(action, issue)}** by ${who}: ${target}`),
    flags: MessageFlags.SuppressEmbeds,
  };
};

export const commentReply = (issue: Issue, comment: Comment) =>
  embed({
    author: { name: `${comment.user?.login ?? 'Someone'} commented` },
    title: `#${issue.number} ${issue.title}`.slice(0, 256),
    url: comment.html_url,
    description: optional(preview(comment.body ?? '', commentPreview)),
  });

export const releaseAnnouncement = (release: Release) =>
  embed({
    author: { name: release.prerelease ? 'New pre-release' : 'New release' },
    title: (release.name || release.tag_name).slice(0, 256),
    url: release.html_url,
    description: optional(preview(release.body ?? '', releasePreview)),
    fields: [
      { name: 'Tag', value: release.tag_name, inline: true },
      { name: 'Published by', value: release.author?.login ?? 'GitHub', inline: true },
    ],
  });

export const afterMerge = (milestone: Milestone, closing: Issue[]): Milestone => {
  const stillOpen = closing.filter(
    (issue) => issue.state === 'open' && issue.milestone?.number === milestone.number
  ).length;
  return {
    ...milestone,
    open_issues: Math.max(0, milestone.open_issues - stillOpen),
    closed_issues: milestone.closed_issues + stillOpen,
  };
};

const milestonesOf = (pullRequest: PullRequest, closing: Issue[]) =>
  [...closing.map((issue) => issue.milestone), pullRequest.milestone]
    .filter((milestone): milestone is Milestone => Boolean(milestone))
    .filter(
      (milestone, index, all) =>
        all.findIndex((other) => other.number === milestone.number) === index
    );

export const mergeAnnouncement = (pullRequest: PullRequest, closing: Issue[]) => {
  const milestones = milestonesOf(pullRequest, closing);
  return embed({
    author: { name: `Merged into ${pullRequest.base.ref}` },
    title: `#${pullRequest.number} ${pullRequest.title}`.slice(0, 256),
    url: pullRequest.html_url,
    description: optional(preview(pullRequest.body ?? '', mergePreview)),
    fields: [
      {
        name: 'Merged by',
        value: pullRequest.merged_by?.login ?? pullRequest.user?.login ?? 'Someone',
        inline: true,
      },
      ...(closing.length
        ? [
            {
              name: `Closes (${closing.length})`,
              value: fitLines(closing.map(issueLine), fieldLimit),
            },
          ]
        : []),
      ...(milestones.length
        ? [
            {
              name: 'Milestones',
              value: fitLines(
                milestones.map((milestone) => milestoneLine(afterMerge(milestone, closing))),
                fieldLimit
              ),
            },
          ]
        : []),
    ],
  });
};
