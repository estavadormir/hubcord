import type { APIEmbed } from 'discord-api-types/v10';
import type { Message } from '../discord';

export const descriptionLimit = 4000;
export const fieldLimit = 1000;

const escapeLinkText = (text: string) => text.replace(/[\\[\]]/g, '\\$&');

export const escapeMarkdown = (value: string) => value.replace(/[\\*_~`|<>[\]]/g, '\\$&');

export const link = (text: string, url: string) => `[${escapeLinkText(text)}](${url})`;

export const names = (items: string[]) =>
  items.length ? items.join(', ').slice(0, fieldLimit) : 'None';

export const date = (iso: string | null) =>
  iso ? `<t:${Math.floor(Date.parse(iso) / 1000)}:D>` : undefined;

export const preview = (text: string, max: number) => {
  const plain = text.replace(/!\[/g, '[');
  return plain.length > max ? `${plain.slice(0, max).trimEnd()}…` : plain;
};

const quiet = (message: Message): Message => ({
  ...message,
  allowed_mentions: { parse: [] },
});

export const embed = (value: APIEmbed) => quiet({ content: '', embeds: [value] });

export const text = (content: string) => quiet({ content, embeds: [] });

export const fitLines = (lines: string[], limit: number, maxLines = lines.length) => {
  const kept: string[] = [];
  for (const line of lines.slice(0, maxLines)) {
    if ([...kept, line].join('\n').length > limit - 20) break;
    kept.push(line);
  }
  const hidden = lines.length - kept.length;
  return [...kept, ...(hidden ? [`and ${hidden} more`] : [])].join('\n');
};
