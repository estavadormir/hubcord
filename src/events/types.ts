import type { Message } from '../discord';

export type Post = {
  channelId: string;
  message: Message;
  edit?: string;
};

export type Plan = () => Promise<Post[]>;

export type EventResult = 'accepted' | 'ignored';
