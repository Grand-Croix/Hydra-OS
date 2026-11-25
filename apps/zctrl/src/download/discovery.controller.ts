import { stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { Readable } from 'node:stream';

import { Controller, Get, Inject, Optional, Param, Query, Req, Res } from '@nestjs/common';
import type { DiscoveryFlavor } from '@repo/utils';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { DISCOVERY_IMAGE_FILES, DISCOVERY_ISO_FILE } from '@repo/utils';
import { getErrorMessage } from '../common/error-utils.js';
import { JobIdService } from '../common/job-id.service.js';
import { apiDoc } from '../docs/api-doc.js';
import { inventoryDiscoveryImages, type FileStat } from '../startup/discovery-image-assert.js';
import {
  DISCOVERY_FETCH_RECORDER,
  DISCOVERY_ISO_RECORDER,
  type DiscoveryFetchRecorder,
  type DiscoveryIsoRecorder,
} from './boot-fetch.recorders.js';
import { DiscoveryFileError, DiscoveryFileService } from './discovery-file.service.js';
import { discoveryInventoryResponseSchema } from './discovery-inventory.schema.js';
import { ARCH_SEGMENT_RE, getDiscoveryFileConfig } from './discovery.config.js';
import { logDebug, logError, logInfo, logWarning } from './download-logger.js';
import { discoveryDownloadParamsSchema } from './download.schema.js';
import { errorResponse } from './error-response.js';
import { extractJobIdFromRequest, extractMacFromRequest } from './extract-job-id.js';

const APP_CLASS_NAME = 'routes-discovery';
const OCTET_STREAM = 'application/octet-stream';
// baked chains that predate flavors fetch the tree production served before the split, never the VM-only light one
const LEGACY_ROUTE_FLAVOR: DiscoveryFlavor = 'full';

interface ByteRange {
  startByte: number;
  endByte: number;
}

function parseIntStrict(token: string): number | null {
  const trimmed = token.trim();
  if (trimmed.length === 0) return null;
  const n = Number.parseInt(trimmed, 10);
  if (Number.isNaN(n)) return null;
  return n;
}

function parseRangeHeader(rangeHeader: string, fileSize: number): ByteRange | null {
  if (!rangeHeader.startsWith('bytes=')) return null;
  const rangeSpec = rangeHeader.slice(6);
  const dashIndex = rangeSpec.indexOf('-');
  if (dashIndex < 0) return null;

  const startPart = rangeSpec.slice(0, dashIndex);
  const endPart = rangeSpec.slice(dashIndex + 1);

  let startByte: number | null = null;
  let endByte: number | null = null;

  if (startPart !== '') {
    startByte = parseIntStrict(startPart);
    if (startByte === null) return null;
  }
  if (endPart !== '') {
    endByte = parseIntStrict(endPart);
    if (endByte === null) return null;
  } else {
    endByte = fileSize - 1;
  }

  if (startByte === null) {
    if (endPart === '') return null;
    const suffixLength = parseIntStrict(endPart);
    if (suffixLength === null) return null;
    startByte = Math.max(0, fileSize - suffixLength);
    endByte = fileSize - 1;
  }

  startByte = Math.max(0, Math.min(startByte, fileSize - 1));
  endByte = Math.max(startByte, Math.min(endByte ?? fileSize - 1, fileSize - 1));

  return { startByte, endByte };
}

function firstHeaderValue(value: string | string[] | undefined): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return null;
}

const discoveryFileResponses = {
  200: 'Discovery boot file',
  206: 'Requested byte range of the discovery boot file',
};

apiDoc({
  method: 'get',
  path: '/api/discovery/inventory',
  summary: 'Inventory of the served discovery boot files',
  responses: {
    200: {
      name: 'DiscoveryInventoryResponse',
      schema: discoveryInventoryResponseSchema,
      description: 'Per flavor and architecture file inventory',
    },
  },
});
apiDoc({
  method: 'get',
  path: '/api/discovery',
  summary: 'Download a discovery boot file of the full flavor',
  query: { name: 'DiscoveryDownloadParams', schema: discoveryDownloadParamsSchema },
  contentType: 'application/octet-stream',
  responses: discoveryFileResponses,
});
apiDoc({
  method: 'get',
  path: '/api/discovery/<flavor>/<arch>/<filename>',
  summary: 'Download a discovery boot file of a flavor',
  contentType: 'application/octet-stream',
  responses: discoveryFileResponses,
});
apiDoc({
  method: 'get',
  path: '/api/discovery/<arch>/<filename>',
  summary: 'Download a discovery boot file of the full flavor',
  contentType: 'application/octet-stream',
  responses: discoveryFileResponses,
});

@Controller()
export class DiscoveryController {
  constructor(
    private readonly jobIdService: JobIdService,
    private readonly discoveryService: DiscoveryFileService,
    @Optional()
    @Inject(DISCOVERY_FETCH_RECORDER)
    private readonly recordFetch?: DiscoveryFetchRecorder,
    @Optional()
    @Inject(DISCOVERY_ISO_RECORDER)
    private readonly recordIso?: DiscoveryIsoRecorder,
  ) {}

  // TS-only (no Python parity equivalent). Returns RELATIVE flavor/arch/name only — never the absolute discoveryDir path (unauthenticated surface; see zctrl-status.service.ts no-leak convention).
  @Get('api/discovery/inventory')
  async inventory(@Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      try {
        const baseDir = this.discoveryService.discoveryDir;
        const statFile: FileStat = async (path) => {
          try {
            const s = await stat(path);
            return { present: s.isFile(), sizeBytes: s.size, mtimeMs: Math.trunc(s.mtimeMs) };
          } catch {
            return { present: false, sizeBytes: 0, mtimeMs: 0 };
          }
        };
        const fileConfig = getDiscoveryFileConfig();
        const architectures = await inventoryDiscoveryImages(
          { discoveryDir: baseDir, flavors: fileConfig.flavors, architectures: fileConfig.architectures },
          statFile,
        );
        await reply.status(200).send(discoveryInventoryResponseSchema.parse({ architectures }));
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        logError(`Error in inventory request: ${message}`, { jobId, appClassName: APP_CLASS_NAME });
        await reply.status(500).send(errorResponse(message));
      }
    });
  }

  @Get('api/discovery')
  async downloadFile(@Query() query: unknown, @Req() req: FastifyRequest, @Res() reply: FastifyReply): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      const parsed = discoveryDownloadParamsSchema.safeParse(query ?? {});
      if (!parsed.success) {
        await reply.status(400).send(errorResponse(parsed.error.message));
        return;
      }

      await this.handleDiscoveryDownload(
        LEGACY_ROUTE_FLAVOR,
        parsed.data.arch,
        parsed.data.filename,
        jobId,
        req,
        reply,
      );
    });
  }

  @Get('api/discovery/:flavor/:arch/:filename')
  async downloadFileByFlavorPath(
    @Param('flavor') flavor: string,
    @Param('arch') arch: string,
    @Param('filename') filename: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      await this.handleDiscoveryDownload(flavor, arch, filename, jobId, req, reply);
    });
  }

  @Get('api/discovery/:arch/:filename')
  async downloadFileByPath(
    @Param('arch') arch: string,
    @Param('filename') filename: string,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply,
  ): Promise<void> {
    const jobId = extractJobIdFromRequest(req);
    await this.jobIdService.run(jobId, async () => {
      await this.handleDiscoveryDownload(LEGACY_ROUTE_FLAVOR, arch, filename, jobId, req, reply);
    });
  }

  private async handleDiscoveryDownload(
    flavor: string,
    arch: string,
    filename: string,
    jobId: string,
    req: FastifyRequest,
    reply: FastifyReply,
  ): Promise<void> {
    try {
      const startedAt = Date.now();
      const safeFilename = basename(filename);
      const relativePath = `${flavor}/${arch}/${safeFilename}`;
      const rangeHeader = firstHeaderValue(req.headers['range']);
      logInfo(
        `Discovery image request: ${relativePath} range=${rangeHeader ?? 'none'} job_id=${jobId || 'none'} mac=${extractMacFromRequest(req) ?? 'none'}`,
        { jobId, appClassName: APP_CLASS_NAME },
      );

      // flavor and arch lists must come from the same env source as the sync side, else a freshly-synced tree would 400
      const fileConfig = getDiscoveryFileConfig();
      const supportedFlavors = fileConfig.flavors;
      if (!supportedFlavors.some((supported) => supported === flavor)) {
        await reply.status(400).send(errorResponse(`Invalid flavor. Supported: ${supportedFlavors.join(', ')}`));
        return;
      }
      const supportedArches = fileConfig.architectures;
      if (!ARCH_SEGMENT_RE.test(arch) || !supportedArches.includes(arch)) {
        await reply.status(400).send(errorResponse(`Invalid architecture. Supported: ${supportedArches.join(', ')}`));
        return;
      }

      const filePath = join(this.discoveryService.discoveryDir, flavor, arch, safeFilename);

      const exists = await stat(filePath).then(
        () => true,
        () => false,
      );
      if (!exists) {
        await reply.status(404).send(errorResponse('File not found'));
        return;
      }

      const fileSize = await this.discoveryService.getFileSize(filePath);
      if (fileSize === null) {
        await reply.status(500).send(errorResponse('Unable to determine file size'));
        return;
      }

      await this.recordBootFetch(jobId, req, safeFilename);

      let range: ByteRange | null = null;
      if (rangeHeader !== null) {
        range = parseRangeHeader(rangeHeader, fileSize);
        if (range === null && rangeHeader.startsWith('bytes=') && rangeHeader.slice(6).includes('-')) {
          logDebug(`Invalid Range header format: ${rangeHeader}`, { jobId, appClassName: APP_CLASS_NAME });
        }
      }

      logInfo(`Serving discovery file: ${relativePath} (${fileSize} bytes)`, {
        jobId,
        appClassName: APP_CLASS_NAME,
      });

      const source =
        range !== null
          ? Readable.from(
              this.discoveryService.streamFile(filePath, {
                fileSize,
                startByte: range.startByte,
                endByte: range.endByte,
              }),
            )
          : Readable.from(this.discoveryService.streamFile(filePath, { fileSize }));

      const stream = this.watchStream(reply, relativePath, jobId, startedAt);
      const timeoutSeconds = fileConfig.discoveryDownloadTimeout;
      if (timeoutSeconds > 0) {
        const budgetMs = timeoutSeconds * 1000;
        const socket = reply.raw?.socket ?? null;
        let cancel: () => void = () => {};
        if (socket !== null) {
          let lastWritten = socket.bytesWritten;
          let lastProgressAt = Date.now();
          const interval = setInterval(
            () => {
              if (socket.bytesWritten !== lastWritten) {
                lastWritten = socket.bytesWritten;
                lastProgressAt = Date.now();
              } else if (Date.now() - lastProgressAt >= budgetMs) {
                clearInterval(interval);
                stream.abortedBy(`idle timeout: no send progress for ${timeoutSeconds}s`);
                source.destroy(new Error(`Idle timeout: no send progress for ${timeoutSeconds}s`));
              }
            },
            Math.max(1000, Math.min(budgetMs, 5000)),
          );
          interval.unref?.();
          cancel = (): void => clearInterval(interval);
        } else {
          const timer = setTimeout(() => {
            stream.abortedBy(`absolute timeout: download exceeded ${timeoutSeconds}s`);
            source.destroy(new Error(`Absolute timeout: download exceeded ${timeoutSeconds}s`));
          }, budgetMs);
          timer.unref?.();
          cancel = (): void => clearTimeout(timer);
        }
        source.once('end', cancel);
        source.once('close', cancel);
        source.once('error', cancel);
      }

      if (range !== null) {
        const rangeSize = range.endByte - range.startByte + 1;
        await reply
          .status(206)
          .header('content-type', OCTET_STREAM)
          .header('content-range', `bytes ${range.startByte}-${range.endByte}/${fileSize}`)
          .header('content-length', String(rangeSize))
          .header('content-disposition', `attachment; filename=${safeFilename}`)
          .send(source);
        return;
      }

      await reply
        .status(200)
        .header('content-type', OCTET_STREAM)
        .header('content-length', String(fileSize))
        .header('accept-ranges', 'bytes')
        .header('content-disposition', `attachment; filename=${safeFilename}`)
        .send(source);
    } catch (e) {
      if (e instanceof DiscoveryFileError) {
        logError(`Discovery file error: ${e.message}`, { jobId, appClassName: APP_CLASS_NAME });
        await reply.status(500).send(errorResponse(e.message));
        return;
      }
      const message = e instanceof Error ? e.message : String(e);
      logError(`Error in download request: ${message}`, { jobId, appClassName: APP_CLASS_NAME });
      await reply.status(500).send(errorResponse(message));
    }
  }

  // the access log fires on response finish, so a transfer the client drops mid-stream leaves no line without this
  // the close handler names the zone controller when its own timeout ended the stream, so a stall is not
  // blamed on the client
  private watchStream(
    reply: FastifyReply,
    relativePath: string,
    jobId: string,
    startedAt: number,
  ): { abortedBy: (reason: string) => void } {
    let zctrlAbort: string | null = null;
    const abortedBy = (reason: string): void => {
      zctrlAbort = reason;
    };
    const raw = reply.raw ?? null;
    if (raw === null) return { abortedBy };
    const socket = raw.socket ?? null;
    const writtenAtStart = socket?.bytesWritten ?? 0;
    raw.once('close', () => {
      if (raw.writableFinished) return;
      const bytesWritten = (socket?.bytesWritten ?? 0) - writtenAtStart;
      const elapsedSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
      const ending = zctrlAbort === null ? 'abandoned by the client' : `aborted by the zone controller (${zctrlAbort})`;
      logWarning(`Discovery image stream ${ending}: ${relativePath} after ${bytesWritten} bytes (${elapsedSeconds}s)`, {
        jobId,
        appClassName: APP_CLASS_NAME,
      });
    });
    return { abortedBy };
  }

  // a marker write must never keep an image from being served
  private async recordBootFetch(jobId: string, req: FastifyRequest, filename: string): Promise<void> {
    try {
      if (filename === DISCOVERY_ISO_FILE) {
        if (jobId !== '' && this.recordIso) await this.recordIso(jobId);
        return;
      }
      if (!DISCOVERY_IMAGE_FILES.includes(filename)) return;
      const mac = extractMacFromRequest(req);
      if (mac !== null && this.recordFetch) await this.recordFetch(jobId, mac, filename);
    } catch (error) {
      logWarning(`boot fetch marker write failed for ${filename}: ${getErrorMessage(error)}`, {
        jobId,
        appClassName: APP_CLASS_NAME,
      });
    }
  }
}
