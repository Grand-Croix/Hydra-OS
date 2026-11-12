import { describe, expect, it } from 'vitest';
import { CreateSshKeyRequestSchema, SSH_KEY_MAX_LENGTH } from '../index';

const KEY = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKVkht1ZdckTEe2WZwwFgJX+cot8xSf5CAYaYqGtQKJ6';

function issues(name: string, key: string): string[] {
  const result = CreateSshKeyRequestSchema.safeParse({ name, key });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

function keyWithCommentOfLength(length: number): string {
  return `${KEY} ${'c'.repeat(length - KEY.length - 1)}`;
}

describe('CreateSshKeyRequestSchema.name', () => {
  it('accepts 100 characters', () => {
    expect(issues('a'.repeat(100), KEY)).toEqual([]);
  });

  it('applies the cap after trimming', () => {
    expect(issues(` ${'a'.repeat(100)} `, KEY)).toEqual([]);
  });

  it('rejects 101 characters', () => {
    expect(issues('a'.repeat(101), KEY)).toEqual(['Name must be at most 100 characters']);
  });

  it('rejects the 200,000-character name that inflated every organization key listing', () => {
    expect(issues('n'.repeat(200_000), KEY)).toEqual(['Name must be at most 100 characters']);
  });
});

describe('CreateSshKeyRequestSchema.key', () => {
  it('accepts a key whose comment reaches the cap', () => {
    expect(issues('Work laptop', keyWithCommentOfLength(SSH_KEY_MAX_LENGTH))).toEqual([]);
  });

  it('rejects a key one character past the cap', () => {
    expect(issues('Work laptop', keyWithCommentOfLength(SSH_KEY_MAX_LENGTH + 1))).toEqual([
      `SSH key must be at most ${SSH_KEY_MAX_LENGTH} characters`,
    ]);
  });

  it('rejects the 1 MB comment that was stored and handed back out as the public key', () => {
    expect(issues('Work laptop', `${KEY} ${'c'.repeat(1_000_000)}`)).toEqual([
      `SSH key must be at most ${SSH_KEY_MAX_LENGTH} characters`,
    ]);
  });
});
