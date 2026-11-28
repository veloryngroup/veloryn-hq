/**
 * Veloryn Group - Deterministic Finance Engine
 * All amounts handled strictly in integer sen (1 MYR = 100 sen)
 * Hard Cumulative Capital Ceiling: RM200.00 (20,000 sen)
 * Enforces safe-integer validation, fail-closed guards, and simulated state labeling.
 */

export const MAX_CAPITAL_MYR_SEN = 20000; // RM200.00 Hard Ceiling

export interface ReservationRequest {
  businessUnitId: 'HQ' | 'MAYURIX' | 'SKANDORA';
  allowanceId: string;
  estimatedCostMyrSen: number;
  fxBufferMultiplier?: number; // Default 1.10 (10% FX buffer)
}

export interface ReservationResult {
  success: boolean;
  reservationId?: string;
  reservedAmountSen?: number;
  error?: string;
  availableCeilingSen?: number;
}

export class FinanceManager {
  private totalCommittedCapitalSen: number = MAX_CAPITAL_MYR_SEN;
  private currentSpentSen: number = 0;
  private currentReservedSen: number = 0;

  constructor(initialSpentSen = 0, initialReservedSen = 0) {
    if (!Number.isSafeInteger(initialSpentSen) || initialSpentSen < 0) {
      throw new TypeError('initialSpentSen must be a non-negative safe integer');
    }
    if (!Number.isSafeInteger(initialReservedSen) || initialReservedSen < 0) {
      throw new TypeError('initialReservedSen must be a non-negative safe integer');
    }
    this.currentSpentSen = initialSpentSen;
    this.currentReservedSen = initialReservedSen;
  }

  public getAvailableCashSen(): number {
    return this.totalCommittedCapitalSen - (this.currentSpentSen + this.currentReservedSen);
  }

  public getSummary() {
    return {
      totalCapitalMyrSen: this.totalCommittedCapitalSen,
      spentMyrSen: this.currentSpentSen,
      reservedMyrSen: this.currentReservedSen,
      availableCashMyrSen: this.getAvailableCashSen(),
      formatted: {
        total: `RM${(this.totalCommittedCapitalSen / 100).toFixed(2)}`,
        spent: `RM${(this.currentSpentSen / 100).toFixed(2)}`,
        reserved: `RM${(this.currentReservedSen / 100).toFixed(2)}`,
        available: `RM${(this.getAvailableCashSen() / 100).toFixed(2)}`
      },
      // G1 Governance Flags: Explicitly mark in-memory state as simulated
      storageMode: 'simulated_local_memory',
      isSimulated: true,
      durableStorageBackend: 'D1_PENDING_G2'
    };
  }

  /**
   * Atomic reservation enforcing hard ceiling, safe-integer validation, and worst-case estimation
   */
  public reserve(request: ReservationRequest): ReservationResult {
    // 1. Strict input validation
    if (!request || typeof request !== 'object') {
      return { success: false, error: 'INVALID_REQUEST_BODY' };
    }

    if (!['HQ', 'MAYURIX', 'SKANDORA'].includes(request.businessUnitId)) {
      return { success: false, error: 'INVALID_BUSINESS_UNIT' };
    }

    if (!request.allowanceId || typeof request.allowanceId !== 'string') {
      return { success: false, error: 'INVALID_ALLOWANCE_ID' };
    }

    const rawCost = request.estimatedCostMyrSen;
    if (typeof rawCost !== 'number' || !Number.isSafeInteger(rawCost) || rawCost <= 0) {
      return { success: false, error: 'INVALID_RESERVATION_AMOUNT' };
    }

    // 2. Compute worst-case buffered cost with safe integer ceiling
    const fxMultiplier = request.fxBufferMultiplier ?? 1.10;
    if (typeof fxMultiplier !== 'number' || fxMultiplier < 1.0 || fxMultiplier > 2.0) {
      return { success: false, error: 'INVALID_FX_MULTIPLIER' };
    }

    // Epsilon-safe integer ceiling to eliminate IEEE 754 floating-point representation artifacts
    const worstCaseCostSen = Math.ceil(Number((rawCost * fxMultiplier).toFixed(6)));

    const available = this.getAvailableCashSen();
    if (worstCaseCostSen > available) {
      return {
        success: false,
        error: 'EXCEEDS_GLOBAL_CAPITAL_CEILING',
        availableCeilingSen: available
      };
    }

    this.currentReservedSen += worstCaseCostSen;
    return {
      success: true,
      reservationId: `RES-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      reservedAmountSen: worstCaseCostSen,
      availableCeilingSen: this.getAvailableCashSen()
    };
  }

  /**
   * Finalize transaction upon receipt of provider invoice tokens
   */
  public reconcile(reservedAmountSen: number, actualCostSen: number): boolean {
    if (!Number.isSafeInteger(reservedAmountSen) || reservedAmountSen < 0) return false;
    if (!Number.isSafeInteger(actualCostSen) || actualCostSen < 0) return false;
    if (reservedAmountSen > this.currentReservedSen) return false;

    this.currentReservedSen -= reservedAmountSen;
    this.currentSpentSen += actualCostSen;
    return true;
  }
}
