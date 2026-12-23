export type State = 'open' | 'closed' | 'all';

export type Label = {
  name: string;
};

export type User = {
  login: string;
  type?: string;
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

export type Issue = {
  number: number;
  title: string;
  html_url: string;
  state: 'open' | 'closed';
  body: string | null;
  node_id: string;
  comments: number;
  created_at: string;
  user: User | null;
  author_association: string;
  labels: Label[];
  assignees: User[];
  milestone: Milestone | null;
  state_reason?: string | null;
  pull_request?: unknown;
};

export type Release = {
  name: string | null;
  tag_name: string;
  html_url: string;
  body: string | null;
  author: User | null;
  published_at: string | null;
  prerelease: boolean;
  draft: boolean;
};

export type PullRequest = {
  number: number;
  title: string;
  html_url: string;
  body: string | null;
  merged: boolean;
  merged_by: User | null;
  user: User | null;
  base: { ref: string };
  milestone: Milestone | null;
};

export type Repository = {
  full_name: string;
  default_branch: string;
};

export type IssueUpdate = 'closed' | 'reopened' | 'deleted';

export type IssuesEvent = {
  action: string;
  issue: Issue;
  label?: Label;
  sender?: User;
  repository: Repository;
};

export type Comment = {
  html_url: string;
  body: string | null;
  user: User | null;
  author_association: string;
};

export type IssueCommentEvent = {
  action: string;
  issue: Issue;
  comment: Comment;
  repository: Repository;
};

export type ReleaseEvent = {
  action: string;
  release: Release;
  repository: Repository;
};

export type PullRequestEvent = {
  action: string;
  pull_request: PullRequest;
  repository: Repository;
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
  milestone?: number | null;
};

export type CreatedIssue = {
  issue: Issue;
  addedToProject: boolean;
};
