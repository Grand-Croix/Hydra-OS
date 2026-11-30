import { useSearch } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';

import { ApplyBar } from '@/components/config/apply-bar';
import { FleetRebuildButton } from '@/components/config/fleet-rebuild-button';
import { RejectedWrites } from '@/components/config/rejected-writes';
import { SectionRail, scrollToSection, type RailItem } from '@/components/config/section-rail';
import { UnsavedNavGate } from '@/components/config/unsaved-nav-gate';
import { GateModal, SectionHeading } from '@/components/console';
import { IconButton } from '@/components/ui/icon-button';
import type {
  ApplyPlan,
  BareMetalNode,
  BareMetalPowerAction,
  FleetDefaults,
  FleetNetwork,
  FleetNode,
  FleetNodeEffective,
  FleetTombstone,
  HostNic,
  Machine,
  NicSpec,
  PciDevice,
  RejectedEntry,
  VerifyFinding,
} from '@/contract';
import { isIpv4 } from '@/contract';
import { BareMetalStatus, groupFindingsByNode, hubWebUrl, type BakeState } from '@/features/config/baremetal-status';
import { groupByZone } from '@/features/config/fleet-node-groups';
import { MacRow } from '@/features/config/mac-row';
import { tsr } from '@/lib/api';
import { useConfigDraft } from '@/lib/config-draft';
import { errorMessage, thrownBodyError } from '@/lib/errors';
import { derivedIp, derivedIpsStale, nodeIpDisplay, type FleetNet } from '@/lib/fleet-ip';
import { fmtSpan } from '@/lib/format';
import { saveToastMessage } from '@/lib/pending';
import { useToast } from '@/lib/toast';
import { canSaveForm, shouldHydrateForm } from '@/lib/unsaved-nav';
import { useLiveFleetPlan } from '@/lib/use-apply';
import { ApplyPlanItems } from '@/lib/use-apply-confirm';
import { useLaunchOp } from '@/lib/use-launch-op';
import { usePaintedHtml } from '@/lib/use-log-stream';
import { usePoll } from '@/lib/use-poll';
import { useRunTracker } from '@/lib/use-run-tracker';

// rowId is edit-state only: a React key that survives mid-list removal, never part of the write body.
type EditDisk = FleetNode['disks'][number] & { rowId: string };
type EditNic = NicSpec & { rowId: string };
// effective_* are narrowed to the derived address on the way in, so an override only ever lives in ip/bmc_ip
type EditNode = Omit<FleetNodeEffective, 'disks' | 'nics'> & { rowId: string; disks: EditDisk[]; nics: EditNic[] };
type BmEditNode = BareMetalNode & { rowId: string; bmc_user: string; bmc_pass: string };
// the body is the serialized PUT the message was raised against, so any later edit makes it stale.
type SaveError = { text: string; body: string };

let rowSeq = 0;
const nextRowId = (): string => `row-${++rowSeq}`;

const EMPTY_DEFAULTS: FleetDefaults = { cpus: null, memory_mb: null, disk_gb: null, arch: null };
const EMPTY_NETWORK: FleetNetwork = {
  name: '',
  cidr: '',
  bmcCidr: '',
  domain: '',
  dhcp: false,
  renderedNetplan: false,
};
const NETWORK_FIELDS = ['name', 'cidr', 'bmcCidr', 'domain', 'dhcp', 'renderedNetplan'] as const;
const DEFAULT_FIELDS = ['cpus', 'memory_mb', 'disk_gb', 'arch'] as const;
const ARCH_CHOICES = ['amd64', 'arm64'] as const;
const RUN_LOG_CLS = 'border-border-dim bg-bg-secondary max-h-56 overflow-auto rounded-md border p-3 font-mono text-xs';

const toEditNode = (n: FleetNodeEffective): EditNode => ({
  ...n,
  rowId: nextRowId(),
  effective_ip: derivedIp(n.ip, n.effective_ip),
  effective_bmc_ip: derivedIp(n.bmc_ip, n.effective_bmc_ip),
  disks: n.disks.map((d) => ({ ...d, rowId: nextRowId() })),
  nics: n.nics.map((c) => ({ ...c, rowId: nextRowId() })),
});

const SPEC_FALLBACK = { cpus: 2, memory_mb: 4096, disk_gb: 40 };

/** Derived at render, never stored: a node added under one set of defaults must not keep showing them
 *  after the defaults change in the same session. */
const effectiveSpec = (node: EditNode, defaults: FleetDefaults) => ({
  cpus: node.cpus ?? defaults.cpus ?? SPEC_FALLBACK.cpus,
  memory_mb: node.memory_mb ?? defaults.memory_mb ?? SPEC_FALLBACK.memory_mb,
  disk_gb: node.disk_gb ?? defaults.disk_gb ?? SPEC_FALLBACK.disk_gb,
});

const toWireNode = ({ rowId, effective_ip, effective_bmc_ip, disks, nics, ...node }: EditNode): FleetNode => ({
  ...node,
  disks: disks.map(({ rowId: _diskRow, ...disk }) => disk),
  nics: nics.map(({ rowId: _nicRow, ...nic }) => nic),
});

/** Compared through the wire shape so a round-trip normalisation never reads as an edit. */
const countNodeDiff = (edit: EditNode[], saved: FleetNodeEffective[]): number => {
  const savedWire = new Map(saved.map((n) => [n.name, JSON.stringify(toWireNode(toEditNode(n)))]));
  const changed = edit.filter((e) => savedWire.get(e.name) !== JSON.stringify(toWireNode(e))).length;
  const names = new Set(edit.map((e) => e.name));
  return changed + saved.filter((n) => !names.has(n.name)).length;
};

const nodeMatchesFilter = (node: EditNode, query: string): boolean =>
  `${node.name} ${node.zone}`.toLowerCase().includes(query.trim().toLowerCase());

const BM_MAC_RE = /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/i;
const isMacStr = (s: string): boolean => BM_MAC_RE.test(s);

const PCI_TYPE_LABEL: Record<PciDevice['type'], string> = {
  'nvidia-gpu': 'NVIDIA GPU',
  'amd-gpu': 'AMD GPU',
  gpu: 'GPU',
  mellanox: 'Mellanox / BlueField',
  nic: 'NIC',
};

function randHex(n: number): string {
  return Math.floor(Math.random() * 16 ** n)
    .toString(16)
    .padStart(n, '0');
}
function randMac(octet: string): string {
  return `52:54:00:${octet}:${randHex(2)}:${randHex(2)}`;
}

export function ConfigFleetPage() {
  const cfg = tsr.getFleetConfig.useQuery({ queryKey: ['fleet-config'] });
  const requestedZone = useSearch({ from: '/config/fleet', select: (s) => s.zone });
  const host = tsr.getHost.useQuery({ queryKey: ['host'] });
  const pci = tsr.listPci.useQuery({ queryKey: ['pci'] });
  const hostNics = tsr.listHostNics.useQuery({ queryKey: ['host-nics'] });
  const put = tsr.putFleetConfig.useMutation();
  const preview = tsr.previewFleetApplyPlan.useMutation();
  const bmPower = tsr.baremetalPower.useMutation();
  const toast = useToast();

  const [nodes, setNodes] = useState<EditNode[]>([]);
  const [fleetDefaults, setFleetDefaults] = useState<FleetDefaults>(EMPTY_DEFAULTS);
  const [net, setNet] = useState<FleetNetwork>(EMPTY_NETWORK);
  const [prune, setPrune] = useState<string[]>([]);
  const [active, setActive] = useState<string>();
  const [bmcDefaults, setBmcDefaults] = useState<{ username: string; password: string }>({
    username: 'admin',
    password: 'admin',
  });
  const [bmNic, setBmNic] = useState('');
  const [bmArch, setBmArch] = useState<'amd64' | 'arm64'>('amd64');
  const [bmDefaults, setBmDefaults] = useState<{ username: string; password: string }>({ username: '', password: '' });
  const [bmNodes, setBmNodes] = useState<BmEditNode[]>([]);
  const [powerBusy, setPowerBusy] = useState<string | null>(null);
  const [nodeFilter, setNodeFilter] = useState('');
  const [collapsedNodes, setCollapsedNodes] = useState<Record<string, boolean>>({});
  // the probes follow the saved machines, not the unsaved editor rows, so typing a row starts no polling;
  // the readiness route fans out to every bridge and the hub, so it only polls while a machine is saved
  const bmSaved = (cfg.data?.status === 200 ? cfg.data.body.baremetal.nodes.length : 0) > 0;
  const machines = tsr.listMachines.useQuery({
    queryKey: ['fleet-machines'],
    refetchInterval: usePoll(30000),
    enabled: bmSaved,
  });
  const readiness = tsr.getFleetBootReadiness.useQuery({
    queryKey: ['fleet-boot-readiness'],
    queryData: { query: {} },
    refetchInterval: usePoll(30000),
    enabled: bmSaved,
  });
  const appLinks = tsr.listAppLinks.useQuery({ queryKey: ['app-links'] });
  const launcher = useLaunchOp({ onError: (msg) => toast.error(msg) });
  const runLog = usePaintedHtml(launcher.stream.logRef, launcher.stream.logHtml);
  const { active: configureBusy, track: trackConfigure } = useRunTracker({
    onTerminal: () => void readiness.refetch(),
  });
  const [dirty, setDirty] = useState(false);
  const [previewedFor, setPreviewedFor] = useState<string | null>(null);
  const { setStructuredDirty } = useConfigDraft();
  useEffect(() => setStructuredDirty('fleet', dirty), [setStructuredDirty, dirty]);
  const [hydrated, setHydrated] = useState(false);
  const hydratedNet = useRef<FleetNet>({ cidr: '', bmcCidr: '' });
  const [error, setError] = useState<SaveError | null>(null);
  const [rejected, setRejected] = useState<RejectedEntry[]>([]);

  useEffect(() => {
    if (cfg.data?.status !== 200) return;
    const body = cfg.data.body;
    const net = { cidr: body.network.cidr, bmcCidr: body.network.bmcCidr };
    if (shouldHydrateForm(hydrated, dirty)) {
      setNodes(body.nodes.map(toEditNode));
      setBmcDefaults(body.bmcDefaults);
      setFleetDefaults(body.defaults);
      setBmNic(body.baremetal.nics[0] ?? '');
      setBmArch(body.baremetal.arch);
      setBmNodes(body.baremetal.nodes.map((n) => ({ ...n, rowId: nextRowId(), bmc_user: '', bmc_pass: '' })));
      setNet(body.network);
      setPrune([]);
      hydratedNet.current = net;
      setHydrated(true);
      // the form now mirrors the response, so any edit made while it was loading is already gone
      setDirty(false);
    } else if (derivedIpsStale(hydratedNet.current, net)) {
      // an unsaved form keeps its rows, but the cidr rendered beside them is live; the display
      // short-circuits on effective_*, so drop them and let the shared offset rule recompute
      hydratedNet.current = net;
      setNodes((ns) => ns.map((n) => ({ ...n, effective_ip: null, effective_bmc_ip: null })));
    }
    // dirty/hydrated are read but not deps: the save-success flip to false must not rehydrate the pre-save body.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cfg.data]);

  const source = cfg.data?.status === 200 ? cfg.data.body.source : null;
  const activePending =
    put.data?.status === 200 && put.submittedAt >= cfg.dataUpdatedAt
      ? put.data.body.pending
      : cfg.data?.status === 200
        ? cfg.data.body.pending
        : undefined;
  const isPlanesChange = activePending?.severity === 'planes-change';
  const passthroughOk = host.data?.status === 200 ? host.data.body.passthroughSupported : false;
  const hostLabel = host.data?.status === 200 ? `${host.data.body.os}/${host.data.body.arch}` : '';
  const isLinux = hostLabel.startsWith('linux');
  const pciList = pci.data?.status === 200 ? pci.data.body : [];
  const nicList: HostNic[] = hostNics.data?.status === 200 ? hostNics.data.body : [];
  const uplink = nicList.find((n) => n.name === bmNic)?.ipv4 ?? null;
  const launchTracked = (opId: string, track: (runId: string) => void) =>
    void launcher.launch(opId).then((runId) => runId !== null && track(runId));
  const srv = cfg.data?.status === 200 ? cfg.data.body : null;
  const tombstones = srv?.tombstones ?? [];
  const zones = (cfg.data?.status === 200 ? cfg.data.body.zones : []) ?? [];
  const readError =
    errorMessage(cfg.error) ?? errorMessage(host.error) ?? errorMessage(pci.error) ?? errorMessage(hostNics.error);

  const patch = (i: number, p: Partial<EditNode>) => {
    setNodes((ns) => ns.map((n, k) => (k === i ? { ...n, ...p } : n)));
    setDirty(true);
  };
  // the live form, not the last saved body: adding a node after editing a default showed the old one
  const cfgDefaults = fleetDefaults;
  // a zone card links here to add a node already in it, so honour that over the first zone
  const addNode = (intoZone?: string) => {
    setNodes((ns) => [
      ...ns,
      {
        rowId: nextRowId(),
        name: `cpu-${ns.length + 1}`,
        zone: intoZone ?? requestedZone ?? zones[0] ?? 'sim-zone',
        ipmi_mac: randMac('bc'),
        data_mac: randMac('da'),
        // a new node inherits: pinning the values it happened to see is what made the defaults inert
        cpus: null,
        memory_mb: null,
        disk_gb: null,
        arch: null,
        network_type: null,
        effective_cpus: cfgDefaults.cpus ?? SPEC_FALLBACK.cpus,
        effective_memory_mb: cfgDefaults.memory_mb ?? SPEC_FALLBACK.memory_mb,
        effective_disk_gb: cfgDefaults.disk_gb ?? SPEC_FALLBACK.disk_gb,
        disks: [],
        passthrough: [],
        nics: [],
        data_mtu: null,
        ip: null,
        bmc_ip: null,
        bmc: null,
        effective_ip: null,
        effective_bmc_ip: null,
      },
    ]);
    setDirty(true);
  };
  const removeNode = (i: number) => {
    // a removal re-indexes the rest, so the server's index-derived effective IPs no longer describe them
    setNodes((ns) => ns.filter((_, k) => k !== i).map((n) => ({ ...n, effective_ip: null, effective_bmc_ip: null })));
    setDirty(true);
  };
  const togglePassthrough = (i: number, addr: string) =>
    patch(i, {
      passthrough: nodes[i].passthrough.includes(addr)
        ? nodes[i].passthrough.filter((a) => a !== addr)
        : [...nodes[i].passthrough, addr],
    });

  const patchBm = (i: number, p: Partial<BmEditNode>) => {
    setBmNodes((ns) => ns.map((n, k) => (k === i ? { ...n, ...p } : n)));
    setDirty(true);
  };
  const addBmNode = () => {
    setBmNodes((ns) => {
      // First free metal-N so a remove+add cannot mint a duplicate name (save rejects non-unique).
      const taken = new Set(ns.map((n) => n.name));
      let k = ns.length + 1;
      while (taken.has(`metal-${k}`)) k++;
      return [
        ...ns,
        {
          rowId: nextRowId(),
          name: `metal-${k}`,
          bmc_ip: '',
          bmc_mac: '',
          pxe_mac: '',
          arch: null,
          system_id: null,
          bmc_user: '',
          bmc_pass: '',
        },
      ];
    });
    setDirty(true);
  };
  const removeBmNode = (i: number) => {
    setBmNodes((ns) => ns.filter((_, k) => k !== i));
    setDirty(true);
  };
  // a saved row is live, so the block is validated whenever it has rows
  const bmValidationError = (): string | null => {
    if (bmNodes.length === 0) return null;
    if (!isLinux) return 'bare-metal machines need a Linux host';
    if (!bmNic) return 'select an uplink NIC';
    const names = new Set<string>();
    const macs = new Set<string>();
    const ips = new Set<string>();
    for (const n of bmNodes) {
      if (!n.name) return 'every machine needs a name';
      if (names.has(n.name)) return `duplicate machine name: ${n.name}`;
      names.add(n.name);
      if (!isIpv4(n.bmc_ip)) return `${n.name}: invalid BMC IP`;
      if (ips.has(n.bmc_ip)) return `duplicate BMC IP: ${n.bmc_ip}`;
      ips.add(n.bmc_ip);
      for (const [label, mac] of [
        ['BMC MAC', n.bmc_mac],
        ['PXE MAC', n.pxe_mac],
      ] as const) {
        if (!isMacStr(mac)) return `${n.name}: invalid ${label}`;
        if (macs.has(mac.toLowerCase())) return `duplicate MAC: ${mac}`;
        macs.add(mac.toLowerCase());
      }
      if ((n.bmc_user && !n.bmc_pass) || (!n.bmc_user && n.bmc_pass))
        return `${n.name}: BMC username and password must both be set`;
    }
    return null;
  };

  const powerAction = (node: BmEditNode, action: BareMetalPowerAction) => {
    if (dirty) {
      toast.error('save your fleet edits first — power targets the saved machine');
      return;
    }
    if (action !== 'on') {
      const verb = action === 'off' ? 'power off' : action === 'reset' ? 'reset' : 'power-cycle';
      if (!window.confirm(`${verb} ${node.name}? This interrupts anything running on the machine.`)) return;
    }
    setPowerBusy(node.name);
    bmPower.mutate(
      { params: { name: node.name }, body: { action } },
      {
        onSuccess: (r) => {
          setPowerBusy(null);
          toast.ok(`${node.name}: ${r.body.resetType} → ${r.body.powerState}`);
        },
        onError: (err: unknown) => {
          setPowerBusy(null);
          toast.error(thrownBodyError(err) ?? `power ${action} failed`);
        },
      },
    );
  };

  const buildPutBody = () => ({
    nodes: nodes.map(toWireNode),
    bmcDefaults,
    defaults: fleetDefaults,
    network: net,
    prune: prune.length > 0 ? prune : undefined,
    baremetal: {
      nics: bmNic ? [bmNic] : [],
      arch: bmArch,
      bmcDefaults: bmDefaults,
      nodes: bmNodes.map((n) => ({
        name: n.name,
        bmc_ip: n.bmc_ip,
        bmc_mac: n.bmc_mac,
        pxe_mac: n.pxe_mac,
        arch: n.arch,
        system_id: n.system_id,
        bmc_user: n.bmc_user || null,
        bmc_pass: n.bmc_pass || null,
      })),
    },
  });

  const netChanged = srv ? NETWORK_FIELDS.filter((k) => net[k] !== srv.network[k]).length : 0;
  const defaultsChanged = srv ? DEFAULT_FIELDS.filter((k) => fleetDefaults[k] !== srv.defaults[k]).length : 0;
  const nodesChanged = srv ? countNodeDiff(nodes, srv.nodes) : 0;

  const bakedChainUrl = cfg.data?.status === 200 ? cfg.data.body.bakedChainUrl : null;
  const bakeStale = activePending?.severity === 'stale-bake';
  const bake: BakeState = bakedChainUrl === null ? 'missing' : bakeStale ? 'stale' : 'ok';

  const saveable = canSaveForm(hydrated, dirty, put.isPending);
  const save = () => {
    if (!saveable) return;
    setError(null);
    const body = buildPutBody();
    const bmErr = bmValidationError();
    if (bmErr) {
      setError({ text: bmErr, body: JSON.stringify(body) });
      return;
    }
    put.mutate(
      { body },
      {
        onSuccess: (res) => {
          setDirty(false);
          setRejected(res.body.rejected);
          preview.reset();
          setPreviewedFor(null);
          void cfg.refetch();
          toast.ok(saveToastMessage(res.body.pending ?? null));
        },
        onError: (err: unknown) => {
          setError({
            text: thrownBodyError(err) ?? 'failed to save (check VM names + MACs are unique)',
            body: JSON.stringify(body),
          });
        },
      },
    );
  };

  const shownError = error !== null && error.body === JSON.stringify(buildPutBody()) ? error.text : null;
  // the row index is the patch/remove address, so it has to survive the filter
  const indexedNodes = nodes.map((node, i) => ({ node, i }));
  const visibleNodes = indexedNodes.filter(({ node }) => nodeMatchesFilter(node, nodeFilter));
  const toggleCollapsed = (rowId: string) => setCollapsedNodes((m) => ({ ...m, [rowId]: !m[rowId] }));

  const previewBody = { nodes: nodes.map(toWireNode), defaults: fleetDefaults, network: net };
  // a preview answers for one draft against one applied topology; an edit or an apply makes it stale
  const draftKey = `${JSON.stringify(previewBody)}|${activePending?.appliedDigest ?? ''}`;
  const runPreview = () => {
    setPreviewedFor(draftKey);
    preview.mutate(
      { body: previewBody },
      { onError: (err: unknown) => toast.error(thrownBodyError(err) ?? 'could not classify this draft') },
    );
  };
  const draftPlan: ApplyPlan | null =
    dirty && previewedFor === draftKey && preview.data?.status === 200 ? preview.data.body : null;
  const livePlan = useLiveFleetPlan(activePending ?? null);
  const shownPlan = dirty ? draftPlan : livePlan;
  const verdictOf = (name: string) => shownPlan?.items.find((i) => i.name === name) ?? null;

  const rail: RailItem[] = [
    { id: 'NETWORK', label: 'network', changed: netChanged },
    { id: 'DEFAULTS', label: 'defaults', changed: defaultsChanged },
    { id: 'NODES', label: 'nodes', changed: nodesChanged, note: `${nodes.length}` },
    ...(tombstones.length > 0
      ? [{ id: 'REMOVED', label: 'removed', changed: prune.length, note: `${tombstones.length}` }]
      : []),
    { id: 'BAREMETAL', label: 'bare metal', changed: 0, note: `${bmNodes.length}` },
  ];
  const select = (id: string) => {
    setActive(id);
    scrollToSection(id);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:h-full lg:grid-cols-[260px_1fr]">
      <SectionRail
        items={rail}
        activeId={active}
        onSelect={select}
        footer={
          <div className="text-text-dim space-y-1 px-2 text-[10px]">
            <div>host: {hostLabel || '—'}</div>
            {source && <div>config: {source === 'local' ? 'personal overlay' : 'committed default'}</div>}
          </div>
        }
      />

      <div className="flex min-h-0 flex-col gap-4 lg:overflow-auto">
        <ApplyBar
          model={{
            overridden: netChanged + defaultsChanged + nodesChanged,
            total: NETWORK_FIELDS.length + DEFAULT_FIELDS.length + nodes.length,
            unsaved: dirty ? 1 : 0,
            cost: draftPlan
              ? `this draft: about ${fmtSpan(draftPlan.etaSec)}${draftPlan.dataLoss ? ' and wipes a disk' : ''}${draftPlan.fallbackFullRebuild ? ' (full rebuild)' : ''}`
              : undefined,
          }}
          actions={
            <>
              <button
                onClick={save}
                disabled={!saveable}
                title={hydrated ? undefined : 'waiting for the saved fleet config to load'}
                className="bg-accent/20 text-accent hover:bg-accent/30 rounded-md px-3 py-1 text-[11px] disabled:opacity-40"
              >
                {put.isPending ? 'saving…' : dirty ? 'Save config' : 'Saved'}
              </button>
              <button
                onClick={runPreview}
                disabled={!dirty || preview.isPending || !hydrated}
                className="border-border-dim text-text-muted hover:bg-hover-bg rounded border px-2 py-1 text-[11px] disabled:opacity-40"
                title={
                  dirty
                    ? 'classify this draft with the engine planner — changes nothing'
                    : 'edit the form first; the saved config is costed in the apply panel'
                }
              >
                {preview.isPending ? 'checking…' : 'Preview apply cost'}
              </button>
            </>
          }
        />
        {draftPlan && (
          <div className="border-border-dim bg-bg-secondary text-text-muted space-y-2 rounded-md border px-3 py-2 text-[11px]">
            <div>If you save this draft, applying it does:</div>
            <ApplyPlanItems plan={draftPlan} />
            <div className="text-text-dim">
              Bare-metal roster and BMC-default edits are not classified here. After you save, the fleet row in the
              apply panel decides the op.
            </div>
          </div>
        )}
        {readError && <div className="text-status-offline text-sm">failed to load fleet settings — {readError}</div>}
        {launcher.gate && <GateModal gate={launcher.gate} />}
        {launcher.hostTokenDialog}
        {launcher.stream.logHtml && <pre ref={runLog} className={RUN_LOG_CLS} />}
        <>
          <p className="text-text-dim max-w-3xl text-[11px]">
            Per-VM hardware. Saving writes your personal <span className="font-mono">stack.local.nix</span> (gitignored;
            leaves the committed defaults alone). The fleet row in the apply panel at the top of /config applies it.
            Extra disks are blank — discovery picks them up on Hydra OS Live boot.
          </p>
          <div className="border-border-dim bg-bg-secondary flex flex-wrap items-center gap-3 rounded-md border px-3 py-2">
            <span className="text-text-muted text-[11px]">Default BMC creds</span>
            <input
              aria-label="Default VM BMC username"
              value={bmcDefaults.username}
              onChange={(e) => {
                setBmcDefaults((b) => ({ ...b, username: e.target.value }));
                setDirty(true);
              }}
              placeholder="username"
              title="Default IPMI/Redfish username — applies on Rebuild / re-seed."
              className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none"
            />
            <input
              type="password"
              aria-label="Default VM BMC password"
              value={bmcDefaults.password}
              onChange={(e) => {
                setBmcDefaults((b) => ({ ...b, password: e.target.value }));
                setDirty(true);
              }}
              placeholder="password"
              title="Default IPMI/Redfish password — applies on Rebuild / re-seed."
              className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none"
            />
            <span className="text-text-dim text-[10px]">applies on Rebuild</span>
          </div>

          <NetworkSection
            id="NETWORK"
            net={net}
            zones={new Set(nodes.map((n) => n.zone)).size}
            verdict={verdictOf('network')}
            onPatch={(pn) => {
              setNet((v) => ({ ...v, ...pn }));
              setDirty(true);
              if (pn.cidr !== undefined || pn.bmcCidr !== undefined)
                setNodes((ns) => ns.map((n) => ({ ...n, effective_ip: null, effective_bmc_ip: null })));
            }}
          />

          <div
            id="DEFAULTS"
            className="border-border-dim bg-bg-secondary flex flex-wrap items-end gap-3 rounded-md border px-3 py-2"
          >
            <span className="text-text-muted self-center text-[11px]">Fleet defaults</span>
            <NumField
              rowId="defaults"
              label="vCPUs"
              value={fleetDefaults.cpus}
              effective={SPEC_FALLBACK.cpus}
              onChange={(v) => {
                setFleetDefaults((d) => ({ ...d, cpus: v }));
                setDirty(true);
              }}
              min={1}
            />
            <NumField
              rowId="defaults"
              label="RAM (MiB)"
              value={fleetDefaults.memory_mb}
              effective={SPEC_FALLBACK.memory_mb}
              onChange={(v) => {
                setFleetDefaults((d) => ({ ...d, memory_mb: v }));
                setDirty(true);
              }}
              step={512}
              min={2048}
            />
            <NumField
              rowId="defaults"
              label="OS disk (GB)"
              value={fleetDefaults.disk_gb}
              effective={SPEC_FALLBACK.disk_gb}
              onChange={(v) => {
                setFleetDefaults((d) => ({ ...d, disk_gb: v }));
                setDirty(true);
              }}
              min={1}
            />
            <label className="flex flex-col gap-0.5">
              <span className="text-text-label text-[10px] tracking-wide uppercase">arch</span>
              <select
                value={fleetDefaults.arch ?? ''}
                onChange={(e) => {
                  setFleetDefaults((d) => ({ ...d, arch: e.target.value || null }));
                  setDirty(true);
                }}
                className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-24 rounded border px-1.5 py-1 font-mono text-[11px] outline-none"
              >
                <option value="">host</option>
                {ARCH_CHOICES.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-text-dim self-center text-[10px]">
              every node that leaves a field on inherit follows these
            </span>
          </div>
        </>
        {shownError && <div className="text-status-offline text-sm">{shownError}</div>}
        <RejectedWrites rejected={rejected} />

        <>
          <div id="NODES" className="flex flex-wrap items-center gap-2">
            <input
              value={nodeFilter}
              onChange={(e) => setNodeFilter(e.target.value)}
              placeholder="filter VMs…"
              aria-label="Filter VMs by name or zone"
              className="border-border-dim bg-bg-primary text-text-primary placeholder:text-text-label focus:border-accent/50 w-44 rounded border px-2 py-1 font-mono text-[11px] outline-none"
            />
            <span className="text-text-dim text-[11px]">
              {visibleNodes.length} of {nodes.length} VMs
            </span>
          </div>
          {groupByZone(indexedNodes, ({ node }) => node.zone, zones).map((group) => {
            // grouped over every node, filtered per group: grouping the filtered list made a zone
            // whose nodes are merely hidden read as one that holds none
            const shown = group.items.filter(({ node }) => nodeMatchesFilter(node, nodeFilter));
            return (
              <div key={group.zone} className="space-y-2">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span
                    className={`font-mono text-[11px] ${group.undeclared ? 'text-status-warning' : 'text-text-muted'}`}
                  >
                    {group.zone}
                  </span>
                  <span className="text-text-dim text-[10px]">
                    {shown.length === group.items.length
                      ? `${group.items.length} VM${group.items.length === 1 ? '' : 's'}`
                      : `${shown.length} of ${group.items.length} shown`}
                  </span>
                  {group.undeclared && (
                    <span className="text-status-warning text-[10px]">
                      no zone declares this — move each VM to a declared zone, or declare it on the zones page
                    </span>
                  )}
                  {!group.undeclared && group.items.length === 0 && (
                    <span className="text-text-label text-[10px]">no VMs yet</span>
                  )}
                  {group.items.length > 0 && shown.length === 0 && (
                    <span className="text-text-label text-[10px]">every VM here is hidden by the filter</span>
                  )}
                </div>
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {shown.map(({ node, i }) => (
                    <NodeCard
                      key={node.rowId}
                      node={node}
                      index={i}
                      zones={zones}
                      cidr={net.cidr}
                      bmcCidr={net.bmcCidr}
                      verdict={verdictOf(node.name)}
                      pciList={pciList}
                      passthroughOk={passthroughOk}
                      hostLabel={hostLabel}
                      collapsed={!!collapsedNodes[node.rowId]}
                      claimedElsewhere={Object.fromEntries(
                        nodes.flatMap((n, j) => (j === i ? [] : n.passthrough.map((a) => [a, n.name] as const))),
                      )}
                      defaults={fleetDefaults}
                      onPatch={(p) => patch(i, p)}
                      onRemove={() => removeNode(i)}
                      onToggleCollapsed={() => toggleCollapsed(node.rowId)}
                      onTogglePci={(addr) => togglePassthrough(i, addr)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
          {nodes.length > 0 && visibleNodes.length === 0 && (
            <div className="text-text-dim text-[11px]">no VM matches the filter</div>
          )}
          <button
            onClick={() => addNode()}
            className="border-border-dim text-text-muted hover:bg-hover-bg w-full rounded-md border border-dashed px-3 py-2 text-sm lg:w-auto"
          >
            + Add VM
          </button>
        </>

        {tombstones.length > 0 && (
          <RemovedSection
            id="REMOVED"
            tombstones={tombstones}
            prune={prune}
            onToggle={(name) => {
              setPrune((v) => (v.includes(name) ? v.filter((n) => n !== name) : [...v, name]));
              setDirty(true);
            }}
          />
        )}

        <div className="border-border-dim border-t" />

        <BareMetalEditor
          id="BAREMETAL"
          isLinux={isLinux}
          nicList={nicList}
          bmNic={bmNic}
          onNic={(v) => {
            setBmNic(v);
            setDirty(true);
          }}
          bmArch={bmArch}
          onArch={(v) => {
            setBmArch(v);
            setDirty(true);
          }}
          bmDefaults={bmDefaults}
          onDefaults={(d) => {
            setBmDefaults(d);
            setDirty(true);
          }}
          nodes={bmNodes}
          onPatch={patchBm}
          onAdd={addBmNode}
          onRemove={removeBmNode}
          onPower={powerAction}
          powerBusy={powerBusy}
          bakedChainUrl={bakedChainUrl}
          bakeStale={bakeStale}
          machines={machines.data?.status === 200 ? machines.data.body : []}
          findingsByNode={groupFindingsByNode(readiness.data?.status === 200 ? readiness.data.body.findings : [])}
          bake={bake}
          hubWeb={hubWebUrl(appLinks.data?.status === 200 ? appLinks.data.body : [])}
          uplink={uplink}
          onConfigure={configureBusy ? null : () => launchTracked('baremetal-uplink-prefix', trackConfigure)}
          dirty={dirty}
        />

        <FleetReset dirty={dirty} planesChange={isPlanesChange} />
      </div>

      <UnsavedNavGate dirty={dirty} what="fleet" />
    </div>
  );
}

/** Both planes of the fleet network. rendered_netplan is refused by the engine on a multi-zone fleet
 *  and alongside dhcp, so the control is disabled with that reason rather than left to fail late. */
function NetworkSection({
  id,
  net,
  zones,
  verdict,
  onPatch,
}: {
  id: string;
  net: FleetNetwork;
  zones: number;
  verdict: ApplyPlan['items'][number] | null;
  onPatch: (p: Partial<FleetNetwork>) => void;
}) {
  const netplanBlocked = zones > 1 ? `${zones} zones share one cidr` : net.dhcp ? 'dhcp is on' : null;
  const text = (label: string, key: 'name' | 'cidr' | 'bmcCidr' | 'domain', width: string) => (
    <label className="flex flex-col gap-0.5">
      <span className="text-text-label text-[10px] tracking-wide uppercase">{label}</span>
      <input
        value={net[key]}
        onChange={(e) => onPatch({ [key]: e.target.value })}
        className={`border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 ${width} rounded border px-1.5 py-1 font-mono text-[11px] outline-none`}
      />
    </label>
  );
  return (
    <div id={id} className="border-border-dim bg-bg-secondary space-y-2 rounded-md border px-3 py-2">
      <div className="flex flex-wrap items-end gap-3">
        <span className="text-text-muted self-center text-[11px]">Network</span>
        {text('name', 'name', 'w-32')}
        {text('data cidr', 'cidr', 'w-40')}
        {text('bmc cidr', 'bmcCidr', 'w-40')}
        {text('domain', 'domain', 'w-32')}
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <label className="text-text-muted flex items-center gap-1.5 text-[11px]">
          <input type="checkbox" checked={net.dhcp} onChange={(e) => onPatch({ dhcp: e.target.checked })} />
          dhcp
        </label>
        <label className="text-text-muted flex items-center gap-1.5 text-[11px]">
          <input
            type="checkbox"
            checked={net.renderedNetplan}
            disabled={netplanBlocked !== null && !net.renderedNetplan}
            onChange={(e) => onPatch({ renderedNetplan: e.target.checked })}
          />
          rendered netplan
        </label>
        {netplanBlocked && !net.renderedNetplan && (
          <span className="text-status-warning/80 text-[10px]">unavailable — {netplanBlocked}</span>
        )}
        {verdict && verdict.action !== 'noop' && (
          <span className="text-status-warning/90 text-[10px]">
            applying: {verdict.action} — {verdict.reason}
          </span>
        )}
      </div>
    </div>
  );
}

/** Nodes the overlay holds out with `enable = false`. Nothing pruned them before, so they accumulate.
 *  Remove drops the tombstone and compacts, which re-identifies every later node. */
function RemovedSection({
  id,
  tombstones,
  prune,
  onToggle,
}: {
  id: string;
  tombstones: FleetTombstone[];
  prune: string[];
  onToggle: (name: string) => void;
}) {
  return (
    <details id={id} className="border-border-dim bg-bg-secondary rounded-md border px-3 py-2">
      <summary className="text-text-muted cursor-pointer list-none text-[11px]">
        ▸ Removed ({tombstones.length})
        {prune.length > 0 && <span className="text-accent"> · {prune.length} to drop</span>}
      </summary>
      <div className="mt-2 space-y-1">
        {tombstones.map((t) => (
          <div key={t.name} className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-text-primary w-24 font-mono">{t.name}</span>
            <span className="text-text-dim w-20">{t.zone}</span>
            {t.baseDeclared ? (
              <span
                className="text-text-label"
                title="another file still declares this node, so dropping the tombstone brings it back"
              >
                disabled in place — the base still declares it
              </span>
            ) : (
              <button
                onClick={() => onToggle(t.name)}
                aria-pressed={prune.includes(t.name)}
                className={[
                  'rounded border px-2 py-0.5 text-[10px] transition',
                  prune.includes(t.name)
                    ? 'border-status-offline/50 bg-status-offline/10 text-status-offline'
                    : 'border-border-dim text-text-muted hover:bg-hover-bg',
                ].join(' ')}
                title="drop this tombstone on save; every later node keeps its own index"
              >
                {prune.includes(t.name) ? 'will be removed' : 'remove'}
              </button>
            )}
          </div>
        ))}
      </div>
    </details>
  );
}

function NodeCard({
  node,
  index,
  zones,
  cidr,
  bmcCidr,
  verdict,
  pciList,
  passthroughOk,
  hostLabel,
  collapsed,
  claimedElsewhere,
  defaults,
  onPatch,
  onRemove,
  onToggleCollapsed,
  onTogglePci,
}: {
  node: EditNode;
  index: number;
  zones: string[];
  cidr: string;
  bmcCidr: string;
  verdict: ApplyPlan['items'][number] | null;
  pciList: PciDevice[];
  passthroughOk: boolean;
  hostLabel: string;
  collapsed: boolean;
  claimedElsewhere: Record<string, string>;
  defaults: FleetDefaults;
  onPatch: (p: Partial<EditNode>) => void;
  onRemove: () => void;
  onToggleCollapsed: () => void;
  onTogglePci: (addr: string) => void;
}) {
  const setDisk = (j: number, p: Partial<FleetNode['disks'][number]>) =>
    onPatch({ disks: node.disks.map((d, k) => (k === j ? { ...d, ...p } : d)) });
  const setNic = (j: number, p: Partial<NicSpec>) =>
    onPatch({ nics: node.nics.map((n, k) => (k === j ? { ...n, ...p } : n)) });
  const addDisk = () => onPatch({ disks: [...node.disks, { rowId: nextRowId(), size_gb: 100, type: 'ssd' }] });
  const addNic = () =>
    onPatch({
      nics: [...node.nics, { rowId: nextRowId(), mac: randMac('ee'), model: 'virtio', mtu: null, link: 'up' }],
    });
  const isLinux = hostLabel.startsWith('linux');
  const dataIp = nodeIpDisplay(node.ip, node.effective_ip, cidr, index);
  const bmcIp = nodeIpDisplay(node.bmc_ip, node.effective_bmc_ip, bmcCidr, index);
  const eff = effectiveSpec(node, defaults);

  return (
    <div
      id={`node-${node.name}`}
      className="border-border-dim bg-text-dim/[0.02] scroll-mt-2 space-y-3 rounded-lg border p-3"
    >
      {verdict && verdict.action !== 'noop' && (
        <div className="text-status-warning/90 text-[10px]">
          applying: {verdict.action} (~{verdict.etaSec}s){verdict.dataLoss ? ' · wipes this disk' : ''} —{' '}
          {verdict.reason}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          aria-label={`Toggle ${node.name}`}
          title={collapsed ? 'Show this VM’s hardware' : 'Collapse this VM'}
          className="text-text-dim hover:text-text-primary px-1 text-xs"
        >
          {collapsed ? '▸' : '▾'}
        </button>
        <input
          aria-label="VM name"
          value={node.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-32 rounded border px-2 py-1 font-mono text-sm outline-none"
        />
        <select
          aria-label="VM zone"
          value={node.zone}
          onChange={(e) => onPatch({ zone: e.target.value })}
          title="Zone this VM belongs to (Hub Zone.name). Changing it is an identity change, so Save → Rebuild nukes and rebuilds every VM, not just this one"
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 rounded border px-2 py-1 text-xs outline-none"
        >
          {(zones.includes(node.zone) ? zones : [node.zone, ...zones]).map((z) => (
            <option key={z} value={z}>
              {z}
            </option>
          ))}
        </select>
        <button
          onClick={onRemove}
          title="Remove this VM from the fleet (applies on Save → Rebuild)"
          className="border-status-offline/30 text-status-offline/80 hover:bg-status-offline/10 ml-auto rounded-md border px-2 py-1 text-xs"
        >
          ✕ remove VM
        </button>
      </div>

      {collapsed && (
        <div className="text-text-dim font-mono text-[11px]">
          {eff.cpus} vCPU · {eff.memory_mb} MiB · {eff.disk_gb} GB · {node.disks.length} extra disk
          {node.disks.length === 1 ? '' : 's'} · {dataIp.value || 'no data ip'}
        </div>
      )}

      {!collapsed && (
        <>
          <div className="grid grid-cols-3 gap-2">
            <NumField
              rowId={node.rowId}
              label="vCPUs"
              value={node.cpus}
              effective={eff.cpus}
              onChange={(v) => onPatch({ cpus: v })}
              min={1}
            />
            <NumField
              rowId={node.rowId}
              label="RAM (MiB)"
              value={node.memory_mb}
              effective={eff.memory_mb}
              onChange={(v) => onPatch({ memory_mb: v })}
              step={512}
              min={2048}
            />
            <NumField
              rowId={node.rowId}
              label="OS disk (GB)"
              value={node.disk_gb}
              effective={eff.disk_gb}
              onChange={(v) => onPatch({ disk_gb: v })}
              min={1}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-text-muted text-[11px] tracking-wide uppercase">Extra disks</span>
              <button onClick={addDisk} className="text-accent/80 hover:text-accent text-[11px]">
                + disk
              </button>
            </div>
            {node.disks.length === 0 && <div className="text-text-dim text-[11px]">none (OS disk only)</div>}
            {node.disks.map((d, j) => (
              <div key={d.rowId} className="flex items-center gap-2 text-xs">
                <span className="text-text-dim w-7 font-mono">sd{String.fromCharCode(98 + j)}</span>
                <input
                  type="number"
                  aria-label={`sd${String.fromCharCode(98 + j)} size in GB`}
                  value={d.size_gb ?? 40}
                  onChange={(e) => setDisk(j, { size_gb: Number(e.target.value) })}
                  className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-20 rounded border px-2 py-1 outline-none"
                />
                <span className="text-text-dim">GB</span>
                <select
                  aria-label={`sd${String.fromCharCode(98 + j)} type`}
                  value={d.type ?? 'ssd'}
                  onChange={(e) => setDisk(j, { type: e.target.value as 'ssd' | 'hdd' | 'nvme' })}
                  className="border-border-dim bg-bg-primary text-text-primary rounded border px-1.5 py-1 outline-none"
                >
                  <option value="ssd">SSD</option>
                  <option value="hdd">HDD</option>
                  <option value="nvme">NVMe</option>
                </select>
                <IconButton
                  label={`Remove disk sd${String.fromCharCode(98 + j)}`}
                  onClick={() => onPatch({ disks: node.disks.filter((_, k) => k !== j) })}
                  className="text-status-offline/60 hover:text-status-offline ml-auto"
                >
                  ✕
                </IconButton>
              </div>
            ))}
          </div>

          <div className="space-y-1.5">
            <span className="text-text-muted text-[11px] tracking-wide uppercase">Network</span>
            <MacRow
              label="BMC NIC"
              hint="ipmi · identity (Redfish UUID, disk serial/WWN)"
              mac={node.ipmi_mac}
              onMac={(v) => onPatch({ ipmi_mac: v })}
              onRand={() => onPatch({ ipmi_mac: randMac('bc') })}
            >
              <input
                aria-label="BMC IP"
                value={bmcIp.value}
                placeholder="no BMC CIDR"
                title="Static BMC-plane IP — defaults to the derived .1x; type to override. Applies on Rebuild (ipmi_sim and sushy rebind to it). Must be in the BMC CIDR."
                onChange={(e) => onPatch({ bmc_ip: e.target.value || null })}
                className={`bg-bg-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none ${bmcIp.isOverride ? 'border-accent/40 text-accent/90' : 'border-border-dim text-text-primary'}`}
              />
            </MacRow>
            <MacRow
              label="Data NIC"
              hint="eth0 · virtio (PXE) · static IP"
              mac={node.data_mac}
              onMac={(v) => onPatch({ data_mac: v })}
              onRand={() => onPatch({ data_mac: randMac('da') })}
            >
              <input
                aria-label="Data IP"
                value={dataIp.value}
                placeholder="no data CIDR"
                title="Static data-plane IP — defaults to the derived .1x; type to override. Must be in the data CIDR."
                onChange={(e) => onPatch({ ip: e.target.value || null })}
                className={`bg-bg-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none ${dataIp.isOverride ? 'border-accent/40 text-accent/90' : 'border-border-dim text-text-primary'}`}
              />
              <input
                type="number"
                aria-label="Data NIC MTU"
                value={node.data_mtu ?? ''}
                placeholder="MTU"
                min={1280}
                max={9000}
                onChange={(e) => onPatch({ data_mtu: e.target.value ? Number(e.target.value) : null })}
                className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-16 rounded border px-1.5 py-1 text-[11px] outline-none"
              />
            </MacRow>

            <div className="flex items-center justify-between pt-1">
              <span className="text-text-dim text-[11px]">Extra NICs {isLinux ? '' : '(Linux only)'}</span>
              {isLinux && (
                <button onClick={addNic} className="text-accent/80 hover:text-accent text-[11px]">
                  + NIC
                </button>
              )}
            </div>
            {!isLinux ? (
              <div className="text-status-warning/70 text-[11px] leading-snug">
                Multi-NIC needs a Linux host (macOS fronts one socket_vmnet NIC). MACs above are still editable.
              </div>
            ) : node.nics.length === 0 ? (
              <div className="text-text-dim text-[11px]">none — add NICs for guest-side bonds / VLANs</div>
            ) : (
              node.nics.map((nic, j) => (
                <div key={nic.rowId} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-text-dim w-7 font-mono">eth{j + 1}</span>
                  <input
                    aria-label={`eth${j + 1} MAC`}
                    value={nic.mac}
                    onChange={(e) => setNic(j, { mac: e.target.value })}
                    className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-36 rounded border px-1.5 py-1 font-mono outline-none"
                  />
                  <IconButton
                    label={`Randomize eth${j + 1} MAC`}
                    onClick={() => setNic(j, { mac: randMac('ee') })}
                    className="text-text-dim hover:text-text-primary"
                  >
                    🎲
                  </IconButton>
                  <select
                    aria-label={`eth${j + 1} model`}
                    value={nic.model}
                    onChange={(e) => setNic(j, { model: e.target.value as NicSpec['model'] })}
                    className="border-border-dim bg-bg-primary text-text-primary rounded border px-1 py-1 outline-none"
                  >
                    {(['virtio', 'e1000e', 'e1000', 'rtl8139', 'vmxnet3'] as const).map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    value={nic.mtu ?? ''}
                    placeholder="MTU"
                    min={1280}
                    max={9000}
                    onChange={(e) => setNic(j, { mtu: e.target.value ? Number(e.target.value) : null })}
                    className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-14 rounded border px-1.5 py-1 outline-none"
                  />
                  <button
                    onClick={() => setNic(j, { link: nic.link === 'up' ? 'down' : 'up' })}
                    title="link state"
                    className={`rounded border px-1.5 py-1 ${nic.link === 'up' ? 'border-status-online/40 text-status-online/80' : 'border-border-dim text-text-dim'}`}
                  >
                    {nic.link}
                  </button>
                  <IconButton
                    label={`Remove eth${j + 1}`}
                    onClick={() => onPatch({ nics: node.nics.filter((_, k) => k !== j) })}
                    className="text-status-offline/60 hover:text-status-offline ml-auto"
                  >
                    ✕
                  </IconButton>
                </div>
              ))
            )}
          </div>

          <div className="space-y-1.5">
            <span className="text-text-muted text-[11px] tracking-wide uppercase">PCI passthrough</span>
            {!passthroughOk ? (
              <div className="text-status-warning/70 text-[11px] leading-snug">
                Unavailable on <span className="font-mono">{hostLabel}</span> — needs an amd64 Linux host with IOMMU + a
                vfio-bound device.
              </div>
            ) : pciList.length === 0 ? (
              <div className="text-text-dim text-[11px]">no passthroughable PCI devices found on this host</div>
            ) : (
              <div className="space-y-1">
                {pciList.map((p) => {
                  const takenBy = claimedElsewhere[p.addr];
                  return (
                    <label
                      key={p.addr}
                      className={`flex items-start gap-2 text-[11px] ${takenBy ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'}`}
                      title={takenBy ? `Already passed through to ${takenBy} — a PCI device can only go to one VM` : ''}
                    >
                      <input
                        type="checkbox"
                        checked={node.passthrough.includes(p.addr)}
                        disabled={!!takenBy}
                        onChange={() => onTogglePci(p.addr)}
                        className="mt-0.5"
                      />
                      <span>
                        <span className="text-accent/80">{PCI_TYPE_LABEL[p.type]}</span>{' '}
                        <span className="text-text-dim font-mono">{p.addr}</span>
                        {takenBy && <span className="text-status-warning/70"> · in use by {takenBy}</span>}
                        <span className="text-text-muted block max-w-[18rem] truncate">{p.label}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** Null means the node inherits. The control shows what it actually gets either way, and says which
 *  of the two it is showing. */
function NumField({
  rowId,
  label,
  value,
  effective,
  onChange,
  step = 1,
  min,
}: {
  rowId: string;
  label: string;
  value: number | null;
  effective: number;
  onChange: (v: number | null) => void;
  step?: number;
  min?: number;
}) {
  const inherited = value === null;
  // the label wraps only its own text: a button nested in a <label> takes the whole row as its
  // accessible name, so `inherit` would announce the entire field
  const id = `num-${rowId}-${label.replace(/[^a-zA-Z0-9]+/g, '-')}`;
  return (
    <div className="text-text-muted text-[11px]">
      <span className="mb-0.5 flex items-center gap-1.5">
        <label htmlFor={id}>{label}</label>
        {inherited ? (
          <span className="text-text-label text-[10px]" title="no per-node value — this follows the fleet default">
            inherited
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-accent/80 hover:text-accent text-[10px]"
            title={`drop this node's own value and follow the fleet default (${effective})`}
          >
            inherit
          </button>
        )}
      </span>
      <input
        id={id}
        type="number"
        value={inherited ? effective : value}
        step={step}
        min={min}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className={`border-border-dim bg-bg-primary focus:border-accent/50 w-full rounded border px-2 py-1 text-sm outline-none ${
          inherited ? 'text-text-dim' : 'text-text-primary'
        }`}
      />
    </div>
  );
}

function BareMetalEditor({
  id,
  isLinux,
  nicList,
  bmNic,
  onNic,
  bmArch,
  onArch,
  bmDefaults,
  onDefaults,
  nodes,
  onPatch,
  onAdd,
  onRemove,
  onPower,
  powerBusy,
  bakedChainUrl,
  bakeStale,
  machines,
  findingsByNode,
  bake,
  hubWeb,
  uplink,
  onConfigure,
  dirty,
}: {
  id: string;
  isLinux: boolean;
  nicList: HostNic[];
  bmNic: string;
  onNic: (v: string) => void;
  bmArch: 'amd64' | 'arm64';
  onArch: (v: 'amd64' | 'arm64') => void;
  bmDefaults: { username: string; password: string };
  onDefaults: (d: { username: string; password: string }) => void;
  nodes: BmEditNode[];
  onPatch: (i: number, p: Partial<BmEditNode>) => void;
  onAdd: () => void;
  onRemove: (i: number) => void;
  onPower: (node: BmEditNode, action: BareMetalPowerAction) => void;
  powerBusy: string | null;
  bakedChainUrl: string | null;
  bakeStale: boolean;
  machines: Machine[];
  findingsByNode: Map<string, VerifyFinding[]>;
  bake: BakeState;
  hubWeb: string | null;
  uplink: string | null;
  onConfigure: (() => void) | null;
  dirty: boolean;
}) {
  if (!isLinux) {
    return (
      <div id={id} className="text-status-warning/80 text-sm">
        Bare-metal machines need a Linux host.
      </div>
    );
  }
  return (
    <div id={id} className="space-y-4">
      <p className="text-text-dim text-[11px]">
        Bare-metal mode adds no process. It turns TFTP, proxy DHCP and strict iPXE on inside the spoke — see the spoke
        card on Stack.
      </p>
      <div className="space-y-1.5">
        <SectionHeading>Uplink NIC</SectionHeading>
        <select
          aria-label="Uplink NIC"
          value={bmNic}
          onChange={(e) => onNic(e.target.value)}
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-full max-w-md rounded border px-2 py-1.5 text-sm outline-none"
        >
          <option value="">— select a NIC —</option>
          {nicList.map((n) => (
            <option key={n.name} value={n.name} disabled={!n.ipv4}>
              {n.name}
              {n.ipv4 ? ` — ${n.ipv4}` : ' — no IPv4'}
              {n.up ? '' : ' (down)'}
            </option>
          ))}
        </select>
        {nicList.length === 0 && <div className="text-text-dim text-[11px]">no candidate NICs found on this host</div>}
        <p className="text-text-dim max-w-3xl text-[11px]">
          This NIC must be on the same L2 as the machines; your router keeps handing out IPs — the bridge only answers
          PXE boot requests (DHCP proxy). Give this host a static IP or a DHCP reservation on your router — the boot
          binaries embed this address.
        </p>
        {!bakedChainUrl ? (
          <span className="border-status-warning/40 text-status-warning/80 inline-block rounded-full border px-2 py-0.5 text-[10px]">
            no iPXE bake yet — the boot binaries carry no address, so machines will not chain here. A fleet apply bakes
            it.
          </span>
        ) : (
          <span className="border-border-dim text-text-dim inline-block rounded-full border px-2 py-0.5 text-[10px]">
            baked chain URL: {bakedChainUrl}
            {bakeStale ? ' · stale — a fleet apply re-bakes it' : ''}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="bm-fleet-arch" className="text-text-muted text-[11px]">
          Fleet arch
        </label>
        <select
          id="bm-fleet-arch"
          value={bmArch}
          onChange={(e) => onArch(e.target.value === 'arm64' ? 'arm64' : 'amd64')}
          className="border-border-dim bg-bg-primary text-text-primary rounded border px-2 py-1 text-xs outline-none"
        >
          <option value="amd64">amd64</option>
          <option value="arm64">arm64</option>
        </select>
        <span className="text-text-dim text-[10px]">
          architecture of your machines; drives which discovery images sync
        </span>
      </div>

      <div className="border-border-dim bg-bg-secondary flex flex-wrap items-center gap-3 rounded-md border px-3 py-2">
        <span className="text-text-muted text-[11px]">Default BMC creds</span>
        <input
          aria-label="Default bare-metal BMC username"
          value={bmDefaults.username}
          onChange={(e) => onDefaults({ ...bmDefaults, username: e.target.value })}
          placeholder="username"
          title="Default BMC username — applies to any machine that leaves its own creds blank."
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none"
        />
        <input
          type="password"
          aria-label="Default bare-metal BMC password"
          value={bmDefaults.password}
          onChange={(e) => onDefaults({ ...bmDefaults, password: e.target.value })}
          placeholder="password"
          title="Default BMC password — stored in a 0600 secrets file, never in git."
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none"
        />
        <span className="text-text-dim text-[10px]">applies on Apply</span>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {nodes.map((node, i) => (
          <BareMetalCard
            key={node.rowId}
            node={node}
            onPatch={(p) => onPatch(i, p)}
            onRemove={() => onRemove(i)}
            onPower={(action) => onPower(node, action)}
            powerBusy={powerBusy === node.name}
            machine={machines.find((m) => m.name === node.name)}
            findings={findingsByNode.get(node.name) ?? []}
            bake={bake}
            hubWeb={hubWeb}
            uplink={uplink}
            onConfigure={onConfigure}
            dirty={dirty}
          />
        ))}
      </div>
      <button
        onClick={onAdd}
        className="border-border-dim text-text-muted hover:bg-hover-bg w-full rounded-md border border-dashed px-3 py-2 text-sm lg:w-auto"
      >
        + Add server
      </button>

      <p className="text-text-dim max-w-3xl text-[11px]">
        Mode: DHCP proxy on <span className="font-mono">{bmNic || '—'}</span> · TFTP + iPXE from the bridge · your
        router remains the DHCP server · only the machines listed here (by PXE MAC) receive our boot offer.
      </p>
    </div>
  );
}

function BareMetalCard({
  node,
  onPatch,
  onRemove,
  onPower,
  powerBusy,
  machine,
  findings,
  bake,
  hubWeb,
  uplink,
  onConfigure,
  dirty,
}: {
  node: BmEditNode;
  onPatch: (p: Partial<BmEditNode>) => void;
  onRemove: () => void;
  onPower: (action: BareMetalPowerAction) => void;
  powerBusy: boolean;
  machine: Machine | undefined;
  findings: VerifyFinding[];
  bake: BakeState;
  hubWeb: string | null;
  uplink: string | null;
  onConfigure: (() => void) | null;
  dirty: boolean;
}) {
  const [advanced, setAdvanced] = useState(false);
  const macClass = (v: string) =>
    `bg-bg-primary focus:border-accent/50 w-40 rounded border px-1.5 py-1 font-mono text-[11px] outline-none ${
      v && !isMacStr(v) ? 'border-status-offline/60' : 'border-border-dim text-text-primary'
    }`;
  const ipClass = (v: string) =>
    `bg-bg-primary focus:border-accent/50 w-32 rounded border px-1.5 py-1 font-mono text-[11px] outline-none ${
      v && !isIpv4(v) ? 'border-status-offline/60' : 'border-border-dim text-text-primary'
    }`;
  const powerBtn = (action: BareMetalPowerAction, label: string, cls: string) => (
    <IconButton
      label={`${action === 'on' || action === 'off' ? `Power ${action}` : label} ${node.name}`}
      onClick={() => onPower(action)}
      disabled={powerBusy}
      title={`${label} via BMC (Redfish)`}
      className={`rounded border px-2 py-1 text-[11px] disabled:opacity-40 ${cls}`}
    >
      {label}
    </IconButton>
  );
  return (
    <div className="border-border-dim bg-text-dim/[0.02] space-y-3 rounded-lg border p-3">
      <div className="flex items-center gap-2">
        <input
          value={node.name}
          onChange={(e) => onPatch({ name: e.target.value })}
          placeholder="name"
          className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-40 rounded border px-2 py-1 font-mono text-sm outline-none"
        />
        <button
          onClick={onRemove}
          title="Remove this machine (applies on Save)"
          className="border-status-offline/30 text-status-offline/80 hover:bg-status-offline/10 ml-auto rounded-md border px-2 py-1 text-xs"
        >
          ✕ remove machine
        </button>
      </div>

      <div className="space-y-1.5">
        <span className="text-text-muted text-[11px] tracking-wide uppercase">BMC</span>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-text-muted w-16">BMC IP</span>
          <input
            value={node.bmc_ip}
            onChange={(e) => onPatch({ bmc_ip: e.target.value })}
            placeholder="192.168.1.50"
            className={ipClass(node.bmc_ip)}
          />
          <span className="text-text-muted w-16">BMC MAC</span>
          <input
            value={node.bmc_mac}
            onChange={(e) => onPatch({ bmc_mac: e.target.value })}
            placeholder="aa:bb:cc:dd:ee:ff"
            className={macClass(node.bmc_mac)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-text-muted w-16">BMC user</span>
          <input
            value={node.bmc_user}
            onChange={(e) => onPatch({ bmc_user: e.target.value })}
            placeholder="inherit default"
            className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-40 rounded border px-1.5 py-1 font-mono outline-none"
          />
          <span className="text-text-muted w-16">BMC pass</span>
          <input
            type="password"
            value={node.bmc_pass}
            onChange={(e) => onPatch({ bmc_pass: e.target.value })}
            placeholder="inherit default"
            className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-40 rounded border px-1.5 py-1 font-mono outline-none"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <span className="text-text-muted text-[11px] tracking-wide uppercase">PXE</span>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-text-muted w-16">PXE MAC</span>
          <input
            aria-label="PXE MAC"
            value={node.pxe_mac}
            onChange={(e) => onPatch({ pxe_mac: e.target.value })}
            placeholder="aa:bb:cc:dd:ee:ff"
            title="the NIC that firmware-PXE-boots"
            className={macClass(node.pxe_mac)}
          />
        </div>
      </div>

      <button onClick={() => setAdvanced((a) => !a)} className="text-accent/80 hover:text-accent text-[11px]">
        {advanced ? '− advanced' : '+ advanced'}
      </button>
      {advanced && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-text-muted w-16">Arch</span>
          <select
            value={node.arch ?? ''}
            onChange={(e) =>
              onPatch({ arch: e.target.value === '' ? null : e.target.value === 'arm64' ? 'arm64' : 'amd64' })
            }
            className="border-border-dim bg-bg-primary text-text-primary rounded border px-1.5 py-1 outline-none"
          >
            <option value="">fleet default</option>
            <option value="amd64">amd64</option>
            <option value="arm64">arm64</option>
          </select>
          <span className="text-text-muted w-16">System id</span>
          <input
            value={node.system_id ?? ''}
            onChange={(e) => onPatch({ system_id: e.target.value || null })}
            placeholder="Members[0]"
            title="Optional Redfish System id — set only for multi-System/blade chassis."
            className="border-border-dim bg-bg-primary text-text-primary focus:border-accent/50 w-40 rounded border px-1.5 py-1 font-mono outline-none"
          />
        </div>
      )}

      <div className="border-border-dim flex flex-wrap items-center gap-1.5 border-t pt-2">
        <span className="text-text-muted mr-1 text-[11px]">Power</span>
        {powerBtn('on', 'On', 'border-status-online/40 text-status-online/90 hover:bg-status-online/10')}
        {powerBtn('off', 'Off', 'border-status-offline/40 text-status-offline/90 hover:bg-status-offline/10')}
        {powerBtn('reset', 'Reset', 'border-border-dim text-text-muted hover:bg-hover-bg')}
        {powerBtn('powercycle', 'Power cycle', 'border-border-dim text-text-muted hover:bg-hover-bg')}
      </div>
      <BareMetalStatus
        machine={machine}
        findings={findings}
        bake={bake}
        hubWeb={hubWeb}
        pxeMac={node.pxe_mac}
        uplink={uplink}
        onConfigure={onConfigure}
        dirty={dirty}
      />
    </div>
  );
}

/** The plan-blind reset. Applying saved changes is the apply panel's fleet row; this is the way out when
 *  an apply cannot converge, and it runs through the panel's tracker so its log shows there. */
function FleetReset({ dirty, planesChange }: { dirty: boolean; planesChange: boolean }) {
  return (
    <details className="border-border-dim bg-bg-secondary rounded-md border px-3 py-2 text-[11px]">
      <summary className="text-text-muted cursor-pointer">Advanced: reset the fleet</summary>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <p className="text-text-dim max-w-3xl">
          Rebuild fleet nukes every VM and rebuilds the fleet from the saved config. It ignores the apply plan, so it
          runs even when the plan would only touch one node. It skips the iPXE re-bake and the bare-metal steps; use the
          apply in the panel for those.
        </p>
        <FleetRebuildButton dirty={dirty} planesChange={planesChange} />
      </div>
    </details>
  );
}
