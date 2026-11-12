import { describe, expect, it } from 'vitest';

import { ApplyClassSchema, type ApplyPlan, type FleetPending, type StackPending } from '@/contract';
import { applyCosts, applyRows, FLEET_OP } from './apply-model';

const pending = (over: Partial<StackPending> = {}): StackPending => ({
  seeded: true,
  savedNotApplied: { paths: [], classes: [] },
  strongestClass: null,
  rebindArmed: false,
  restart: { status: 'idle' },
  resetRequired: [],
  unknownSince: null,
  zoneSteps: [],
  ...over,
});

const fleet = (over: Partial<FleetPending> = {}): FleetPending =>
  ({
    inSync: false,
    severity: 'hot-appliable',
    desiredDigest: 'a',
    appliedDigest: 'b',
    appliedAt: null,
    summary: { added: 2, removed: 0, changed: 1, unchanged: 3 },
    nodes: { added: [], removed: [], changed: [] },
    network: { changed: false },
    note: null,
    ...over,
  }) as FleetPending;

describe('applyCosts', () => {
  it('names a cost for every class the contract declares', () => {
    for (const cls of ApplyClassSchema.options) expect(applyCosts([cls])).toHaveLength(1);
    for (const cls of ApplyClassSchema.options) expect(applyCosts([cls])[0]).toBeTruthy();
  });

  it('answers an empty list for no class rather than a blank entry', () => {
    expect(applyCosts([])).toEqual([]);
  });

  it('keeps both tied reloads, since neither dominates the other', () => {
    expect(applyCosts(['reload-hub', 'reload-spoke'])).toEqual(['needs a hub reload', 'needs a spoke reload']);
  });

  it('collapses a repeated class and orders the rest strongest first', () => {
    expect(applyCosts(['reload-hub', 'redeploy', 'reload-hub'])).toEqual(['needs a redeploy', 'needs a hub reload']);
  });
});

describe('applyRows', () => {
  it('renders nothing on a clean stack', () => {
    expect(applyRows({ pending: pending() })).toEqual([]);
  });

  it('renders nothing when the pending state could not be read', () => {
    expect(applyRows({ pending: null })).toEqual([]);
  });

  it('renders nothing when the seed failed, since every value below is a bare default', () => {
    expect(applyRows({ pending: pending({ seeded: false, savedNotApplied: { paths: ['x'], classes: [] } }) })).toEqual(
      [],
    );
  });

  it('gives each class its own row, and names the action that clears it', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: {
          paths: ['stackDefaults.hub.LOG_LEVEL', 'stackDefaults.spoke.LOG_LEVEL'],
          classes: ['reload-hub', 'reload-spoke'],
        },
      }),
    });

    expect(rows.map((r) => r.id)).toEqual(['reload-hub', 'reload-spoke']);
    expect(rows[0].action).toEqual({ kind: 'reload', group: 'hub' });
    expect(rows[1].action).toEqual({ kind: 'reload', group: 'spoke' });
  });

  it('orders the rows strongest first, so the costliest apply is read before the cheapest', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: {
          paths: ['stackDefaults.hub.LOG_LEVEL', 'ports.postgres'],
          classes: ['reload-hub', 'rebind-recreate'],
        },
      }),
    });

    expect(rows.map((r) => r.id)).toEqual(['rebind-recreate', 'reload-hub']);
  });

  it('offers the reinit op for a datastore reset, marked destructive', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: { paths: ['identity.pg.user'], classes: ['datastore-reset'] },
        resetRequired: ['identity.pg.user'],
      }),
    });

    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'reinit' });
    expect(rows[0].destructive).toBe(true);
  });

  it('keeps a pending slot move on its own redeploy row beside a datastore reset, never under reinit', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: { paths: ['identity.pg.user', 'stack.slot'], classes: ['datastore-reset', 'reslot'] },
        resetRequired: ['identity.pg.user'],
      }),
    });

    expect(rows.map((r) => [r.id, r.action])).toEqual([
      ['datastore-reset', { kind: 'stack-op', opId: 'reinit' }],
      ['reslot', { kind: 'redeploy' }],
    ]);
  });

  it('offers no action for a path no rule owns, rather than guessing one', () => {
    const rows = applyRows({ pending: pending({ savedNotApplied: { paths: ['nothing.owns.this'], classes: [] } }) });

    expect(rows.map((r) => r.id)).toEqual(['unclassified']);
    expect(rows[0].action).toBeNull();
  });

  it('gives the armed latch its own row when no recreate row already carries it', () => {
    const rows = applyRows({ pending: pending({ rebindArmed: true }) });

    expect(rows.map((r) => r.id)).toEqual(['rebind']);
    expect(rows[0].action).toEqual({ kind: 'redeploy' });
  });

  it('does not repeat the latch when a recreate row already demands the same run', () => {
    const rows = applyRows({
      pending: pending({
        rebindArmed: true,
        savedNotApplied: { paths: ['ports.postgres'], classes: ['rebind-recreate'] },
      }),
    });

    expect(rows.map((r) => r.id)).toEqual(['rebind-recreate']);
  });

  it('names a foreign overlay write and offers the safe run for it', () => {
    const rows = applyRows({ pending: pending({ unknownSince: '2026-08-23T10:00:00.000Z' }) });

    expect(rows.map((r) => r.id)).toEqual(['unknown']);
    expect(rows[0].detail).toContain('2026-08-23T10:00:00.000Z');
    expect(rows[0].action).toEqual({ kind: 'redeploy' });
  });

  it('names a failed recreation without offering a run that would hide it', () => {
    const rows = applyRows({ pending: pending({ restart: { status: 'failed' } }) });

    expect(rows.map((r) => r.id)).toEqual(['restart']);
    expect(rows[0].action).toBeNull();
  });

  it('leaves an idle restart out entirely', () => {
    expect(applyRows({ pending: pending({ restart: { status: 'idle' } }) })).toEqual([]);
  });

  it('carries the zone steps on the zone row, so a refresh cannot lose the order', () => {
    const steps = [{ id: 'sim:seed', label: 'Seed the hub zone', why: 'the uuid derives from the index' }];
    const rows = applyRows({
      pending: pending({
        savedNotApplied: { paths: ['fleet.zones.edge'], classes: ['zone-seed'] },
        zoneSteps: steps,
      }),
    });

    expect(rows.map((r) => r.id)).toEqual(['zone-seed']);
    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'zone-seed' });
    expect(rows[0].steps).toEqual(steps);
  });

  it('offers a zone roster change as a recreate in the zones domain, with no seed steps', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['fleet.zones'], classes: ['zone-roster'] } }),
      dirtyDomain: 'zones',
    });

    expect(rows.map((r) => [r.id, r.domain, r.blockedBy])).toEqual([['zone-roster', 'zones', 'save first']]);
    expect(rows[0].action).toEqual({ kind: 'redeploy' });
    expect(rows[0].steps).toEqual([]);
  });

  it('a fleet-net row stands alone when the engine fleet is in sync, blocked only by the fleet form', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['fleet.network.cidr'], classes: ['fleet-net'] } }),
      fleet: fleet({ inSync: true, severity: 'in-sync' }),
      dirtyDomain: 'fleet',
    });

    expect(rows.map((r) => [r.id, r.domain, r.blockedBy])).toEqual([['fleet-net', 'fleet', 'save first']]);
    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'fleet-apply' });
  });

  it('every stack row carries the plain Apply label', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: { paths: ['stackDefaults.hub.LOG_LEVEL', 'nothing.owns.this'], classes: ['reload-hub'] },
        rebindArmed: true,
        unknownSince: '2026-08-23T10:00:00.000Z',
        restart: { status: 'failed' },
      }),
    });

    expect(rows.map((r) => r.label)).toEqual(['Apply', 'Apply', 'Apply', 'Apply', 'Apply']);
  });

  it('the fleet-net row folds into the fleet row, which names its paths and the spoke restart', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['fleet.network.cidr'], classes: ['fleet-net'] } }),
      fleet: fleet(),
    });

    expect(rows.map((r) => r.id)).toEqual(['fleet']);
    expect(rows[0].detail).toBe('2 added, 1 changed · fleet.network.cidr');
    expect(rows[0].cost).toContain('also restarts the spoke so it reads the new network');
    expect(rows.filter((r) => r.action?.kind === 'stack-op' && r.action.opId === 'fleet-apply')).toHaveLength(1);
  });

  it('a fleet-op row folds into the fleet row', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['stack.fleetNodeCount'], classes: ['fleet-op'] } }),
      fleet: fleet(),
    });

    expect(rows.map((r) => r.id)).toEqual(['fleet']);
    expect(rows[0].detail).toContain('stack.fleetNodeCount');
    expect(rows[0].cost).not.toContain('restarts the spoke');
  });

  it('on planes-change the fleet-net row stays and is blocked until the plane change applies', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['fleet.network.cidr'], classes: ['fleet-net'] } }),
      fleet: fleet({ severity: 'planes-change' }),
    });

    expect(rows.map((r) => [r.id, r.blockedBy])).toEqual([
      ['fleet-net', 'apply the plane change first'],
      ['fleet-planes', null],
    ]);
    expect(rows[1].label).toBe('Apply planes');
  });

  it('the fleet row is labeled Apply (full rebuild) and destructive from a fallback plan', () => {
    const plan: ApplyPlan = {
      fallbackFullRebuild: true,
      reason: 'zone moved',
      dataLoss: false,
      etaSec: 600,
      items: [],
    };
    const rows = applyRows({ pending: pending(), fleet: fleet(), plan });

    expect([rows[0].label, rows[0].destructive]).toEqual(['Apply (full rebuild)', true]);
  });

  it('a data-loss plan labels the row with the wiped node and marks it destructive', () => {
    const plan: ApplyPlan = {
      fallbackFullRebuild: false,
      reason: null,
      dataLoss: true,
      etaSec: 120,
      items: [
        { name: 'node-1', action: 'node-disk', reason: 'disk grew', fields: ['disk_gb'], etaSec: 120, dataLoss: true },
        { name: 'node-2', action: 'hot-node', reason: 'cpus', fields: ['cpus'], etaSec: 30, dataLoss: false },
      ],
    };
    const rows = applyRows({ pending: pending(), fleet: fleet(), plan });

    expect([rows[0].label, rows[0].destructive]).toEqual(["Apply (wipes node-1's disk)", true]);
    expect(rows[0].cost).toContain('2m');
  });

  it('a hot plan with no data loss is a plain non-destructive Apply even when the severity said full rebuild', () => {
    const plan: ApplyPlan = { fallbackFullRebuild: false, reason: null, dataLoss: false, etaSec: 60, items: [] };
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'needs-full-rebuild' }), plan });

    expect([rows[0].label, rows[0].destructive]).toEqual(['Apply', false]);
  });

  it('without a plan the label falls back to the severity', () => {
    const full = applyRows({ pending: pending(), fleet: fleet({ severity: 'needs-full-rebuild' }) });
    const hot = applyRows({ pending: pending(), fleet: fleet() });

    expect([full[0].label, full[0].destructive]).toEqual(['Apply (full rebuild)', true]);
    expect([hot[0].label, hot[0].destructive]).toEqual(['Apply', false]);
  });

  it('a degraded pending is labeled from its note, not as a full rebuild', () => {
    const note = 'drift check failed: fleet.yaml unreadable';
    const rows = applyRows({
      pending: pending(),
      fleet: fleet({ severity: 'needs-full-rebuild', desiredDigest: '', appliedDigest: null, note }),
    });

    expect(rows[0].detail).toBe(note);
    expect(rows[0].cost).toContain('the drift check failed');
    expect([rows[0].label, rows[0].destructive]).toEqual(['Apply', true]);
  });

  it('leaves the zone steps off a row they do not describe', () => {
    const rows = applyRows({
      pending: pending({
        savedNotApplied: { paths: ['stackDefaults.hub.LOG_LEVEL'], classes: ['reload-hub'] },
        zoneSteps: [{ id: 'sim:seed', label: 'x', why: 'y' }],
      }),
    });

    expect(rows[0].steps).toEqual([]);
  });

  it('adds a fleet row from the engine, with the fleet-apply op', () => {
    const rows = applyRows({ pending: pending(), fleet: fleet() });

    expect(rows.map((r) => r.id)).toEqual(['fleet']);
    expect(rows[0].detail).toBe('2 added, 1 changed');
    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'fleet-apply' });
  });

  it('routes a plane change to its own op, and marks it destructive', () => {
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'planes-change' }) });

    expect(rows[0].id).toBe('fleet-planes');
    expect(rows[0].detail).toBe('the desired fleet planes differ from the applied ones');
    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'fleet-planes-apply' });
    expect(rows[0].destructive).toBe(true);
  });

  it('routes a stale iPXE bake to the fleet apply, whose rebake step re-bakes', () => {
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'stale-bake' }) });

    expect(rows[0].id).toBe('fleet-bake');
    expect(rows[0].action).toEqual({ kind: 'stack-op', opId: 'fleet-apply' });
    expect(rows[0].cost).toBe('needs a fleet apply, which re-bakes iPXE');
    expect(rows[0].destructive).toBe(false);
  });

  it('shows the server note for a stale bake rather than the topology counts', () => {
    const note = 'the iPXE bake names http://198.51.100.9:8000, but this stack serves http://198.51.100.14:8000';
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'stale-bake', note }) });

    expect(rows[0].detail).toBe(note);
  });

  it('states the cost of a full rebuild as the engine plan gives it, reason and time', () => {
    const plan: ApplyPlan = {
      fallbackFullRebuild: true,
      reason: 'network cidr changed',
      dataLoss: false,
      etaSec: 720,
      items: [],
    };
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'needs-full-rebuild' }), plan });

    expect(rows[0].cost).toContain('network cidr changed');
    expect(rows[0].cost).toContain('12m');
    expect(rows[0].destructive).toBe(true);
  });

  it('claims no rebuild scope of its own while the engine plan is not in', () => {
    const rows = applyRows({ pending: pending(), fleet: fleet({ severity: 'needs-full-rebuild' }), plan: null });

    expect(rows[0].cost).toBe('needs a full rebuild');
  });

  it('leaves an in-sync fleet out', () => {
    expect(applyRows({ pending: pending(), fleet: fleet({ inSync: true }) })).toEqual([]);
  });

  it('blocks only the domain whose form is dirty', () => {
    const rows = applyRows({
      pending: pending({ savedNotApplied: { paths: ['stackDefaults.hub.LOG_LEVEL'], classes: ['reload-hub'] } }),
      fleet: fleet(),
      dirtyDomain: 'stack',
    });

    expect(rows.find((r) => r.id === 'reload-hub')?.blockedBy).toBe('save first');
    expect(rows.find((r) => r.id === 'fleet')?.blockedBy).toBeNull();
  });
});

describe('FLEET_OP', () => {
  it('exports the severity to op map the fleet banner launches from', () => {
    expect(FLEET_OP['planes-change']).toBe('fleet-planes-apply');
    expect(FLEET_OP['stale-bake']).toBe('fleet-apply');
    expect(FLEET_OP['needs-full-rebuild']).toBe('fleet-apply');
  });
});
