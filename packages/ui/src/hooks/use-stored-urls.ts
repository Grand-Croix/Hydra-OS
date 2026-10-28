import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from 'react';

function readUrlList(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

/** A URL list persisted in localStorage under `key` and kept in sync across tabs. */
export function useStoredUrls(key: string): [string[], Dispatch<SetStateAction<string[]>>] {
  const [urls, setUrls] = useState<string[]>(() => readUrlList(key));

  const isInitialMount = useRef(true);
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    try {
      window.localStorage.setItem(key, JSON.stringify(urls));
    } catch (error) {
      console.info(`Failed to persist ${key}`, error);
    }
  }, [key, urls]);

  useEffect(() => {
    const handler = (e: StorageEvent) => {
      if (e.key === key) setUrls(readUrlList(key));
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }, [key]);

  return [urls, setUrls];
}
