import {
  type APIModalSubmissionComponent,
  ApplicationCommandOptionType,
  ComponentType,
  type ModalSubmitComponent,
} from 'discord-api-types/v10';
import type { State } from '../github';

type Option = {
  name: string;
  type: ApplicationCommandOptionType;
  value?: string | number | boolean;
  focused?: boolean;
  options?: readonly Option[];
};

export type ParsedOptions = {
  subcommand?: string;
  values: Record<string, string | number | boolean>;
  focused?: { name: string; value: string };
};

const states: State[] = ['open', 'closed', 'all'];

export const parseOptions = (options: readonly Option[] = []): ParsedOptions => {
  const subcommand = options.find(
    (option) => option.type === ApplicationCommandOptionType.Subcommand
  );
  const leaves = subcommand ? (subcommand.options ?? []) : options;
  const focused = leaves.find((option) => option.focused);
  return {
    subcommand: subcommand?.name,
    values: Object.fromEntries(
      leaves.flatMap((option) => (option.value === undefined ? [] : [[option.name, option.value]]))
    ),
    focused: focused ? { name: focused.name, value: String(focused.value ?? '') } : undefined,
  };
};

export const stringValue = (values: ParsedOptions['values'], name: string) => {
  const value = values[name];
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
};

export const stateValue = (values: ParsedOptions['values']): State => {
  const value = values.state;
  return states.find((state) => state === value) ?? 'open';
};

const fieldsOf = (component: APIModalSubmissionComponent): ModalSubmitComponent[] => {
  if (component.type === ComponentType.Label) return [component.component];
  if (component.type === ComponentType.ActionRow) return component.components;
  return [];
};

const valuesOf = (field: ModalSubmitComponent): string[] => {
  if ('values' in field) return field.values;
  return typeof field.value === 'string' ? [field.value] : [];
};

export const modalValues = (components: APIModalSubmissionComponent[]) =>
  Object.fromEntries(
    components.flatMap(fieldsOf).map((field) => [field.custom_id, valuesOf(field)])
  ) as Record<string, string[] | undefined>;
