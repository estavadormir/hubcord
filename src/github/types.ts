export type State = 'open' | 'closed' | 'all';

export type Label = {
  name: string;
};

export type Issue = {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  body: string | null;
  node_id: string;
  comments: number;
  labels: Label[];
  assignees: { login: string }[];
  milestone: { title: string } | null;
  pull_request?: unknown;
};

export type Milestone = {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  open_issues: number;
  closed_issues: number;
  due_on: string | null;
};

export type Release = {
  name: string | null;
  tag_name: string;
  html_url: string;
  published_at: string | null;
  prerelease: boolean;
  draft: boolean;
};

export type ProjectItem = {
  status: string;
  title: string;
  number?: number;
  url?: string;
  open: boolean;
};

export type Project = {
  title: string;
  url: string;
  statuses: string[];
  items: ProjectItem[];
};

export type NewIssue = {
  title: string;
  body: string;
  labels: string[];
};

export type CreatedIssue = {
  issue: Issue;
  addedToProject: boolean;
};
