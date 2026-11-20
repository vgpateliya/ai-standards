import { readFileSync, writeFileSync } from 'node:fs';
import { parse, stringify } from 'yaml';

export class YamlFileError extends Error {
  constructor(file: string, reason: string) {
    super(`${file}: ${reason}`);
    this.name = 'YamlFileError';
  }
}

export function readYamlFile<T>(file: string): T {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    throw new YamlFileError(file, code === 'ENOENT' ? 'file not found' : `cannot read file (${(e as Error).message})`);
  }
  try {
    return parse(text) as T;
  } catch (e) {
    throw new YamlFileError(file, `invalid YAML (${(e as Error).message.split('\n')[0]})`);
  }
}

export function writeYamlFile(file: string, data: unknown): void {
  writeFileSync(file, stringify(data), 'utf8');
}
