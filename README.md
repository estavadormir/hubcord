# hubcord

[![Coverage](https://codecov.io/github/estavadormir/hubcord/branch/main/graph/badge.svg)](https://app.codecov.io/github/estavadormir/hubcord)

Use GitHub from Discord. Open issues and check milestones, releases and your project board with slash commands, and get new issues, releases and merges posted to your channels.

## Commands

| Command                                   | What it does                                                                                    |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `/issue new`                              | Opens a form and creates an issue. Pick a milestone with `milestone` and a deadline with `due`. |
| `/issue list`                             | Lists open, closed or all issues, optionally by label.                                          |
| `/issue view`                             | Shows one issue.                                                                                |
| `/milestones`                             | Shows milestones with progress and due dates.                                                   |
| `/releases`                               | Shows the latest releases.                                                                      |
| `/roadmap`                                | Shows open items on your GitHub project, grouped by status.                                     |
| Right-click a message, Apps, Create issue | Turns a message into an issue.                                                                  |

Replies are only visible to the person who asked, unless you set `PUBLIC_REPLIES=true`.

Issues opened from Discord end with a line saying who reported them.

## The issue form

- Title and description.
- Type: Bug, Feature, Question or Docs. It adds the label `bug`, `enhancement`, `question` or `documentation`.
- Urgency: Urgent, High, Normal or Low. It adds the label `priority: urgent`, `priority: high` or `priority: low`. Normal adds no label.
- Files: up to 10 screenshots or recordings of 10 MB each, when `DISCORD_IMAGE_CHANNEL` is set.
- Milestone: `/issue new milestone:` suggests the open milestones as you type. Without it, `GITHUB_MILESTONE` decides. Discord allows only 5 fields in a form, so the milestone is picked in the command.
- Deadline: `/issue new due:2027-01-15` adds `Deadline: 2027-01-15` to the issue. GitHub issues have no due date of their own.

Discord deletes form uploads after a while, and its file links expire. So hubcord posts the files in `DISCORD_IMAGE_CHANNEL` and links them in the issue as `https://your-domain/images/...`. These links always open a fresh copy from Discord, and images show inside the issue. Anyone with a link can open that file, and the links work while hubcord runs and the post in Discord exists.

Create issue on a message copies the message's files too.

## Channel posts

| GitHub event                    | Posted in                 | What it shows                                                     |
| ------------------------------- | ------------------------- | ----------------------------------------------------------------- |
| A new issue                     | `DISCORD_ISSUE_CHANNEL`   | Title, who reported it, labels, milestone, assignees, details.    |
| An issue closed or reopened     | `DISCORD_ISSUE_CHANNEL`   | Who did it and why, as a reply to the issue's post.               |
| An issue deleted                | `DISCORD_ISSUE_CHANNEL`   | Who deleted it, as a reply; the issue's post loses its details.   |
| A comment on an issue           | `DISCORD_ISSUE_CHANNEL`   | Who commented and the start of the comment, as a reply.           |
| A published release             | `DISCORD_RELEASE_CHANNEL` | Name, tag, author and notes.                                      |
| A pull request merged into main | `DISCORD_MERGE_CHANNEL`   | Description, who merged it, issues it closes, milestone progress. |

To reply, the bot looks for its own post about the issue in the last 500 messages of the channel, and remembers it until it restarts. If it cannot find one, or cannot read the channel's history, it posts a normal message instead. Comments on pull requests, comments from bots, and edited or deleted comments are not posted.

Channel posts never ping anyone. Issues and comments are posted only when they come from the repository's owner, members or collaborators, unless you set `POST_ISSUES_FROM=anyone`. On a public repository, anyone can open an issue, and issue forms can add labels for them.

## Setup

1. Create an app in the [Discord Developer Portal](https://discord.com/developers/applications). Copy the application ID and public key, and reset the bot token to get one.
2. Add the app to your server: `https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=applications.commands`
3. Create a GitHub token for your repository:
   - A fine-grained token for that repository only, with Issues read and write, Contents read and Pull requests read.
   - For `/roadmap` with a project on a personal account, use a classic token with the `repo` and `project` scopes. GitHub does not let fine-grained tokens read personal projects.
   - To add every new issue to a project without that, turn on the project's built-in Auto-add to project workflow, with the filter `is:issue`.
4. Deploy hubcord with the variables below. It registers the slash commands when it starts.
5. In the Discord Developer Portal, set the Interactions Endpoint URL to `https://your-domain/interactions`.

To post in channels as well:

1. Add the bot to your server with only the permissions it needs (view channels, send messages, embed links, read message history, which lets updates reply under an issue's post): `https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=bot+applications.commands&permissions=84992`
2. Copy the channel IDs: turn on Developer Mode in Discord, then right-click a channel and choose Copy Channel ID.
3. Create a long random secret, for example with `openssl rand -hex 32`.
4. In your repository on GitHub, open Settings, Webhooks, Add webhook:
   - Payload URL: `https://your-domain/github`
   - Content type: `application/json`
   - Secret: the secret from step 3
   - Events: choose "Let me select individual events", then only Issues, Issue comments, Pull requests and Releases
5. Set `GITHUB_WEBHOOK_SECRET` and the channel variables below, then redeploy.

To save files from the issue form:

1. Create a channel for the files. It can be private, as long as the bot can see it.
2. Add the bot with these permissions instead (view channels, send messages, embed links, attach files, read message history): `https://discord.com/oauth2/authorize?client_id=YOUR_APPLICATION_ID&scope=bot+applications.commands&permissions=117760`
3. Set `DISCORD_IMAGE_CHANNEL` to the channel ID, and `PUBLIC_URL` to hubcord's address unless you deploy on Railway, then redeploy.

## Variables

| Name                      | Required | Example                       | What it does                                                        |
| ------------------------- | -------- | ----------------------------- | ------------------------------------------------------------------- |
| `DISCORD_APPLICATION_ID`  | yes      | `123456789012345678`          | Your Discord app.                                                   |
| `DISCORD_PUBLIC_KEY`      | yes      | `a1b2...`                     | Checks that requests come from Discord.                             |
| `DISCORD_GUILD_ID`        | yes      | `123456789012345678`          | The only server hubcord answers.                                    |
| `DISCORD_BOT_TOKEN`       | no       |                               | Registers the slash commands on start and posts in channels.        |
| `DISCORD_WRITE_ROLE_IDS`  | no       | `111,222`                     | Roles allowed to open issues. Everyone in the server can if empty.  |
| `PUBLIC_REPLIES`          | no       | `true`                        | Show replies to the whole channel.                                  |
| `GITHUB_TOKEN`            | yes      |                               | Token for the GitHub API.                                           |
| `GITHUB_REPOSITORY`       | yes      | `octocat/hello-world`         | The repository to work with.                                        |
| `GITHUB_ASSIGNEES`        | no       | `octocat`                     | Assign new issues to these people.                                  |
| `GITHUB_LABELS`           | no       | `from-discord`                | Add these labels to new issues.                                     |
| `GITHUB_MILESTONE`        | no       | `current` or `4`              | Milestone for new issues. `current` picks the open one due soonest. |
| `GITHUB_PROJECT`          | no       | `octocat/6`                   | Project for `/roadmap` and new issues, as owner and number.         |
| `GITHUB_WEBHOOK_SECRET`   | no       |                               | Checks that webhook deliveries come from GitHub.                    |
| `DISCORD_ISSUE_CHANNEL`   | no       | `111`                         | Post new issues, their updates and comments here.                   |
| `DISCORD_RELEASE_CHANNEL` | no       | `333`                         | Post published releases here.                                       |
| `DISCORD_MERGE_CHANNEL`   | no       | `333`                         | Post pull requests merged into the default branch here.             |
| `DISCORD_IMAGE_CHANNEL`   | no       | `444`                         | Save files from the issue form here.                                |
| `PUBLIC_URL`              | no       | `https://hubcord.example.com` | hubcord's address, for file links. Railway fills it in.             |
| `POST_ISSUES_FROM`        | no       | `anyone`                      | Who can have their issues posted. `collaborators` by default.       |
| `PORT`                    | no       | `3000`                        | Port to listen on.                                                  |

Channel posts need `DISCORD_BOT_TOKEN` and `GITHUB_WEBHOOK_SECRET`. Files need `DISCORD_BOT_TOKEN` and `PUBLIC_URL`.

## Development

```bash
bun install
bun run dev
bun test src
bun run test:e2e
bun run check
```

API docs are served at `/openapi`.

## License

[MIT](LICENSE)
