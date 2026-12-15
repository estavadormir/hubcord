import { describe, expect, test } from 'bun:test';
import { issueBody } from './body';
import { reporterOf, withoutReporter } from './reporter';

describe('issueBody', () => {
  test('adds the deadline, files and reporter', () => {
    const body = issueBody({
      description: ' Steps \n',
      deadline: '2027-01-15',
      files: [
        { name: 'shot [1].png', url: 'https://hubcord.test/images/1/a.png', image: true },
        { name: 'clip.mov', url: 'https://hubcord.test/images/1/b.mov', image: false },
      ],
      reporter: 'Ana',
    });
    expect(body).toBe(
      [
        'Steps',
        '',
        'Deadline: 2027-01-15',
        '',
        '**Files**',
        '![shot \\[1\\].png](https://hubcord.test/images/1/a.png)',
        '[clip.mov](https://hubcord.test/images/1/b.mov)',
        '',
        '---',
        'Reported on Discord by Ana',
      ].join('\n')
    );
    expect(reporterOf(body)).toBe('Ana');
    expect(withoutReporter(body)).toStartWith('Steps\n\nDeadline: 2027-01-15');
  });

  test('keeps a plain description as it is', () => {
    expect(issueBody({ description: 'Steps', files: [] })).toBe('Steps');
    expect(issueBody({ description: '', files: [], reporter: 'Ana' })).toBe(
      '---\nReported on Discord by Ana'
    );
  });
});
