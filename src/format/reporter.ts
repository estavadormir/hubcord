const prefix = 'Reported on Discord by ';
const footer = /(?:(?:^|\n)\s*-{3}\s*\n+)?\s*Reported on Discord by (.+?)\s*$/;

const cleanName = (name: string) => name.replace(/\s+/g, ' ').trim().slice(0, 64);

export const withReporter = (body: string, reporter?: string) => {
  const name = reporter ? cleanName(reporter) : '';
  if (!name) return body;
  return [body.trim(), `---\n${prefix}${name}`].filter(Boolean).join('\n\n');
};

export const reporterOf = (body: string | null) => body?.match(footer)?.[1];

export const withoutReporter = (body: string | null) => (body ?? '').replace(footer, '').trim();
