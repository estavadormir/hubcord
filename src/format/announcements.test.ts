import { describe, expect, test } from 'bun:test';
import { issue, milestone, pullRequest, release } from '../../test/helpers';
import {
  afterMerge,
  issueAnnouncement,
  mergeAnnouncement,
  releaseAnnouncement,
} from './announcements';
import { withReporter } from './reporter';

const firstEmbed = (message: ReturnType<typeof issueAnnouncement>) => message.embeds?.[0];

const fieldValues = (message: ReturnType<typeof issueAnnouncement>) =>
  Object.fromEntries((firstEmbed(message)?.fields ?? []).map((field) => [field.name, field.value]));

describe('announcements', () => {
  test('a new issue shows the Discord reporter and hides the footer', () => {
    const message = issueAnnouncement(issue(12, { body: withReporter('It crashes', 'Ana') }));
    expect(message.allowed_mentions).toEqual({ parse: [] });
    expect(firstEmbed(message)).toMatchObject({
      author: { name: 'New issue' },
      title: '#12 Issue 12',
      url: 'https://github.com/acme/widgets/issues/12',
      description: 'It crashes',
    });
    expect(fieldValues(message)).toEqual({
      'Reported by': 'Ana on Discord',
      Labels: 'bug',
      Milestone: 'v1',
      Assignees: 'octocat',
    });
  });

  test('a new issue from GitHub shows the GitHub author', () => {
    expect(fieldValues(issueAnnouncement(issue(1)))['Reported by']).toBe('octocat on GitHub');
    const empty = issueAnnouncement(
      issue(2, { user: null, body: null, labels: [], assignees: [], milestone: null })
    );
    expect(fieldValues(empty)).toMatchObject({
      'Reported by': 'Someone on GitHub',
      Labels: 'None',
      Milestone: 'None',
    });
    expect(firstEmbed(empty)?.description).toBeUndefined();
  });

  test('a release shows the notes, tag and author', () => {
    const message = releaseAnnouncement(release('v1.2.0', { name: 'Version 1.2' }));
    expect(firstEmbed(message)).toMatchObject({
      author: { name: 'New release' },
      title: 'Version 1.2',
      description: 'Notes for v1.2.0',
    });
    expect(fieldValues(message)).toEqual({ Tag: 'v1.2.0', 'Published by': 'octocat' });
  });

  test('a pre-release without notes or author still posts', () => {
    const message = releaseAnnouncement(
      release('v2.0.0-rc.1', { name: null, body: null, author: null, prerelease: true })
    );
    expect(firstEmbed(message)).toMatchObject({
      author: { name: 'New pre-release' },
      title: 'v2.0.0-rc.1',
    });
    expect(firstEmbed(message)?.description).toBeUndefined();
    expect(fieldValues(message)['Published by']).toBe('GitHub');
  });

  test('afterMerge counts issues that are still closing as closed', () => {
    const beta = milestone(4, { open_issues: 10, closed_issues: 10 });
    const closing = [
      issue(1, { milestone: beta }),
      issue(2, { milestone: beta, state: 'closed' }),
      issue(3, { milestone: milestone(5) }),
    ];
    expect(afterMerge(beta, closing)).toMatchObject({ open_issues: 9, closed_issues: 11 });
    expect(
      afterMerge(milestone(6, { open_issues: 0 }), [issue(7, { milestone: milestone(6) })])
    ).toMatchObject({
      open_issues: 0,
      closed_issues: 4,
    });
  });

  test('a merge lists the issues it closes and their milestones', () => {
    const beta = milestone(4, { title: 'Beta', open_issues: 3, closed_issues: 1 });
    const message = mergeAnnouncement(pullRequest(9, { body: 'Release notes', milestone: beta }), [
      issue(3, { milestone: beta }),
      issue(5, { milestone: beta }),
    ]);
    expect(firstEmbed(message)).toMatchObject({
      author: { name: 'Merged into main' },
      title: '#9 Pull request 9',
      url: 'https://github.com/acme/widgets/pull/9',
      description: 'Release notes',
    });
    expect(fieldValues(message)).toEqual({
      'Merged by': 'octocat',
      'Closes (2)':
        '[#3](https://github.com/acme/widgets/issues/3) Issue 3\n[#5](https://github.com/acme/widgets/issues/5) Issue 5',
      Milestones: '[Beta](https://github.com/acme/widgets/milestone/4) · 75% done · 1 open',
    });
  });

  test('a merge without closed issues shows only what it has', () => {
    const plain = mergeAnnouncement(pullRequest(9, { body: null, merged_by: null }), []);
    expect(fieldValues(plain)).toEqual({ 'Merged by': 'hubot' });
    expect(firstEmbed(plain)?.description).toBeUndefined();
    const nobody = mergeAnnouncement(pullRequest(9, { merged_by: null, user: null }), []);
    expect(fieldValues(nobody)['Merged by']).toBe('Someone');
  });
});
