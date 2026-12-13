import type { Issue, Milestone, PullRequest, Release } from '../github';
import { issueLine, milestoneLine } from './messages';
import { reporterOf, withoutReporter } from './reporter';
import { embed, fieldLimit, fitLines, names, preview } from './shared';

const issuePreview = 600;
const releasePreview = 1500;
const mergePreview = 1000;

const optional = (value: string) => value || undefined;

const reportedBy = (issue: Issue) => {
  const reporter = reporterOf(issue.body);
  return reporter ? `${reporter} on Discord` : `${issue.user?.login ?? 'Someone'} on GitHub`;
};

export const issueAnnouncement = (issue: Issue) =>
  embed({
    author: { name: 'New issue' },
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
