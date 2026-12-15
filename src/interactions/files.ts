import type { APIAttachment } from 'discord-api-types/v10';
import { pendingFiles } from '../format';
import type { Saved } from '../images';
import type { Deps } from './types';

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const copyFiles = async (
  deps: Deps,
  channelId: string,
  messageId: string,
  notes: string[]
): Promise<APIAttachment[]> => {
  try {
    return (await deps.discord.getMessage(channelId, messageId)).attachments;
  } catch (error) {
    console.warn('Could not read the files of the message', error);
    notes.push('The files in the message could not be copied.');
    return [];
  }
};

export const saveFiles = async (
  deps: Deps,
  files: APIAttachment[],
  title: string,
  notes: string[]
): Promise<Saved> => {
  if (!files.length) return { files: [], skipped: 0 };
  try {
    const saved = await deps.images.save(files, pendingFiles(title));
    if (saved.skipped) {
      notes.push(
        `Left out ${plural(saved.skipped, 'file')}: an issue takes up to 10 files of 10 MB each.`
      );
    }
    return saved;
  } catch (error) {
    console.warn('Could not save the files', error);
    notes.push('The files could not be saved.');
    return { files: [], skipped: 0 };
  }
};
