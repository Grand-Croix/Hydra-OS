import { getErrorMessage } from '../../errors';
import { run } from '../../exec';

const NVIDIA_SMI_TIMEOUT_MS = 30_000;
const SPAWN_FAILED_EXIT_CODE = 6;

export interface GpuProbe {
  count: number;
  names: string[];
  exit_code: number;
  error?: string;
}

export async function detectGpus(): Promise<GpuProbe> {
  try {
    const { stdout, stderr, exit_code } = await run('nvidia-smi', ['-L'], { timeout_ms: NVIDIA_SMI_TIMEOUT_MS });
    const names = stdout
      .split('\n')
      .filter((line) => line.startsWith('GPU '))
      .map(gpuName);
    if (exit_code !== 0) {
      return {
        count: names.length,
        names,
        exit_code,
        error: `nvidia-smi failed (exit=${exit_code}): ${stderr.trim()}`,
      };
    }
    return { count: names.length, names, exit_code };
  } catch (error) {
    return {
      count: 0,
      names: [],
      exit_code: SPAWN_FAILED_EXIT_CODE,
      error: `nvidia-smi could not be run: ${getErrorMessage(error)}`,
    };
  }
}

function gpuName(line: string): string {
  return line
    .replace(/^GPU \d+:\s*/, '')
    .replace(/\s*\(UUID:.*\)\s*$/, '')
    .trim();
}
