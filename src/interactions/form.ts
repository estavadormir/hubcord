import type { Choice, Suggestion } from '../discord';
import { byDueDate, type Milestone } from '../github';

export type IssueForm = {
  due?: string;
  messageId?: string;
  milestone?: number | null;
};

export const issueFormPrefix = 'issue:';

export const noMilestone = 'none';
const maxSuggestions = 25;

export const typeChoices: Choice[] = [
  { label: 'Bug', value: 'bug', description: "Something isn't working" },
  { label: 'Feature', value: 'enhancement', description: 'New feature or request' },
  { label: 'Question', value: 'question', description: 'Further information is requested' },
  { label: 'Docs', value: 'documentation', description: 'Improvements or additions to docs' },
];

const urgencyLabels: Record<string, string | undefined> = {
  urgent: 'priority: urgent',
  high: 'priority: high',
  low: 'priority: low',
};

export const urgencyChoices: Choice[] = [
  { label: 'Urgent', value: 'urgent', description: 'Drop other work for this' },
  { label: 'High', value: 'high', description: 'Next in line' },
  { label: 'Normal', value: 'normal', default: true },
  { label: 'Low', value: 'low', description: 'When there is time' },
];

const milestonePart = (milestone?: number | null) =>
  milestone === null ? noMilestone : (milestone ?? '');

export const formId = ({ due = '', messageId = '', milestone }: IssueForm) =>
  `${issueFormPrefix}${due}:${messageId}:${milestonePart(milestone)}`;

export const milestoneValue = (value: string) => {
  if (value === noMilestone) return null;
  return /^\d{1,10}$/.test(value) ? Number(value) : undefined;
};

export const parseDeadline = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().startsWith(value) ? value : undefined;
};

export const readFormId = (customId: string): IssueForm => {
  const [due = '', messageId = '', milestone = ''] = customId
    .slice(issueFormPrefix.length)
    .split(':');
  return {
    due: parseDeadline(due),
    messageId: /^\d{1,20}$/.test(messageId) ? messageId : undefined,
    milestone: milestoneValue(milestone),
  };
};

const suggestion = (milestone: Milestone): Suggestion => ({
  name: `${milestone.title.slice(0, 80)}${milestone.due_on ? ` (due ${milestone.due_on.slice(0, 10)})` : ''}`,
  value: String(milestone.number),
});

export const milestoneSuggestions = (
  open: Milestone[],
  search: string,
  offerNone: boolean
): Suggestion[] => {
  const none: Suggestion[] = offerNone ? [{ name: 'No milestone', value: noMilestone }] : [];
  const matching = [...open]
    .sort(byDueDate)
    .filter((milestone) => milestone.title.toLowerCase().includes(search))
    .map(suggestion);
  return [...none, ...matching].slice(0, maxSuggestions);
};

export const findMilestone = (open: Milestone[], value: string) => {
  const number = milestoneValue(value);
  if (number === null) return null;
  return open.find(
    (milestone) =>
      milestone.number === number || milestone.title.toLowerCase() === value.toLowerCase()
  )?.number;
};

export const typeLabel = (value?: string) =>
  typeChoices.find((choice) => choice.value === value)?.value;

export const urgencyLabel = (value?: string) => (value ? urgencyLabels[value] : undefined);
