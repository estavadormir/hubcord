import { describe, expect, test } from 'bun:test';
import { closingNumbers } from './closing';

describe('closingNumbers', () => {
  test('finds every GitHub closing keyword', () => {
    const text =
      'Closes #1, fixes #2. Resolved: #3\nfix #4 close #5 resolves #6 fixed #7 closed #8 resolve #9';
    expect(closingNumbers(text, 'acme/widgets')).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  test('keeps references to the same repository only', () => {
    expect(closingNumbers('Fixes acme/widgets#4 and fixes other/repo#5', 'Acme/Widgets')).toEqual([
      4,
    ]);
  });

  test('ignores plain mentions', () => {
    expect(closingNumbers('See #4, related to #5, prefix#6', 'acme/widgets')).toEqual([]);
  });
});
