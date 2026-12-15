import type { Choice } from '../discord';
import { byDueDate, type Milestone } from '../github';

export type IssueForm = {
  due?: string;
  messageId?: string;
  label?: string;
};

export const issueFormPrefix = 'issue:';

const noMilestone = 'none';
const shownMilestones = 24;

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

export const formId = ({ due = '', messageId = '', label = '' }: IssueForm) =>
  `${issueFormPrefix}${due}:${messageId}:${label}`;

export const parseDeadline = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return undefined;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.toISOString().startsWith(value) ? value : undefined;
};

export const readFormId = (customId: string): IssueForm => {
  const [due = '', messageId = '', ...label] = customId.slice(issueFormPrefix.length).split(':');
  return {
    due: parseDeadline(due),
    messageId: /^\d{1,20}$/.test(messageId) ? messageId : undefined,
    label: label.join(':') || undefined,
  };
};

export const milestoneChoices = (open: Milestone[], selected?: number): Choice[] => {
  const shown = [...open].sort(byDueDate).slice(0, shownMilestones);
  const picked = shown.find((milestone) => milestone.number === selected)?.number;
  return [
    { label: 'No milestone', value: noMilestone, ...(picked ? {} : { default: true }) },
    ...shown.map((milestone) => ({
      label: milestone.title.slice(0, 100),
      value: String(milestone.number),
      ...(milestone.due_on ? { description: `Due ${milestone.due_on.slice(0, 10)}` } : {}),
      ...(milestone.number === picked ? { default: true } : {}),
    })),
  ];
};

export const chosenMilestone = (value?: string) => {
  if (value === undefined) return undefined;
  return /^\d+$/.test(value) ? Number(value) : null;
};

export const urgencyLabel = (value?: string) => (value ? urgencyLabels[value] : undefined);
