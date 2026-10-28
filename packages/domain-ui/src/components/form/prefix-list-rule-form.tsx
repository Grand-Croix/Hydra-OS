import { PrefixListRuleActionSchema, type PrefixListRule } from '@repo/api-client';
import { FormInput } from '@repo/ui/form/form-input';
import { FormSelect } from '@repo/ui/form/form-select';
import { prefixListRuleViolation } from '@repo/utils';
import type { Control } from 'react-hook-form';
import { z } from 'zod';
import { PREFIX_LIST_RULE_ACTION_OPTIONS } from '../bgp-badges';

const optionalPrefixLength = z.union([
  z.literal(''),
  z.coerce.number().int().min(0, 'Must be at least 0').max(128, 'Must be at most 128'),
]);

/** Form schema for one rule; `family` is the parent list's family so the client rejects what the API would. */
export function prefixListRuleFormSchema(family: string | null) {
  return z
    .object({
      sequence: z.coerce.number().int().nonnegative('Sequence must be at least 0'),
      action: PrefixListRuleActionSchema,
      prefix: z.string().trim(),
      ge: optionalPrefixLength,
      le: optionalPrefixLength,
    })
    .superRefine((input, context) => {
      const violation = prefixListRuleViolation(toPrefixListRuleBody(input), family);
      if (violation) {
        context.addIssue({ code: z.ZodIssueCode.custom, path: [violation.field], message: violation.message });
      }
    });
}

export type PrefixListRuleFormData = z.infer<ReturnType<typeof prefixListRuleFormSchema>>;

export function toPrefixListRuleBody(data: PrefixListRuleFormData) {
  return {
    sequence: data.sequence,
    action: data.action,
    prefix: data.prefix || null,
    ge: data.ge === '' ? null : data.ge,
    le: data.le === '' ? null : data.le,
  };
}

export function prefixListRuleFormValues(rule?: PrefixListRule): PrefixListRuleFormData {
  return {
    sequence: rule?.sequence ?? 0,
    action: rule?.action ?? 'permit',
    prefix: rule?.prefix ?? '',
    ge: rule?.ge ?? '',
    le: rule?.le ?? '',
  };
}

export function PrefixListRuleFormFields({ control }: { control: Control<PrefixListRuleFormData> }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FormInput control={control} name="sequence" label="Sequence" type="number" min={0} />
      <FormSelect control={control} name="action" label="Action" options={PREFIX_LIST_RULE_ACTION_OPTIONS} />
      <FormInput
        control={control}
        name="prefix"
        label="Prefix"
        placeholder="192.0.2.0/24"
        description="Leave empty to match any prefix. GE and LE require a prefix."
        className="sm:col-span-2"
      />
      <FormInput control={control} name="ge" label="GE" type="number" min={0} max={128} />
      <FormInput control={control} name="le" label="LE" type="number" min={0} max={128} />
    </div>
  );
}
