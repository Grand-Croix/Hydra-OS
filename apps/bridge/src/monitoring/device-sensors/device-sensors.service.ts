// Partial results are intentional: a failed/timed-out probe contributes nothing, so one dead sensor endpoint never zeroes out the rest of the device.

import { Injectable } from '@nestjs/common';

import {
  CHASSIS_STATUS_MEASUREMENTS,
  HostConcurrencyGovernor,
  KIND_CDU,
  KIND_SERVER,
  chassisStatusPoints,
} from '@repo/monitoring-common';
import type { BmcCredentials } from '../../common/bmc.types';
import { logDebug, logWarning } from '../../logger/logger.service';
import { isLocalSimulationEnabled } from '../../redfish/redfish.config';
import { buildCduScrapePlan, cduMeasurements } from '../common/cdu-scrape-plan.service';

import type {
  ChassisStatusReader,
  DeviceVendorHints,
  MeasurementPoints,
  MonitoringGroup,
  RedfishProbeClient,
  ScrapePlanDeps,
  SensorPoint,
  SensorProbe,
} from './device-sensors.types';

const APP_CLASS_NAME = 'DeviceSensorsService';

const DEFAULT_REDFISH_CONCURRENCY = 3;
const DEFAULT_IPMI_CONCURRENCY = 1;
const DEFAULT_PROBE_TIMEOUT_SECONDS = 8.0;

export interface DeviceSensorsServiceOptions {
  probeTimeoutSeconds?: number;
  /** Per-host concurrency cap; a default governor is used when omitted. */
  governor?: HostConcurrencyGovernor;
  /** Absent in the CDU path and in tests that only exercise Redfish probes. */
  chassisStatus?: ChassisStatusReader;
}

export type ProbeFactory = () => RedfishProbeClient;

@Injectable()
export class DeviceSensorsService {
  private readonly vendorHints: DeviceVendorHints;
  private readonly probeFactory: ProbeFactory;
  private readonly scrapePlan: ScrapePlanDeps;
  private readonly governor: HostConcurrencyGovernor;
  private readonly probeTimeoutSeconds: number;
  private readonly chassisStatus: ChassisStatusReader | null;
  private readonly localSimulationEnabled: boolean;
  private lastAuthRejected = false;

  constructor(
    vendorHints: DeviceVendorHints,
    probeFactory: ProbeFactory | RedfishProbeClient,
    scrapePlan: ScrapePlanDeps,
    options: DeviceSensorsServiceOptions = {},
  ) {
    this.vendorHints = vendorHints;
    this.probeFactory = typeof probeFactory === 'function' ? probeFactory : () => probeFactory;
    this.scrapePlan = scrapePlan;
    this.governor =
      options.governor ??
      new HostConcurrencyGovernor({ redfish: DEFAULT_REDFISH_CONCURRENCY, ipmi: DEFAULT_IPMI_CONCURRENCY });
    this.probeTimeoutSeconds = options.probeTimeoutSeconds ?? DEFAULT_PROBE_TIMEOUT_SECONDS;
    this.chassisStatus = options.chassisStatus ?? null;
    this.localSimulationEnabled = isLocalSimulationEnabled();
  }

  get authRejected(): boolean {
    return this.lastAuthRejected;
  }

  async collect(
    deviceId: string,
    creds: BmcCredentials,
    kind: string = KIND_SERVER,
    group: MonitoringGroup = 'all',
  ): Promise<MeasurementPoints> {
    const probe = this.probeFactory();
    probe.resetAuth();
    this.lastAuthRejected = false;

    if (this.localSimulationEnabled) {
      await logDebug('local simulation enabled: skipping BMC sensor collection', {
        appClassName: APP_CLASS_NAME,
        jobId: deviceId,
      });
      return emptyDoc(kind === KIND_CDU ? cduMeasurements().map(([name]) => name) : this.scrapePlan.allMeasurements);
    }

    const selection = await this.selectProbes(deviceId, creds, kind, group);
    const doc: MeasurementPoints = emptyDoc(selection.measurementNames);

    const tasks: Promise<MeasurementPoints>[] = selection.probes.map((probeSpec) =>
      this.governor.run(deviceId, 'redfish', this.runProbe(probe, probeSpec, deviceId, creds)),
    );
    if (selection.includeChassisStatus && this.chassisStatus !== null) {
      tasks.push(this.governor.run(deviceId, 'ipmi', this.runChassisStatus(this.chassisStatus, deviceId, creds)));
    }
    const results = await Promise.all(tasks);

    for (const result of results) {
      for (const [measurement, points] of Object.entries(result)) {
        if (!(measurement in doc)) {
          doc[measurement] = [];
        }
        doc[measurement].push(...points);
      }
    }

    if (selection.derivePsuSum && !nonEmpty(doc.chassis_power_watts) && nonEmpty(doc.sensor_psu_watts)) {
      let psuTotal = 0;
      for (const point of doc.sensor_psu_watts) {
        const value = point.value;
        psuTotal += typeof value === 'number' ? value : Number(value);
      }
      doc.chassis_power_watts = [{ sensor: 'psu_sum', value: psuTotal }];
    }

    let total = 0;
    for (const points of Object.values(doc)) {
      total += points.length;
    }
    if (total === 0) {
      await logWarning(`device ${deviceId}: no sensor readings collected from ${tasks.length} probes`, {
        appClassName: APP_CLASS_NAME,
        jobId: deviceId,
      });
    }
    this.lastAuthRejected = probe.authRejected;
    return doc;
  }

  private async selectProbes(
    deviceId: string,
    creds: BmcCredentials,
    kind: string,
    group: MonitoringGroup,
  ): Promise<{
    probes: SensorProbe[];
    measurementNames: string[];
    includeChassisStatus: boolean;
    derivePsuSum: boolean;
  }> {
    if (kind === KIND_CDU) {
      const wantsCdu = group === 'all' || group === 'sensors';
      return {
        probes: wantsCdu ? buildCduScrapePlan() : [],
        measurementNames: wantsCdu ? cduMeasurements().map(([name]) => name) : [],
        includeChassisStatus: false,
        derivePsuSum: false,
      };
    }

    if (group === 'chassis_status') {
      return {
        probes: [],
        measurementNames: [...CHASSIS_STATUS_MEASUREMENTS],
        includeChassisStatus: true,
        derivePsuSum: false,
      };
    }

    const hints = await this.vendorHints.get(deviceId, creds);
    if (group === 'all') {
      return {
        probes: this.scrapePlan.buildScrapePlan(hints),
        measurementNames: [...this.scrapePlan.allMeasurements],
        includeChassisStatus: this.chassisStatus !== null,
        derivePsuSum: true,
      };
    }

    const probes = this.scrapePlan.buildGroupedScrapePlan(hints)[group];
    return {
      probes,
      measurementNames: measurementNamesOf(probes),
      includeChassisStatus: false,
      derivePsuSum: group === 'sensors',
    };
  }

  /** Queued alongside the Redfish probes so the IPMI round trip overlaps them. */
  private runChassisStatus(
    reader: ChassisStatusReader,
    deviceId: string,
    creds: BmcCredentials,
  ): () => Promise<MeasurementPoints> {
    return async () => {
      let stdout: string | null;
      try {
        stdout = await reader.read(deviceId, creds);
      } catch (error) {
        await logDebug(`chassis status probe failed (${errorTypeName(error)})`, {
          appClassName: APP_CLASS_NAME,
          jobId: deviceId,
        });
        return {};
      }
      if (stdout === null) return {};
      return chassisStatusPoints(stdout);
    };
  }

  private runProbe(
    probe: RedfishProbeClient,
    probeSpec: SensorProbe,
    deviceId: string,
    creds: BmcCredentials,
  ): () => Promise<MeasurementPoints> {
    return async () => {
      const controller = new AbortController();
      let body: Record<string, unknown> | null;
      try {
        body = await withTimeout(
          probe.get(creds.bmcIp, probeSpec.url, {
            username: creds.username,
            password: creds.password,
            jobId: deviceId,
            signal: controller.signal,
          }),
          this.probeTimeoutSeconds,
          controller,
        );
      } catch (error) {
        await logDebug(`sensor probe failed: ${probeSpec.url} (${errorTypeName(error)})`, {
          appClassName: APP_CLASS_NAME,
          jobId: deviceId,
        });
        return {};
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) {
        return {};
      }
      return this.scrapePlan.extractPoints(body, probeSpec);
    };
  }
}

function emptyDoc(measurementNames: readonly string[]): MeasurementPoints {
  const doc: MeasurementPoints = {};
  for (const name of measurementNames) {
    doc[name] = [];
  }
  return doc;
}

function nonEmpty(points: SensorPoint[] | undefined): points is SensorPoint[] {
  return Array.isArray(points) && points.length > 0;
}

function measurementNamesOf(probes: readonly SensorProbe[]): string[] {
  const names = new Set<string>();
  for (const probe of probes) {
    for (const extract of probe.extracts) {
      names.add(extract.measurement);
    }
  }
  return [...names];
}

class TimeoutError extends Error {
  constructor(seconds: number) {
    super(`probe timed out after ${seconds}s`);
    this.name = 'TimeoutError';
  }
}

async function withTimeout<T>(promise: Promise<T>, seconds: number, controller?: AbortController): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const handle = setTimeout(() => {
      controller?.abort();
      reject(new TimeoutError(seconds));
    }, seconds * 1000);
    promise.then(
      (value) => {
        clearTimeout(handle);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(handle);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

function errorTypeName(error: unknown): string {
  if (error instanceof Error) return error.name;
  return typeof error;
}
