import { describe, expect, test } from 'bun:test';
import { testConfig } from '../../test/helpers';
import { commandsFor, createIssueFromMessage } from './commands';

type Option = { name: string; options?: Option[] };

const names = (env = {}) => commandsFor(testConfig(env)).map((command) => command.name);

describe('commandsFor', () => {
  test('registers the issue, milestone, release and message commands', () => {
    expect(names()).toEqual(['issue', 'milestones', 'releases', createIssueFromMessage]);
  });

  test('issue new takes a milestone and a deadline', () => {
    const [issue] = commandsFor(testConfig()) as { options: Option[] }[];
    const create = issue?.options.find((option) => option.name === 'new');
    expect(create?.options?.map((option) => option.name)).toEqual(['milestone', 'due']);
  });

  test('adds the roadmap when a project is set', () => {
    expect(names({ GITHUB_PROJECT: 'acme/6' })).toContain('roadmap');
  });
});
