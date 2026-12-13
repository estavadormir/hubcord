const keywords =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+(?:([\w.-]+\/[\w.-]+))?#(\d+)/gi;

export const closingNumbers = (text: string, repository: string) =>
  [...text.matchAll(keywords)]
    .filter(([, repo]) => !repo || repo.toLowerCase() === repository.toLowerCase())
    .map(([, , number]) => Number(number));
