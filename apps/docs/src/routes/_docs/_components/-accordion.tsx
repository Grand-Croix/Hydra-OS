import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@repo/ui/components/accordion';
import { cn } from '@repo/ui/utils';
import type { ReactNode } from 'react';

interface ProviderGuideProps {
  title: string;
  children: ReactNode;
}

function slugify(title: string) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

// Collapsed by default, each guide its own Accordion so more than one can be open at once.
// AccordionTrigger renders inside an <h3>; reset its inherited prose mt-8/mb-4 or it leaks in.
export function ProviderGuide({ title, children }: ProviderGuideProps) {
  return (
    <Accordion type="single" className={cn('border-border mb-2 overflow-hidden rounded-lg border [&_h3]:my-0!')}>
      <AccordionItem value={slugify(title)} className="border-b-0">
        <AccordionTrigger className="text-foreground px-5 text-base hover:no-underline">{title}</AccordionTrigger>
        <AccordionContent className="border-border border-t px-5 pt-4">{children}</AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}
