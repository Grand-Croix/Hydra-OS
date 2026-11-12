import type { InstanceOperatorCandidate, InstanceOperatorPolicy } from '@hydrahost/plugin-sdk';

export const OPERATOR_POLICY = 'OPERATOR_POLICY';

export type OperatorCandidateOrg = InstanceOperatorCandidate;

export type OperatorPolicy = InstanceOperatorPolicy;

export class DesignationOperatorPolicy implements OperatorPolicy {
  isInstanceOperator(org: OperatorCandidateOrg): boolean {
    return org.isInstanceOperator === true;
  }
}
