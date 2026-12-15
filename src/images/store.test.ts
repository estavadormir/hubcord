import { describe, expect, test } from 'bun:test';
import type { APIAttachment } from 'discord-api-types/v10';
import { attachment, quietDiscord, testConfig } from '../../test/helpers';
import type { DiscordApi } from '../discord';
import { createImageStore, maxFileBytes } from './store';

const imagesEnv = {
  DISCORD_BOT_TOKEN: 'bot',
  DISCORD_IMAGE_CHANNEL: '900',
  PUBLIC_URL: 'https://hubcord.test',
};

const savedId = '1500000000000000009';
const file = (id: string, overrides = {}) => attachment(id, overrides) as unknown as APIAttachment;

const setup = (overrides: Partial<DiscordApi> = {}, env = imagesEnv) => {
  let time = 0;
  const reads: string[][] = [];
  const discord = quietDiscord({
    postFiles: async (_channelId, _message, files) => ({
      id: savedId,
      attachments: files.map((upload) => file(upload.name, { filename: upload.name })),
    }),
    getMessage: async (channelId, messageId) => {
      reads.push([channelId, messageId]);
      return { id: messageId, attachments: [file('x', { filename: `${'a'.repeat(32)}.png` })] };
    },
    ...overrides,
  });
  const store = createImageStore(testConfig(env), discord, () => time);
  const tick = (ms: number) => {
    time += ms;
  };
  return { store, reads, tick };
};

const storedName = (url: string) => url.split('/').pop() as string;

describe('createImageStore', () => {
  test('is enabled only with an image channel', () => {
    expect(setup().store.enabled).toBe(true);
    expect(setup({}, {} as typeof imagesEnv).store.enabled).toBe(false);
  });

  test('saves files under random names and links them through hubcord', async () => {
    const posted: string[] = [];
    const { store, reads } = setup({
      postFiles: async (channelId, message, files) => {
        posted.push(channelId, String(message.content), ...files.map((upload) => upload.name));
        return {
          id: savedId,
          attachments: files.map((upload) => file(upload.name, { filename: upload.name })),
        };
      },
    });
    const saved = await store.save(
      [
        file('a', { filename: 'Screen Shot.PNG' }),
        file('b', { filename: 'notes', content_type: undefined }),
      ],
      { content: 'Files' }
    );
    expect(saved.messageId).toBe(savedId);
    expect(saved.skipped).toBe(0);
    expect(saved.files.map((item) => [item.name, item.image])).toEqual([
      ['Screen Shot.PNG', true],
      ['notes', false],
    ]);
    expect(saved.files[0]?.url).toMatch(
      new RegExp(`^https://hubcord\\.test/images/${savedId}/[a-f0-9]{32}\\.png$`)
    );
    expect(storedName(saved.files[1]?.url ?? '')).toMatch(/^[a-f0-9]{32}$/);
    expect(posted.slice(0, 2)).toEqual(['900', 'Files']);
    const first = saved.files[0]?.url ?? '';
    expect(await store.find(savedId, storedName(first))).toEqual({
      status: 'found',
      url: expect.stringContaining(storedName(first)),
    });
    expect(reads).toEqual([]);
  });

  test('skips files over 10 MB and past the tenth', async () => {
    const { store } = setup();
    const files = [
      file('big', { size: maxFileBytes + 1 }),
      ...Array.from({ length: 11 }, (_, index) => file(`f${index}`)),
    ];
    const saved = await store.save(files, {});
    expect(saved.files).toHaveLength(10);
    expect(saved.skipped).toBe(2);
    expect(await store.save([file('big', { size: maxFileBytes + 1 })], {})).toEqual({
      files: [],
      skipped: 1,
    });
  });

  test('refuses to save without an image channel', async () => {
    const { store } = setup({}, {} as typeof imagesEnv);
    await expect(store.save([file('a')], {})).rejects.toThrow('No image channel is set up');
  });

  test('captions the saved files', async () => {
    const edits: unknown[][] = [];
    const { store } = setup({
      editMessage: async (...args) => {
        edits.push(args);
      },
    });
    await store.caption(savedId, { content: 'Files for #1' });
    expect(edits).toEqual([['900', savedId, { content: 'Files for #1' }]]);
  });

  test('find looks up the message and caches it for ten minutes', async () => {
    const { store, reads, tick } = setup();
    const name = `${'a'.repeat(32)}.png`;
    expect(await store.find(savedId, name)).toEqual({ status: 'found', url: expect.any(String) });
    expect(await store.find(savedId, `${'b'.repeat(32)}.png`)).toEqual({ status: 'missing' });
    expect(reads).toEqual([['900', savedId]]);
    tick(10 * 60_000);
    await store.find(savedId, name);
    expect(reads).toHaveLength(2);
  });

  test('find refuses links that hubcord did not make', async () => {
    const { store, reads } = setup();
    expect(await store.find('123', `${'a'.repeat(32)}.png`)).toEqual({ status: 'missing' });
    expect(await store.find(savedId, '../secret.png')).toEqual({ status: 'missing' });
    const off = setup({}, {} as typeof imagesEnv);
    expect(await off.store.find(savedId, `${'a'.repeat(32)}.png`)).toEqual({ status: 'missing' });
    expect(reads).toEqual([]);
  });

  test('find remembers deleted messages and passes on other errors', async () => {
    const { store } = setup({
      getMessage: async (_channelId, messageId) => {
        throw Object.assign(new Error('Discord answered'), {
          status: messageId.endsWith('1') ? 404 : 500,
        });
      },
    });
    const name = 'a'.repeat(32);
    expect(await store.find('1500000000000000001', name)).toEqual({ status: 'missing' });
    expect(await store.find('1500000000000000001', name)).toEqual({ status: 'missing' });
    await expect(store.find('1500000000000000002', name)).rejects.toThrow('Discord answered');
  });

  test('find allows 30 lookups a minute', async () => {
    const { store, reads, tick } = setup();
    const name = 'a'.repeat(32);
    const ids = Array.from({ length: 31 }, (_, index) =>
      String(1500000000000000100n + BigInt(index))
    );
    const results = [];
    for (const id of ids) results.push((await store.find(id, name)).status);
    expect(results.filter((status) => status === 'busy')).toHaveLength(1);
    expect(reads).toHaveLength(30);
    tick(60_000);
    expect((await store.find(ids[30] as string, name)).status).toBe('missing');
  });

  test('find keeps at most 500 messages in memory', async () => {
    const { store, reads, tick } = setup();
    const name = 'a'.repeat(32);
    const id = (index: number) => String(1500000000000001000n + BigInt(index));
    for (let index = 0; index <= 500; index++) {
      if (index % 30 === 0) tick(60_000);
      await store.find(id(index), name);
    }
    expect(reads).toHaveLength(501);
    tick(60_000);
    await store.find(id(500), name);
    expect(reads).toHaveLength(501);
    await store.find(id(0), name);
    expect(reads).toHaveLength(502);
  });
});
