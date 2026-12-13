import {
  type APIInteractionResponse,
  type APILabelComponent,
  ComponentType,
  InteractionResponseType,
  MessageFlags,
  TextInputStyle,
} from 'discord-api-types/v10';

export type ModalDraft = {
  customId: string;
  title?: string;
  body?: string;
};

export const pong = (): APIInteractionResponse => ({ type: InteractionResponseType.Pong });

export const reply = (content: string): APIInteractionResponse => ({
  type: InteractionResponseType.ChannelMessageWithSource,
  data: { content, flags: MessageFlags.Ephemeral, allowed_mentions: { parse: [] } },
});

export const deferred = (ephemeral: boolean): APIInteractionResponse => ({
  type: InteractionResponseType.DeferredChannelMessageWithSource,
  data: ephemeral ? { flags: MessageFlags.Ephemeral } : {},
});

export const choices = (items: string[]): APIInteractionResponse => ({
  type: InteractionResponseType.ApplicationCommandAutocompleteResult,
  data: { choices: items.map((item) => ({ name: item, value: item })) },
});

const textField = (
  label: string,
  customId: string,
  style: TextInputStyle,
  maxLength: number,
  required: boolean,
  value?: string
): APILabelComponent => ({
  type: ComponentType.Label,
  label,
  component: {
    type: ComponentType.TextInput,
    custom_id: customId,
    style,
    max_length: maxLength,
    required,
    ...(value ? { value: value.slice(0, maxLength) } : {}),
  },
});

export const issueModal = ({ customId, title, body }: ModalDraft): APIInteractionResponse => ({
  type: InteractionResponseType.Modal,
  data: {
    custom_id: customId,
    title: 'New issue',
    components: [
      textField('Title', 'title', TextInputStyle.Short, 256, true, title),
      textField('Description', 'body', TextInputStyle.Paragraph, 4000, false, body),
    ],
  },
});
