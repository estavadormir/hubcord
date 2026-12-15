import type { SavedFile } from '../images';
import { withReporter } from './reporter';
import { link } from './shared';

export type IssueDraft = {
  description: string;
  deadline?: string;
  files: SavedFile[];
  reporter?: string;
};

const fileLine = (file: SavedFile) => `${file.image ? '!' : ''}${link(file.name, file.url)}`;

export const issueBody = ({ description, deadline, files, reporter }: IssueDraft) =>
  withReporter(
    [
      description.trim(),
      deadline ? `Deadline: ${deadline}` : '',
      files.length ? ['**Files**', ...files.map(fileLine)].join('\n') : '',
    ]
      .filter(Boolean)
      .join('\n\n'),
    reporter
  );
