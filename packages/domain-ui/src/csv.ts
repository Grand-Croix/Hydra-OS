import { buildCsv } from '@repo/utils';
import { downloadText } from './download';

export function downloadCsvText(content: string, filename: string) {
  downloadText(content, filename, 'text/csv;charset=utf-8;');
}

export function downloadCsv(headers: string[], rows: string[][], filename: string) {
  downloadCsvText(buildCsv(headers, rows), filename);
}
