export function ExternalLink({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="hover:text-primary truncate underline">
      {href}
    </a>
  );
}
