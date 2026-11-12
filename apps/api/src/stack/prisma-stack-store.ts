import { Injectable } from '@nestjs/common';
import { Prisma, StackPhase } from '@repo/database';
import { parseStack, type PersistenceStore, type RootCaRecord, type Stack, type SubCaRecord } from '@repo/stack-core';
import { PrismaClient } from 'src/prisma/prisma.client';

// Unscoped on purpose: one leader engine serves every org; StackService enforces ownership.
@Injectable()
export class PrismaStackStore implements PersistenceStore {
  constructor(private readonly prisma: PrismaClient) {}

  async init(): Promise<void> {}

  async loadStacks(): Promise<Stack[]> {
    const rows = await this.prisma.stack.findMany({ where: { deletedAt: null } });
    return rows.map((r) => parseStack(r.doc));
  }

  async saveStack(doc: Stack): Promise<void> {
    const uid = doc.metadata.uid;
    if (!uid) throw new Error('stack doc missing metadata.uid');
    const data = {
      name: doc.metadata.name,
      doc: toJson(doc),
      organizationId: doc.metadata.tenant,
      zoneId: doc.metadata.datacenter || null,
      image: doc.metadata.image ?? null,
      reconcileIntervalSeconds: doc.spec.reconcileIntervalSeconds ?? null,
    };
    // `phase` is engine runtime state written by the reconcile loop, so it is only defaulted on create.
    await this.prisma.stack.upsert({
      where: { id: uid },
      create: { id: uid, phase: StackPhase.Pending, deletedAt: null, ...data },
      update: { ...data, deletedAt: null },
    });
  }

  async deleteStack(uid: string): Promise<void> {
    await this.prisma.stack.updateMany({ where: { id: uid }, data: { deletedAt: new Date() } });
  }

  async loadRootCa(): Promise<RootCaRecord | undefined> {
    return undefined;
  }

  async saveRootCa(): Promise<void> {
    throw new Error('CA persistence is not supported');
  }

  async loadSubCas(): Promise<SubCaRecord[]> {
    return [];
  }

  async loadSubCa(): Promise<SubCaRecord | undefined> {
    return undefined;
  }

  async saveSubCa(): Promise<void> {
    throw new Error('CA persistence is not supported');
  }

  async deleteSubCa(): Promise<void> {
    throw new Error('CA persistence is not supported');
  }
}

function toJson(doc: Stack): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(doc));
}
