// GenLayer Client - TypeScript wrapper for create_market and resolve_market
// Handles argument mapping, transaction submission, and receipt handling

import { GenLayerClient, TransactionReceipt, ContractCallResult } from 'genlayer-js';

export interface MarketCreationParams {
  question: string;
  resolutionCriteria: string;
  resolutionSource: string;
  closeTimestamp: number;  // Unix timestamp
  creatorAddress: string;
  category?: string;
}

export interface MarketResolutionParams {
  marketId: string;
  resolverAddress: string;
}

export interface MarketData {
  marketId: string;
  question: string;
  resolutionCriteria: string;
  resolutionSource: string;
  closeTimestamp: number;
  creator: string;
  category: string;
  status: 'open' | 'closed' | 'resolved' | 'disputed';
  createdAt: number;
  resolvedOutcome?: 'YES' | 'NO';
  resolvedAt?: number;
  totalYes: bigint;
  totalNo: bigint;
  feeCollected: bigint;
  payouts?: Record<string, bigint>;
}

export interface BetData {
  side: 'YES' | 'NO';
  amount: bigint;
  claimed: boolean;
}

export interface CreateMarketResult {
  success: boolean;
  marketId: string;
  market: MarketData;
  receipt: TransactionReceipt;
}

export interface ResolveMarketResult {
  success: boolean;
  marketId: string;
  outcome: 'YES' | 'NO';
  confidence: number;
  reasoning: string;
  payouts: Record<string, bigint>;
  market: MarketData;
  receipt: TransactionReceipt;
}

export interface BetResult {
  success: boolean;
  marketId: string;
  bet: BetData;
  receipt: TransactionReceipt;
}

export interface ClaimResult {
  success: boolean;
  marketId: string;
  amount: bigint;
  receipt: TransactionReceipt;
}

/**
 * GenLayer Prediction Market Client
 * Provides type-safe write paths for create_market and resolve_market
 * with proper argument mapping and receipt handling.
 */
export class GenLayerMarketClient {
  private client: GenLayerClient;
  private contractAddress: string;

  constructor(
    rpcUrl: string,
    contractAddress: string,
    privateKey?: string
  ) {
    this.client = new GenLayerClient({
      rpcUrl,
      privateKey,
    });
    this.contractAddress = contractAddress;
  }

  /**
   * Create a new prediction market
   * Maps arguments to contract's create_market function
   * Handles transaction submission and receipt processing
   */
  async createMarket(params: MarketCreationParams): Promise<CreateMarketResult> {
    // Validate inputs before submission
    this.validateCreateMarketParams(params);

    try {
      // Call the contract's create_market function
      // Arguments mapped to contract ABI: (question, resolution_criteria, resolution_source, close_timestamp, creator, category)
      const result = await this.client.writeContract({
        address: this.contractAddress,
        functionName: 'create_market',
        args: [
          params.question,
          params.resolutionCriteria,
          params.resolutionSource,
          BigInt(params.closeTimestamp),
          params.creatorAddress,
          params.category || 'general',
        ],
        // Wait for transaction to be mined
        waitForReceipt: true,
      });

      // Parse the result - contract returns market_id and market data
      const marketId = this.extractMarketId(result);
      const marketData = await this.getMarket(marketId);

      return {
        success: true,
        marketId,
        market: marketData,
        receipt: result.receipt,
      };
    } catch (error) {
      throw new Error(`Failed to create market: ${this.formatError(error)}`);
    }
  }

  /**
   * Resolve a market using GenLayer AI validators
   * Maps arguments to contract's resolve_market function
   * Handles consensus receipt and outcome parsing
   */
  async resolveMarket(params: MarketResolutionParams): Promise<ResolveMarketResult> {
    if (!params.marketId || !params.resolverAddress) {
      throw new Error('marketId and resolverAddress are required');
    }

    try {
      // Call the contract's resolve_market function
      // This triggers GenLayer's AI consensus mechanism
      const result = await this.client.writeContract({
        address: this.contractAddress,
        functionName: 'resolve_market',
        args: [
          params.marketId,
          params.resolverAddress,
        ],
        // Resolution takes longer due to validator consensus
        waitForReceipt: true,
        timeout: 300000, // 5 minutes for consensus
      });

      // Parse resolution result
      const outcome = this.extractOutcome(result);
      const marketData = await this.getMarket(params.marketId);

      return {
        success: true,
        marketId: params.marketId,
        outcome,
        confidence: result.returnData?.confidence || 0,
        reasoning: result.returnData?.reasoning || '',
        payouts: result.returnData?.payouts || {},
        market: marketData,
        receipt: result.receipt,
      };
    } catch (error) {
      throw new Error(`Failed to resolve market: ${this.formatError(error)}`);
    }
  }

  /**
   * Place a bet on a market
   */
  async placeBet(
    marketId: string,
    side: 'YES' | 'NO',
    amount: bigint,
    bettorAddress: string
  ): Promise<BetResult> {
    if (side !== 'YES' && side !== 'NO') {
      throw new Error('Side must be YES or NO');
    }
    if (amount <= 0n) {
      throw new Error('Bet amount must be positive');
    }

    try {
      const result = await this.client.writeContract({
        address: this.contractAddress,
        functionName: 'place_bet',
        args: [marketId, side, amount, bettorAddress],
        waitForReceipt: true,
        value: amount, // Send ETH with bet
      });

      const betData = await this.getBet(marketId, bettorAddress);

      return {
        success: true,
        marketId,
        bet: betData,
        receipt: result.receipt,
      };
    } catch (error) {
      throw new Error(`Failed to place bet: ${this.formatError(error)}`);
    }
  }

  /**
   * Claim winnings from a resolved market
   */
  async claim(marketId: string, claimantAddress: string): Promise<ClaimResult> {
    try {
      const result = await this.client.writeContract({
        address: this.contractAddress,
        functionName: 'claim',
        args: [marketId, claimantAddress],
        waitForReceipt: true,
      });

      return {
        success: true,
        marketId,
        amount: result.returnData?.amount || 0n,
        receipt: result.receipt,
      };
    } catch (error) {
      throw new Error(`Failed to claim: ${this.formatError(error)}`);
    }
  }

  // ==================== READ METHODS ====================

  /**
   * Get market data by ID
   */
  async getMarket(marketId: string): Promise<MarketData> {
    const result = await this.client.readContract({
      address: this.contractAddress,
      functionName: 'get_market',
      args: [marketId],
    });
    return this.parseMarketData(result);
  }

  /**
   * Get all bets for a market
   */
  async getMarketBets(marketId: string): Promise<Record<string, BetData>> {
    const result = await this.client.readContract({
      address: this.contractAddress,
      functionName: 'get_market_bets',
      args: [marketId],
    });
    return this.parseBets(result);
  }

  /**
   * Get user's bet in a specific market
   */
  async getBet(marketId: string, address: string): Promise<BetData> {
    const bets = await this.getMarketBets(marketId);
    return bets[address] || { side: 'YES', amount: 0n, claimed: false };
  }

  /**
   * Get all bets by a user across all markets
   */
  async getUserBets(address: string): Promise<Array<BetData & { marketId: string; marketQuestion: string }>> {
    const result = await this.client.readContract({
      address: this.contractAddress,
      functionName: 'get_user_bets',
      args: [address],
    });
    return this.parseUserBets(result);
  }

  /**
   * Get markets by status
   */
  async getMarketsByStatus(status: string): Promise<MarketData[]> {
    const result = await this.client.readContract({
      address: this.contractAddress,
      functionName: 'get_markets_by_status',
      args: [status],
    });
    return this.parseMarketArray(result);
  }

  /**
   * Get markets by category
   */
  async getMarketsByCategory(category: string): Promise<MarketData[]> {
    const result = await this.client.readContract({
      address: this.contractAddress,
      functionName: 'get_markets_by_category',
      args: [category],
    });
    return this.parseMarketArray(result);
  }

  // ==================== HELPER METHODS ====================

  private validateCreateMarketParams(params: MarketCreationParams): void {
    if (!params.question || params.question.trim().length === 0) {
      throw new Error('Question is required');
    }
    if (!params.resolutionCriteria || params.resolutionCriteria.trim().length === 0) {
      throw new Error('Resolution criteria is required');
    }
    if (!params.resolutionSource || params.resolutionSource.trim().length === 0) {
      throw new Error('Resolution source is required');
    }
    if (params.closeTimestamp <= Math.floor(Date.now() / 1000)) {
      throw new Error('Close timestamp must be in the future');
    }
    if (!params.creatorAddress || !this.isValidAddress(params.creatorAddress)) {
      throw new Error('Valid creator address is required');
    }
  }

  private isValidAddress(address: string): boolean {
    return /^0x[a-fA-F0-9]{40}$/.test(address);
  }

  private extractMarketId(result: ContractCallResult): string {
    // Contract returns market_id in returnData or events
    if (result.returnData?.market_id) return result.returnData.market_id;
    if (result.events?.MarketCreated?.[0]?.market_id) return result.events.MarketCreated[0].market_id;
    throw new Error('Market ID not found in transaction result');
  }

  private extractOutcome(result: ContractCallResult): 'YES' | 'NO' {
    if (result.returnData?.outcome) return result.returnData.outcome;
    if (result.events?.MarketResolved?.[0]?.outcome) return result.events.MarketResolved[0].outcome;
    throw new Error('Outcome not found in transaction result');
  }

  private parseMarketData(data: any): MarketData {
    return {
      marketId: data.market_id,
      question: data.question,
      resolutionCriteria: data.resolution_criteria,
      resolutionSource: data.resolution_source,
      closeTimestamp: Number(data.close_timestamp),
      creator: data.creator,
      category: data.category,
      status: data.status,
      createdAt: Number(data.created_at),
      resolvedOutcome: data.resolved_outcome,
      resolvedAt: data.resolved_at ? Number(data.resolved_at) : undefined,
      totalYes: BigInt(data.total_yes || 0),
      totalNo: BigInt(data.total_no || 0),
      feeCollected: BigInt(data.fee_collected || 0),
      payouts: data.payouts ? Object.fromEntries(
        Object.entries(data.payouts).map(([k, v]) => [k, BigInt(v)])
      ) : undefined,
    };
  }

  private parseMarketArray(data: any[]): MarketData[] {
    return data.map(item => this.parseMarketData(item));
  }

  private parseBets(data: any): Record<string, BetData> {
    const bets: Record<string, BetData> = {};
    for (const [address, bet] of Object.entries(data)) {
      bets[address] = {
        side: (bet as any).side,
        amount: BigInt((bet as any).amount),
        claimed: (bet as any).claimed,
      };
    }
    return bets;
  }

  private parseUserBets(data: any[]): Array<BetData & { marketId: string; marketQuestion: string }> {
    return data.map(item => ({
      marketId: item.market_id,
      marketQuestion: item.market_question,
      side: item.side,
      amount: BigInt(item.amount),
      claimed: item.claimed,
    }));
  }

  private formatError(error: unknown): string {
    if (error instanceof Error) return error.message;
    if (typeof error === 'string') return error;
    return JSON.stringify(error);
  }
}

// ==================== REPOSITORY LAYER ====================

/**
 * Repository for persisting market data off-chain
 * Maps to database (PostgreSQL/Supabase) for indexing and querying
 */
export interface MarketRepository {
  saveMarket(market: MarketData): Promise<void>;
  getMarket(marketId: string): Promise<MarketData | null>;
  updateMarket(market: MarketData): Promise<void>;
  getMarketsByStatus(status: string): Promise<MarketData[]>;
  getMarketsByCategory(category: string): Promise<MarketData[]>;
  saveBet(marketId: string, address: string, bet: BetData): Promise<void>;
  getBet(marketId: string, address: string): Promise<BetData | null>;
  markBetClaimed(marketId: string, address: string): Promise<void>;
}

/**
 * Supabase implementation of MarketRepository
 */
export class SupabaseMarketRepository implements MarketRepository {
  constructor(private supabase: any) {}

  async saveMarket(market: MarketData): Promise<void> {
    const { error } = await this.supabase
      .from('markets')
      .upsert({
        market_id: market.marketId,
        question: market.question,
        resolution_criteria: market.resolutionCriteria,
        resolution_source: market.resolutionSource,
        close_timestamp: market.closeTimestamp,
        creator: market.creator,
        category: market.category,
        status: market.status,
        created_at: market.createdAt,
        resolved_outcome: market.resolvedOutcome,
        resolved_at: market.resolvedAt,
        total_yes: market.totalYes.toString(),
        total_no: market.totalNo.toString(),
        fee_collected: market.feeCollected.toString(),
        payouts: market.payouts ? JSON.stringify(
          Object.fromEntries(
            Object.entries(market.payouts).map(([k, v]) => [k, v.toString()])
          )
        ) : null,
      });

    if (error) throw error;
  }

  async getMarket(marketId: string): Promise<MarketData | null> {
    const { data, error } = await this.supabase
      .from('markets')
      .select('*')
      .eq('market_id', marketId)
      .single();

    if (error || !data) return null;
    return this.mapRowToMarket(data);
  }

  async updateMarket(market: MarketData): Promise<void> {
    await this.saveMarket(market);
  }

  async getMarketsByStatus(status: string): Promise<MarketData[]> {
    const { data, error } = await this.supabase
      .from('markets')
      .select('*')
      .eq('status', status);

    if (error) throw error;
    return (data || []).map(this.mapRowToMarket);
  }

  async getMarketsByCategory(category: string): Promise<MarketData[]> {
    const { data, error } = await this.supabase
      .from('markets')
      .select('*')
      .eq('category', category);

    if (error) throw error;
    return (data || []).map(this.mapRowToMarket);
  }

  async saveBet(marketId: string, address: string, bet: BetData): Promise<void> {
    const { error } = await this.supabase
      .from('bets')
      .upsert({
        market_id: marketId,
        address,
        side: bet.side,
        amount: bet.amount.toString(),
        claimed: bet.claimed,
      });

    if (error) throw error;
  }

  async getBet(marketId: string, address: string): Promise<BetData | null> {
    const { data, error } = await this.supabase
      .from('bets')
      .select('*')
      .eq('market_id', marketId)
      .eq('address', address)
      .single();

    if (error || !data) return null;
    return {
      side: data.side,
      amount: BigInt(data.amount),
      claimed: data.claimed,
    };
  }

  async markBetClaimed(marketId: string, address: string): Promise<void> {
    const { error } = await this.supabase
      .from('bets')
      .update({ claimed: true })
      .eq('market_id', marketId)
      .eq('address', address);

    if (error) throw error;
  }

  private mapRowToMarket(row: any): MarketData {
    return {
      marketId: row.market_id,
      question: row.question,
      resolutionCriteria: row.resolution_criteria,
      resolutionSource: row.resolution_source,
      closeTimestamp: row.close_timestamp,
      creator: row.creator,
      category: row.category,
      status: row.status,
      createdAt: row.created_at,
      resolvedOutcome: row.resolved_outcome,
      resolvedAt: row.resolved_at,
      totalYes: BigInt(row.total_yes),
      totalNo: BigInt(row.total_no),
      feeCollected: BigInt(row.fee_collected),
      payouts: row.payouts ? Object.fromEntries(
        Object.entries(JSON.parse(row.payouts)).map(([k, v]) => [k, BigInt(v as string)])
      ) : undefined,
    };
  }
}

// ==================== SERVICE LAYER ====================

/**
 * High-level service combining GenLayer client with repository
 * Handles the complete write path with persistence
 */
export class PredictionMarketService {
  constructor(
    private genLayerClient: GenLayerMarketClient,
    private repository: MarketRepository
  ) {}

  /**
   * Complete create_market flow: contract write + repository persistence
   */
  async createMarket(params: MarketCreationParams): Promise<CreateMarketResult> {
    // 1. Write to GenLayer contract
    const result = await this.genLayerClient.createMarket(params);

    // 2. Persist to repository
    await this.repository.saveMarket(result.market);

    return result;
  }

  /**
   * Complete resolve_market flow: contract write + repository update
   */
  async resolveMarket(params: MarketResolutionParams): Promise<ResolveMarketResult> {
    // 1. Write to GenLayer contract (triggers AI consensus)
    const result = await this.genLayerClient.resolveMarket(params);

    // 2. Update repository with resolution
    await this.repository.updateMarket(result.market);

    // 3. Persist payouts for each bettor
    for (const [address, amount] of Object.entries(result.payouts)) {
      const bet = await this.repository.getBet(params.marketId, address);
      if (bet) {
        bet.claimed = amount > 0n; // Pre-mark as claimed if no payout
        await this.repository.saveBet(params.marketId, address, bet);
      }
    }

    return result;
  }

  /**
   * Complete bet flow: contract write + repository persistence
   */
  async placeBet(
    marketId: string,
    side: 'YES' | 'NO',
    amount: bigint,
    bettorAddress: string
  ): Promise<BetResult> {
    const result = await this.genLayerClient.placeBet(marketId, side, amount, bettorAddress);
    await this.repository.saveBet(marketId, bettorAddress, result.bet);
    return result;
  }

  /**
   * Complete claim flow: contract write + repository update
   */
  async claim(marketId: string, claimantAddress: string): Promise<ClaimResult> {
    const result = await this.genLayerClient.claim(marketId, claimantAddress);
    await this.repository.markBetClaimed(marketId, claimantAddress);
    return result;
  }

  // Delegate read methods
  async getMarket(marketId: string): Promise<MarketData | null> {
    return this.repository.getMarket(marketId);
  }

  async getMarketsByStatus(status: string): Promise<MarketData[]> {
    return this.repository.getMarketsByStatus(status);
  }

  async getMarketsByCategory(category: string): Promise<MarketData[]> {
    return this.repository.getMarketsByCategory(category);
  }
}

export default GenLayerMarketClient;