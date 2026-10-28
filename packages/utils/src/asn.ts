export function asnLabel(asn: number): string {
  return `AS${asn}`;
}

/** Dotted notation for a 4-byte ASN (`64086.60910`); null for 2-byte ASNs, which have no distinct asdot form. */
export function asdot(asn: number): string | null {
  if (asn <= 0xffff) return null;
  return `${Math.floor(asn / 0x10000)}.${asn % 0x10000}`;
}

/** Which side of a BGP session an ASN sits on; an iBGP session has it on both. */
export function asnSessionSide(
  session: { localAsnId: string | null; remoteAsnId: string | null },
  asnId: string,
): 'Local' | 'Remote' | 'Both' {
  const local = session.localAsnId === asnId;
  const remote = session.remoteAsnId === asnId;
  if (local && remote) return 'Both';
  return local ? 'Local' : 'Remote';
}
