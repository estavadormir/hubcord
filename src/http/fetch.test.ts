import { describe, expect, spyOn, test } from 'bun:test';
import { defaultFetch } from './fetch';

describe('defaultFetch', () => {
  test('passes the request to the global fetch', async () => {
    const global = spyOn(globalThis, 'fetch').mockResolvedValue(new Response('ok'));
    const response = await defaultFetch('https://example.com', { method: 'POST' });
    expect(await response.text()).toBe('ok');
    expect(global).toHaveBeenCalledWith('https://example.com', { method: 'POST' });
    global.mockRestore();
  });
});
