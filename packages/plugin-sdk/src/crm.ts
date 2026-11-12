/** @experimental */
export interface CrmVisitorContext {
  /** The visitor-tracking cookie value of the CRM, when the page sent one. */
  trackingToken?: string;
  ipAddress?: string;
  pageUri?: string;
  pageName?: string;
}

/** A marketplace demand request. The provider maps each field to its own form or record.
 * @experimental */
export interface CrmDemandRequest {
  email: string;
  gpuType: string;
  quantity: number;
  region: string;
  startDate: string;
  deviceSpecs: string;
  interconnect: boolean;
  targetTerm?: number;
  targetPrice?: number;
  context: CrmVisitorContext;
}

/** @experimental */
export interface CrmProvider {
  /** Rejects when the CRM refuses the request. The caller decides whether that fails its own operation. */
  submitDemandRequest(request: CrmDemandRequest): Promise<void>;
}
