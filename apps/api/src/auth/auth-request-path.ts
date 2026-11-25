// forms that a URL parser rewrites, or that a later decoder could read as another path
const REINTERPRETABLE = /\\|%2e|%2f|%5c|\/\/|(?:^|\/)\.{1,2}(?:\/|$)/i;

function requestPath(rawUrl: string): string {
  const queryStart = rawUrl.indexOf('?');
  return queryStart === -1 ? rawUrl : rawUrl.slice(0, queryStart);
}

function parsedPathname(url: string): string | null {
  return URL.canParse(url) ? new URL(url).pathname : null;
}

// the auth library routes on the URL-parsed pathname, not on the raw path that express matches
export function isCanonicalAuthRequestPath(rawUrl: string): boolean {
  const path = requestPath(rawUrl);
  if (!path.startsWith('/') || REINTERPRETABLE.test(path)) return false;
  return parsedPathname(`http://localhost${path}`) === path;
}

// the library builds its URL from the Host and X-Forwarded-Proto headers too, so compare what it receives
export function libraryRoutesOnRequestPath(libraryUrl: string, rawUrl: string): boolean {
  return parsedPathname(libraryUrl) === requestPath(rawUrl);
}
