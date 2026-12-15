import { describe, expect, test } from 'bun:test';
import { issue, milestone, release } from '../../test/helpers';
import {
  createdIssue,
  issueCard,
  issueFiles,
  issueList,
  milestoneLine,
  milestoneList,
  pendingFiles,
  releaseList,
  roadmap,
} from './messages';
import { fitLines, preview, text } from './shared';

const description = (message: ReturnType<typeof text>) => message.embeds?.[0]?.description;

describe('messages', () => {
  test('every message blocks mentions', () => {
    expect(text('@everyone').allowed_mentions).toEqual({ parse: [] });
    expect(issueList([], 'open').allowed_mentions).toEqual({ parse: [] });
  });

  test('fitLines keeps lines that fit and counts the rest', () => {
    expect(fitLines(['a', 'b', 'c'], 100)).toBe('a\nb\nc');
    expect(fitLines(['a', 'b', 'c'], 100, 1)).toBe('a\nand 2 more');
    expect(fitLines(['x'.repeat(50), 'y'.repeat(50)], 80)).toBe(`${'x'.repeat(50)}\nand 1 more`);
  });

  test('issueList links every issue', () => {
    const message = issueList([issue(1), issue(2)], 'closed', 'bug');
    expect(message.embeds?.[0]?.title).toBe('Closed issues labelled bug');
    expect(description(message)).toBe(
      '[#1](https://github.com/acme/widgets/issues/1) Issue 1\n[#2](https://github.com/acme/widgets/issues/2) Issue 2'
    );
    expect(description(issueList([], 'all'))).toBe('No issues found.');
  });

  test('issueCard shows the details', () => {
    const card = issueCard(issue(4, { body: 'x'.repeat(2000) })).embeds?.[0];
    expect(card?.title).toBe('#4 Issue 4');
    expect(card?.description?.endsWith('…')).toBe(true);
    expect(card?.fields?.map((field) => field.value)).toEqual([
      'open',
      'bug',
      'octocat',
      'v1',
      '0',
    ]);
  });

  test('issueCard fills empty details', () => {
    const card = issueCard(issue(5, { body: null, labels: [], assignees: [], milestone: null }))
      .embeds?.[0];
    expect(card?.description).toBeUndefined();
    expect(card?.fields?.map((field) => field.value)).toEqual([
      'open',
      'None',
      'None',
      'None',
      '0',
    ]);
  });

  test('milestones show progress and due dates', () => {
    expect(milestoneLine(milestone(1, { title: 'v[1]' }))).toBe(
      '[v\\[1\\]](https://github.com/acme/widgets/milestone/1) · 75% done · 1 open'
    );
    expect(milestoneLine(milestone(1, { title: 'end\\' }))).toStartWith(
      '[end\\\\](https://github.com/acme/widgets/milestone/1)'
    );
    expect(
      milestoneLine(
        milestone(2, { open_issues: 0, closed_issues: 0, due_on: '2027-01-01T00:00:00Z' })
      )
    ).toContain('0% done · 0 open · due <t:1798761600:D>');
    expect(description(milestoneList([], 'open'))).toBe('No milestones found.');
  });

  test('releases mark the latest and hide drafts', () => {
    const message = releaseList([
      release('v2.0.0-rc.1', { prerelease: true }),
      release('v1.1.0', { name: null, published_at: null }),
      release('v1.0.0'),
      release('v3', { draft: true }),
    ]);
    expect(description(message)?.split('\n')).toEqual([
      '[v2.0.0-rc.1](https://github.com/acme/widgets/releases/tag/v2.0.0-rc.1) · pre-release · <t:1796119200:D>',
      '[v1.1.0](https://github.com/acme/widgets/releases/tag/v1.1.0) · latest',
      '[v1.0.0](https://github.com/acme/widgets/releases/tag/v1.0.0) · <t:1796119200:D>',
    ]);
    expect(description(releaseList([release('v1', { draft: true })]))).toBe('No releases yet.');
  });

  test('roadmap groups open items by status', () => {
    const message = roadmap({
      title: 'Roadmap',
      url: 'https://github.com/users/acme/projects/6',
      statuses: ['Todo', 'Doing', 'Done'],
      items: [
        { status: 'Doing', title: 'B', number: 2, url: 'u2', open: true },
        { status: 'Todo', title: 'A', number: 1, url: 'u1', open: true },
        { status: 'Done', title: 'C', number: 3, url: 'u3', open: false },
        { status: 'No status', title: 'Draft', open: true },
      ],
    }).embeds?.[0];
    expect(message?.description).toBe('3 open items');
    expect(message?.fields).toEqual([
      { name: 'Todo (1)', value: '[#1](u1) A' },
      { name: 'Doing (1)', value: '[#2](u2) B' },
      { name: 'No status (1)', value: 'Draft' },
    ]);
  });

  test('roadmap says when the board is empty', () => {
    const message = roadmap({ title: 'Roadmap', url: 'u', statuses: [], items: [] }).embeds?.[0];
    expect(message?.description).toBe('Nothing open on the board.');
  });

  test('createdIssue links the new issue', () => {
    expect(createdIssue({ issue: issue(9), addedToProject: true }, true).content).toBe(
      'Opened [#9 Issue 9](https://github.com/acme/widgets/issues/9)'
    );
    expect(createdIssue({ issue: issue(9), addedToProject: false }, true).content).toContain(
      'could not be added to the project board'
    );
    expect(createdIssue({ issue: issue(9), addedToProject: false }, false).content).not.toContain(
      'project'
    );
  });

  test('createdIssue adds notes on their own lines', () => {
    expect(
      createdIssue({ issue: issue(9), addedToProject: true }, false, ['First.', 'Second.']).content
    ).toBe('Opened [#9 Issue 9](https://github.com/acme/widgets/issues/9)\nFirst.\nSecond.');
  });

  test('pendingFiles and issueFiles caption the saved files', () => {
    expect(pendingFiles('Crash')).toMatchObject({
      content: 'Files for a new issue: Crash',
      allowed_mentions: { parse: [] },
    });
    expect(issueFiles(issue(9)).content).toBe(
      'Files for [#9 Issue 9](https://github.com/acme/widgets/issues/9)'
    );
  });

  test('preview shows images as plain links', () => {
    expect(preview('See ![shot.png](https://x/1.png)', 100)).toBe(
      'See [shot.png](https://x/1.png)'
    );
  });
});
