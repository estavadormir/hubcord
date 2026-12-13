import { describe, expect, test } from 'bun:test';
import { reporterOf, withoutReporter, withReporter } from './reporter';

describe('reporter', () => {
  test('withReporter adds a footer under the body', () => {
    expect(withReporter('Steps', 'Ana')).toBe('Steps\n\n---\nReported on Discord by Ana');
    expect(withReporter('', 'Ana')).toBe('---\nReported on Discord by Ana');
  });

  test('withReporter cleans the name and skips empty names', () => {
    expect(withReporter('Body', ` Ana\n${'x'.repeat(80)} `)).toBe(
      `Body\n\n---\nReported on Discord by Ana ${'x'.repeat(60)}`
    );
    expect(withReporter('Body', '  ')).toBe('Body');
    expect(withReporter('Body')).toBe('Body');
  });

  test('reporterOf reads the footer back', () => {
    expect(reporterOf(withReporter('Steps', 'Ana'))).toBe('Ana');
    expect(reporterOf(withReporter('', 'Ana'))).toBe('Ana');
    expect(reporterOf('Reported on Discord by Bo')).toBe('Bo');
    expect(reporterOf('No footer')).toBeUndefined();
    expect(reporterOf(null)).toBeUndefined();
  });

  test('withoutReporter removes the footer', () => {
    expect(withoutReporter(withReporter('Steps\nmore', 'Ana'))).toBe('Steps\nmore');
    expect(withoutReporter(withReporter('', 'Ana'))).toBe('');
    expect(withoutReporter('Plain body')).toBe('Plain body');
    expect(withoutReporter(null)).toBe('');
  });
});
