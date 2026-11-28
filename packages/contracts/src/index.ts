/**
 * Veloryn Group - Canonical Zod Contracts & Interfaces
 * Controlling Baseline: schemas/001_initial_d1.sql & 03_Product/01_Product_Requirements.md
 */

export type BusinessUnitId = 'HQ' | 'MAYURIX' | 'SKANDORA';

export interface BusinessUnit {
  id: BusinessUnitId;
  displayName: string;
  legalStatus: 'working_unverified' | 'registered' | 'pilot';
  createdAtUtc: string;
}

export interface AgentRecord {
  id: string;
  department: string;
  roleName: string;
  reportsTo: string | null;
  personalityJson: Record<string, unknown>;
  promptVersion: string;
  modelPolicyId: string | null;
  permissionsJson: string[];
  lifecycle: 'active' | 'paused' | 'retired';
  createdAtUtc: string;
}

export interface TaskRecord {
  id: string;
  businessUnitId: BusinessUnitId;
  ownerAgentId: string | null;
  title: string;
  priority: number;
  status: 'draft' | 'queued' | 'running' | 'awaiting_review' | 'blocked' | 'failed' | 'done';
  dependenciesJson: string[];
  dueAtUtc: string | null;
  revision: number;
  createdAtUtc: string;
  updatedAtUtc: string;
}

export interface AllowanceRecord {
  id: string;
  approvalId: string;
  businessUnitId: BusinessUnitId;
  providerId: string;
  modelSetJson: string[];
  purpose: string;
  periodStartUtc: string;
  periodEndUtc: string;
  totalCeilingMyrSen: number;
  perCallCeilingMyrSen: number;
  reservedMyrSen: number;
  actualMyrSen: number;
  callLimit: number;
  callCount: number;
  autoRenew: 0; // Strictly non-recurring
  status: 'active' | 'exhausted' | 'expired' | 'revoked';
}

export interface ApprovalRecord {
  id: string;
  kind: 'content_publish' | 'spend_allowance' | 'code_deployment' | 'rights_clearance';
  businessUnitId: BusinessUnitId | null;
  subjectId: string;
  subjectDigest: string; // SHA-256 of master content or proposal
  scopeJson: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected' | 'deferred' | 'revoked' | 'expired';
  founderActorId: string | null;
  expiresAtUtc: string | null;
  decidedAtUtc: string | null;
  auditEventId: string | null;
  createdAtUtc: string;
}

export interface EventLogRecord {
  id: string;
  eventType: string;
  businessUnitId: BusinessUnitId;
  actorId: string;
  entityType: string;
  entityId: string;
  payloadJson: Record<string, unknown>;
  previousEventDigest: string | null;
  digest: string; // SHA-256 hash forming tamper-evident chain
  createdAtUtc: string;
}
