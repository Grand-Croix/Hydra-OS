import type { ResolvedAddress } from '@hydrahost/plugin-sdk';
import type { GeocodingSuggestion } from '@repo/api-client';
import { Input } from '@repo/ui/components/input';
import { Label } from '@repo/ui/components/label';
import { getErrorMessage } from '@repo/utils';
import { useId, useRef, useState } from 'react';

import { tsr } from '~/lib/api';

const MIN_QUERY_LENGTH = 3;

// crypto.randomUUID throws outside a secure context, and boss is sometimes served over http
function newSessionToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function browserTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export interface AddressAutocompleteProps {
  /** Receives address parts to write into the form. A pick can call it up to three times. */
  onResolved: (address: ResolvedAddress) => void;
}

export function AddressAutocomplete({ onResolved }: AddressAutocompleteProps) {
  const status = tsr.getGeocodingStatus.useQuery({
    queryKey: ['geocoding', 'status'],
    queryData: {},
    staleTime: Infinity,
  });
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<GeocodingSuggestion[]>([]);
  const [error, setError] = useState<string | null>(null);
  const searchSeq = useRef(0);
  const resolveSeq = useRef(0);
  const sessionToken = useRef(newSessionToken());
  const inputId = useId();

  if (status.data?.status !== 200 || !status.data.body.available) return null;
  const { attribution } = status.data.body;

  const search = async (value: string) => {
    setQuery(value);
    setError(null);
    resolveSeq.current++;
    const seq = ++searchSeq.current;
    if (value.trim().length < MIN_QUERY_LENGTH) {
      setSuggestions([]);
      return;
    }
    try {
      const res = await tsr.getGeocodingSuggestions.query({
        query: { query: value, sessionToken: sessionToken.current },
      });
      if (seq !== searchSeq.current) return;
      if (res.status === 200) {
        setSuggestions(res.body);
      } else {
        setSuggestions([]);
        setError(`Autocomplete failed (HTTP ${res.status})`);
      }
    } catch (err) {
      if (seq !== searchSeq.current) return;
      setSuggestions([]);
      setError(getErrorMessage(err));
    }
  };

  const choose = async (suggestion: GeocodingSuggestion) => {
    searchSeq.current++;
    setQuery(suggestion.label);
    setSuggestions([]);
    setError(null);
    onResolved({ timezone: browserTimezone() });
    if (suggestion.address !== undefined) onResolved(suggestion.address);

    const seq = ++resolveSeq.current;
    const pickToken = sessionToken.current;
    sessionToken.current = newSessionToken();
    try {
      const res = await tsr.resolveGeocodingSuggestion.query({
        query: { suggestionId: suggestion.id, sessionToken: pickToken },
      });
      if (seq !== resolveSeq.current) return;
      if (res.status === 200) onResolved(res.body);
      else if (suggestion.address === undefined) setError(`Address lookup failed (HTTP ${res.status})`);
    } catch (err) {
      if (seq !== resolveSeq.current) return;
      // a one-step pick already applied its address, so a failed timezone lookup keeps the browser timezone
      if (suggestion.address === undefined) setError(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-2">
      <Label htmlFor={inputId}>Search address</Label>
      <Input
        id={inputId}
        type="text"
        value={query}
        autoComplete="off"
        placeholder="Start typing an address to fill the fields below"
        onChange={(event) => void search(event.target.value)}
      />
      {error !== null && <p className="text-destructive text-sm">{error}</p>}
      {suggestions.length > 0 && (
        <ul className="divide-y rounded-md border">
          {suggestions.map((suggestion) => (
            <li key={suggestion.id}>
              <button
                type="button"
                className="hover:bg-muted w-full px-3 py-2 text-left text-sm"
                onClick={() => void choose(suggestion)}
              >
                {suggestion.label}
              </button>
            </li>
          ))}
          {attribution !== undefined && (
            <li translate="no" className="text-muted-foreground px-3 py-1.5 text-right text-xs">
              {attribution}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
