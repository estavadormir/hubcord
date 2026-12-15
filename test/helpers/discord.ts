import type { DiscordApi } from '../../src/discord';
import type { ImageStore } from '../../src/images';

export const quietDiscord = (overrides: Partial<DiscordApi> = {}): DiscordApi => ({
  editReply: async () => {},
  postMessage: async () => {},
  postFiles: async () => ({ id: 'posted-1', attachments: [] }),
  editMessage: async () => {},
  getMessage: async () => ({ id: 'message-1', attachments: [] }),
  listMessages: async () => [],
  download: async () => new Blob(['file']),
  registerCommands: async () => {},
  ...overrides,
});

export const quietImages = (overrides: Partial<ImageStore> = {}): ImageStore => ({
  enabled: false,
  save: async () => ({ files: [], skipped: 0 }),
  caption: async () => {},
  find: async () => ({ status: 'missing' }),
  ...overrides,
});
