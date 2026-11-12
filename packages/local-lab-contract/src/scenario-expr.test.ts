import { describe, expect, it } from 'vitest';
import {
  BASELINE_EXPR_CONTEXTS,
  checkCondition,
  checkExpressions,
  evaluateCondition,
  findExpressions,
  POLL_EXPR_CONTEXTS,
  renderTemplates,
  STEP_EXPR_CONTEXTS,
} from './scenario-expr';

const ctx = {
  params: { fromVersion: '4.6.0', toVersion: '4.7.1', include: ['provision'], count: 2 },
  steps: { agents: { outputs: { switches: [{ version: '4.7.1' }, { version: '4.7.1' }] } } },
  env: { os: 'linux', arch: 'x86_64', slot: 3 },
  baseline: { anchors: { data: '192.168.203.0/24' } },
};

describe('findExpressions', () => {
  it('names the path of every template', () => {
    expect(findExpressions({ with: { version: '${{ params.toVersion }}', list: ['x', '${{ env.slot }}'] } })).toEqual([
      { path: '$.with.version', expr: 'params.toVersion' },
      { path: '$.with.list[1]', expr: 'env.slot' },
    ]);
  });
});

describe('checkExpressions', () => {
  it('accepts the expressions the spec uses', () => {
    const doc = {
      a: '${{ steps.agents.outputs.switches.all(s, s.version == params.toVersion) }}',
      b: '${{ params.toVersion > params.fromVersion }}',
      c: "${{ 'provision' in params.include }}",
    };
    expect(checkExpressions(doc, STEP_EXPR_CONTEXTS)).toEqual([]);
  });

  it('reports an unknown variable at its path', () => {
    const problems = checkExpressions({ v: '${{ parms.x }}' }, STEP_EXPR_CONTEXTS);
    expect(problems).toHaveLength(1);
    expect(problems[0]?.path).toBe('$.v');
  });

  it('reports a syntax error', () => {
    expect(checkExpressions({ v: '${{ params.x == }}' }, STEP_EXPR_CONTEXTS)).toHaveLength(1);
  });

  it('refuses step outputs in a baseline field', () => {
    expect(checkExpressions({ v: '${{ steps.a.outputs.b }}' }, BASELINE_EXPR_CONTEXTS)).toHaveLength(1);
  });

  it('reports an unknown function at its path', () => {
    const problems = checkExpressions({ with: { v: '${{ frobnicate(params.toVersion) }}' } }, STEP_EXPR_CONTEXTS);
    expect(problems).toEqual([
      { path: '$.with.v', expr: 'frobnicate(params.toVersion)', message: expect.stringContaining('frobnicate') },
    ]);
  });
});

describe('checkCondition', () => {
  it('accepts a bare condition and a condition of one whole template', () => {
    expect(checkCondition('params.count == 2', STEP_EXPR_CONTEXTS)).toEqual([]);
    expect(checkCondition("${{ 'provision' in params.include }}", STEP_EXPR_CONTEXTS)).toEqual([]);
  });

  it('reports an unknown variable in a bare condition at its path', () => {
    const problems = checkCondition('parms.count == 2', STEP_EXPR_CONTEXTS, '$.steps[0].when');
    expect(problems).toHaveLength(1);
    expect(problems[0]?.path).toBe('$.steps[0].when');
  });

  it('reports a syntax error in a bare condition', () => {
    expect(checkCondition('params.count ==', STEP_EXPR_CONTEXTS)).toHaveLength(1);
  });

  it('reports a condition of two templates because it renders as text', () => {
    expect(checkCondition('${{ params.count > 1 }}:${{ params.count > 0 }}', STEP_EXPR_CONTEXTS)).toHaveLength(1);
  });
});

describe('renderTemplates', () => {
  it('keeps the type of a whole-string template', () => {
    expect(
      renderTemplates({ n: '${{ params.count + 1 }}', l: '${{ params.include }}' }, ctx, STEP_EXPR_CONTEXTS),
    ).toEqual({
      n: 3,
      l: ['provision'],
    });
  });

  it('interpolates an embedded template as text', () => {
    expect(renderTemplates('e2e-${{ params.toVersion }}', ctx, STEP_EXPR_CONTEXTS)).toBe('e2e-4.7.1');
  });

  it('interpolates two templates that fill a whole string as text', () => {
    expect(renderTemplates('${{ params.fromVersion }}:${{ params.toVersion }}', ctx, STEP_EXPR_CONTEXTS)).toBe(
      '4.6.0:4.7.1',
    );
  });

  it('leaves a value without templates unchanged', () => {
    expect(renderTemplates({ a: 1, b: [true] }, ctx, STEP_EXPR_CONTEXTS)).toEqual({ a: 1, b: [true] });
  });
});

describe('evaluateCondition', () => {
  it('evaluates a list macro', () => {
    expect(
      evaluateCondition(
        '${{ steps.agents.outputs.switches.all(s, s.version == params.toVersion) }}',
        ctx,
        STEP_EXPR_CONTEXTS,
      ),
    ).toBe(true);
  });

  it('throws on a non-boolean result', () => {
    expect(() => evaluateCondition('${{ params.count }}', ctx, STEP_EXPR_CONTEXTS)).toThrow('not a boolean');
  });

  it('rejects a condition of two templates because it renders as text', () => {
    expect(() => evaluateCondition('${{ params.count > 1 }}:${{ params.count > 0 }}', ctx, STEP_EXPR_CONTEXTS)).toThrow(
      'returned string, not a boolean',
    );
  });

  it('evaluates a bare expression without a template', () => {
    expect(evaluateCondition('params.count == 2', ctx, STEP_EXPR_CONTEXTS)).toBe(true);
  });

  it('evaluates a poll predicate over the response body and now', () => {
    const values = { ...ctx, body: { status: 'passed', ageSeconds: 3 }, now: 1_000 };
    expect(evaluateCondition("body.status == 'passed' && now > 999", values, POLL_EXPR_CONTEXTS)).toBe(true);
    expect(checkCondition('body.ageSeconds < 60 && params.count == 2', POLL_EXPR_CONTEXTS)).toEqual([]);
  });

  it('keeps the response body and now out of step templates', () => {
    expect(checkExpressions({ v: '${{ body.status }}', n: '${{ now }}' }, STEP_EXPR_CONTEXTS)).toHaveLength(2);
  });
});
