export const projectQuery = `
query ($owner: String!, $number: Int!, $after: String) {
  repositoryOwner(login: $owner) {
    ... on ProjectV2Owner {
      projectV2(number: $number) {
        id
        title
        url
        field(name: "Status") {
          ... on ProjectV2SingleSelectField {
            options {
              name
            }
          }
        }
        items(first: 100, after: $after) {
          pageInfo {
            hasNextPage
            endCursor
          }
          nodes {
            status: fieldValueByName(name: "Status") {
              ... on ProjectV2ItemFieldSingleSelectValue {
                name
              }
            }
            content {
              ... on Issue {
                title
                number
                url
                state
              }
              ... on PullRequest {
                title
                number
                url
                state
              }
              ... on DraftIssue {
                title
              }
            }
          }
        }
      }
    }
  }
}
`;

export const projectIdQuery = `
query ($owner: String!, $number: Int!) {
  repositoryOwner(login: $owner) {
    ... on ProjectV2Owner {
      projectV2(number: $number) {
        id
      }
    }
  }
}
`;

export const addToProjectMutation = `
mutation ($project: ID!, $content: ID!) {
  addProjectV2ItemById(input: { projectId: $project, contentId: $content }) {
    item {
      id
    }
  }
}
`;

export const pullRequestClosingQuery = `
query ($owner: String!, $repo: String!, $number: Int!) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      closingIssuesReferences(first: 50) {
        nodes {
          number
        }
      }
      commits(first: 250) {
        nodes {
          commit {
            message
          }
        }
      }
    }
  }
}
`;
