import { PrefixListFamilyBadge, PrefixListRuleActionBadge } from '@repo/domain-ui/components/bgp-badges';
import { ButtonLink } from '@repo/ui/components/button-link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@repo/ui/components/card';
import { SummaryRow } from '@repo/ui/components/detail-section';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@repo/ui/components/table';
import { getRouteApi } from '@tanstack/react-router';
import { ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { EmptyCell } from '~/components/empty-cell';
import { entityIcon } from '~/components/entity-chip';
import { SummaryChip } from '~/components/summary-chips';

const parentRoute = getRouteApi('/_app/bgp/prefix-lists/$prefixListId');

const PrefixListIcon = entityIcon('prefixList');

/** Overview tab body; the rule dialog routes render it behind their dialog so the page stays in place. */
export function PrefixListOverview() {
  const list = parentRoute.useLoaderData();
  const params = { prefixListId: list.id };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <PrefixListIcon className="h-5 w-5" />
            Prefix list
          </CardTitle>
          <CardDescription>Route filter referenced by sessions inbound or outbound.</CardDescription>
        </CardHeader>
        <CardContent>
          <SummaryRow label="Name">{list.name}</SummaryRow>
          <SummaryRow label="Family">{list.family ? <PrefixListFamilyBadge family={list.family} /> : null}</SummaryRow>
          <SummaryRow label="Description">{list.description}</SummaryRow>
          <SummaryRow label="Organization">
            <SummaryChip kind="organization" summary={list.organization} />
          </SummaryRow>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2">
                <ListChecks className="h-5 w-5" />
                Rules
              </CardTitle>
              <CardDescription>Evaluated from the lowest sequence up; the first match decides.</CardDescription>
            </div>
            <ButtonLink size="sm" to="/bgp/prefix-lists/$prefixListId/rules/create" params={params}>
              <Plus className="mr-2 h-4 w-4" />
              Add Rule
            </ButtonLink>
          </div>
        </CardHeader>
        <CardContent>
          {list.rules.length === 0 ? (
            <p className="text-text-muted py-6 text-center text-sm">No rules yet; an empty list matches nothing.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">Sequence</TableHead>
                  <TableHead className="w-28">Action</TableHead>
                  <TableHead>Prefix</TableHead>
                  <TableHead className="w-20">GE</TableHead>
                  <TableHead className="w-20">LE</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.rules.map((rule) => (
                  <TableRow key={rule.id}>
                    <TableCell className="font-medium">{rule.sequence}</TableCell>
                    <TableCell>
                      <PrefixListRuleActionBadge action={rule.action} />
                    </TableCell>
                    <TableCell className="font-mono text-sm">{rule.prefix ?? 'any'}</TableCell>
                    <TableCell>{rule.ge ?? <EmptyCell />}</TableCell>
                    <TableCell>{rule.le ?? <EmptyCell />}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <ButtonLink
                          variant="ghost"
                          size="sm"
                          to="/bgp/prefix-lists/$prefixListId/rules/$ruleId/edit"
                          params={{ ...params, ruleId: rule.id }}
                          aria-label={`Edit rule ${rule.sequence}`}
                        >
                          <Pencil className="h-4 w-4" />
                        </ButtonLink>
                        <ButtonLink
                          variant="ghost"
                          size="sm"
                          to="/bgp/prefix-lists/$prefixListId/rules/$ruleId/delete"
                          params={{ ...params, ruleId: rule.id }}
                          aria-label={`Delete rule ${rule.sequence}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </ButtonLink>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
