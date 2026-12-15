import type { CreatedIssue, Issue, Milestone, Project, ProjectItem, Release } from '../github';
import {
  date,
  descriptionLimit,
  embed,
  fieldLimit,
  fitLines,
  link,
  names,
  preview,
  text,
} from './shared';

const itemsPerStatus = 10;
const bodyPreview = 1500;

const stateTitles = { open: 'Open', closed: 'Closed', all: 'All' } as const;

type StateName = keyof typeof stateTitles;

export const issueLine = (issue: Issue) => `[#${issue.number}](${issue.html_url}) ${issue.title}`;

export const issueList = (issues: Issue[], state: StateName, label?: string) =>
  embed({
    title: `${stateTitles[state]} issues${label ? ` labelled ${label}` : ''}`,
    description: issues.length
      ? fitLines(issues.map(issueLine), descriptionLimit)
      : 'No issues found.',
  });

export const issueCard = (issue: Issue) =>
  embed({
    title: `#${issue.number} ${issue.title}`.slice(0, 256),
    url: issue.html_url,
    description: issue.body ? preview(issue.body, bodyPreview) : undefined,
    fields: [
      { name: 'State', value: issue.state, inline: true },
      { name: 'Labels', value: names(issue.labels.map((label) => label.name)), inline: true },
      {
        name: 'Assignees',
        value: names(issue.assignees.map((assignee) => assignee.login)),
        inline: true,
      },
      { name: 'Milestone', value: issue.milestone?.title ?? 'None', inline: true },
      { name: 'Comments', value: String(issue.comments), inline: true },
    ],
  });

export const milestoneLine = (milestone: Milestone) => {
  const total = milestone.open_issues + milestone.closed_issues;
  const progress = total ? Math.round((milestone.closed_issues / total) * 100) : 0;
  const due = date(milestone.due_on);
  return [
    link(milestone.title, milestone.html_url),
    `${progress}% done`,
    `${milestone.open_issues} open`,
    ...(due ? [`due ${due}`] : []),
  ].join(' · ');
};

export const milestoneList = (milestones: Milestone[], state: StateName) =>
  embed({
    title: `${stateTitles[state]} milestones`,
    description: milestones.length
      ? fitLines(milestones.map(milestoneLine), descriptionLimit)
      : 'No milestones found.',
  });

export const releaseLine = (release: Release, latestTag?: string) => {
  const published = date(release.published_at);
  return [
    link(release.name || release.tag_name, release.html_url),
    ...(release.tag_name === latestTag ? ['latest'] : []),
    ...(release.prerelease ? ['pre-release'] : []),
    ...(published ? [published] : []),
  ].join(' · ');
};

export const releaseList = (releases: Release[]) => {
  const visible = releases.filter((release) => !release.draft);
  const latestTag = visible.find((release) => !release.prerelease)?.tag_name;
  return embed({
    title: 'Releases',
    description: visible.length
      ? fitLines(
          visible.map((release) => releaseLine(release, latestTag)),
          descriptionLimit
        )
      : 'No releases yet.',
  });
};

const itemLine = (item: ProjectItem) =>
  item.url ? `[#${item.number}](${item.url}) ${item.title}` : item.title;

export const roadmap = (project: Project) => {
  const open = project.items.filter((item) => item.open);
  const statuses = [...new Set([...project.statuses, ...open.map((item) => item.status)])];
  const fields = statuses
    .map((status) => ({ status, items: open.filter((item) => item.status === status) }))
    .filter((group) => group.items.length)
    .slice(0, 25)
    .map((group) => ({
      name: `${group.status} (${group.items.length})`,
      value: fitLines(group.items.map(itemLine), fieldLimit, itemsPerStatus),
    }));
  return embed({
    title: project.title,
    url: project.url,
    description: open.length ? `${open.length} open items` : 'Nothing open on the board.',
    fields,
  });
};

const issueLink = (issue: Issue) => link(`#${issue.number} ${issue.title}`, issue.html_url);

export const createdIssue = (
  { issue, addedToProject }: CreatedIssue,
  hasProject: boolean,
  notes: string[] = []
) =>
  text(
    [
      `Opened ${issueLink(issue)}`,
      ...(hasProject && !addedToProject ? ['It could not be added to the project board.'] : []),
      ...notes,
    ].join('\n')
  );

export const pendingFiles = (title: string) => text(`Files for a new issue: ${title}`);

export const issueFiles = (issue: Issue) => text(`Files for ${issueLink(issue)}`);
