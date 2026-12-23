import type { Config } from '../config';

const collaborators = ['OWNER', 'MEMBER', 'COLLABORATOR'];

export const trusted = (config: Config, association: string) =>
  config.discord.postIssuesFrom === 'anyone' || collaborators.includes(association);
