/**
 * Veloryn Group - Deterministic Finance Engine
 * All amounts handled strictly in integer sen (1 MYR = 100 sen)
 * Hard Capital Ceiling: RM200.00 (20,000 sen)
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
      }
    };
  }

  /**
   * Atomic reservation enforcing hard ceiling and worst-case estimation
   */
  public reserve(request: ReservationRequest): ReservationResult {
    const fxMultiplier = request.fxBufferMultiplier ?? 1.10;
    // Epsilon-safe integer ceiling to eliminate IEEE 754 floating-point representation artifacts
    const worstCaseCostSen = Math.ceil(Number((request.estimatedCostMyrSen * fxMultiplier).toFixed(6)));

    if (worstCaseCostSen <= 0) {
      return { success: false, error: 'INVALID_RESERVATION_AMOUNT' };
    }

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
    if (reservedAmountSen > this.currentReservedSen) return false;
    this.currentReservedSen -= reservedAmountSen;
    this.currentSpentSen += actualCostSen;
    return true;
  }
}
