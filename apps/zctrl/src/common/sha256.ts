import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

// Streams the file so large artifacts (e.g. the agent bundle) never load fully into
// memory; rejects with the underlying fs error (ENOENT included) for a missing file.
export async function sha256OfFile(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return hash.digest('hex');
}
