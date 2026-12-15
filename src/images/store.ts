import type { APIAttachment } from 'discord-api-types/v10';
import type { Config } from '../config';
import type { DiscordApi, Message } from '../discord';
import { isNotFound } from '../github';

export type SavedFile = {
  name: string;
  url: string;
  image: boolean;
};

export type Saved = {
  messageId?: string;
  files: SavedFile[];
  skipped: number;
};

export type Found = { status: 'found'; url: string } | { status: 'missing' } | { status: 'busy' };

export type ImageStore = {
  enabled: boolean;
  save: (files: APIAttachment[], message: Message) => Promise<Saved>;
  caption: (messageId: string, message: Message) => Promise<void>;
  find: (messageId: string, name: string) => Promise<Found>;
};

export const maxFiles = 10;
export const maxFileBytes = 10 * 1024 * 1024;

const cacheMs = 10 * 60_000;
const maxCached = 500;
const lookupsPerMinute = 30;
const messageIdPattern = /^\d{17,20}$/;
const storedNamePattern = /^[a-f0-9]{32}(\.[a-z0-9]{1,8})?$/;

const extension = (filename: string) => filename.toLowerCase().match(/\.[a-z0-9]{1,8}$/)?.[0] ?? '';

const randomName = () => crypto.randomUUID().replaceAll('-', '');

export const createImageStore = (
  config: Config,
  discord: DiscordApi,
  now: () => number = Date.now
): ImageStore => {
  const channelId = config.discord.imageChannelId;
  const cache = new Map<string, { at: number; urls: Map<string, string> }>();
  let window = { start: Number.NEGATIVE_INFINITY, used: 0 };

  const channel = () => {
    if (!channelId) throw new Error('No image channel is set up');
    return channelId;
  };

  const remember = (messageId: string, attachments: APIAttachment[]) => {
    cache.delete(messageId);
    if (cache.size >= maxCached) cache.delete(cache.keys().next().value as string);
    cache.set(messageId, {
      at: now(),
      urls: new Map(attachments.map((attachment) => [attachment.filename, attachment.url])),
    });
  };

  const canLookUp = () => {
    if (now() - window.start >= 60_000) window = { start: now(), used: 0 };
    window.used += 1;
    return window.used <= lookupsPerMinute;
  };

  const save = async (files: APIAttachment[], message: Message): Promise<Saved> => {
    const fitting = files.filter((file) => file.size <= maxFileBytes).slice(0, maxFiles);
    const skipped = files.length - fitting.length;
    if (!fitting.length) return { files: [], skipped };
    const uploads = await Promise.all(
      fitting.map(async (file) => ({
        name: `${randomName()}${extension(file.filename)}`,
        original: file.filename,
        image: Boolean(file.content_type?.startsWith('image/')),
        data: await discord.download(file.url),
      }))
    );
    const posted = await discord.postFiles(
      channel(),
      message,
      uploads.map(({ name, data }) => ({ name, data }))
    );
    remember(posted.id, posted.attachments);
    return {
      messageId: posted.id,
      skipped,
      files: uploads.map((upload) => ({
        name: upload.original,
        image: upload.image,
        url: `${config.publicUrl}/images/${posted.id}/${upload.name}`,
      })),
    };
  };

  const lookUp = async (messageId: string) => {
    const message = await discord.getMessage(channel(), messageId).catch((error: unknown) => {
      if (isNotFound(error)) return undefined;
      throw error;
    });
    remember(messageId, message?.attachments ?? []);
  };

  const find = async (messageId: string, name: string): Promise<Found> => {
    if (!channelId || !messageIdPattern.test(messageId) || !storedNamePattern.test(name)) {
      return { status: 'missing' };
    }
    const cached = cache.get(messageId);
    if (!cached || now() - cached.at >= cacheMs) {
      if (!canLookUp()) return { status: 'busy' };
      await lookUp(messageId);
    }
    const url = cache.get(messageId)?.urls.get(name);
    return url ? { status: 'found', url } : { status: 'missing' };
  };

  return {
    enabled: Boolean(channelId),
    save,
    caption: (messageId, message) => discord.editMessage(channel(), messageId, message),
    find,
  };
};
