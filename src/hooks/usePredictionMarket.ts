// React hooks for GenLayer prediction market write paths
// Provides createMarket, resolveMarket mutations with proper state management

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useWallet } from './useWallet'; // Your wallet hook
import {
  GenLayerMarketClient,
  MarketCreationParams,
  MarketResolutionParams,
  CreateMarketResult,
  ResolveMarketResult,
  BetResult,
  ClaimResult,
  MarketData,
  PredictionMarketService,
  SupabaseMarketRepository,
} from './genlayer-market-client';
import { createClient } from '@supabase/supabase-js';

// ==================== CONFIGURATION ====================

const GENLAYER_RPC_URL = import.meta.env.VITE_GENLAYER_RPC_URL || 'https://rpc.genlayer.com';
const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || '';
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Initialize clients
const genLayerClient = new GenLayerMarketClient(GENLAYER_RPC_URL, CONTRACT_ADDRESS);
const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const repository = new SupabaseMarketRepository(supabase);
const marketService = new PredictionMarketService(genLayerClient, repository);

// ==================== QUERY KEYS ====================

export const marketKeys = {
  all: ['markets'] as const,
  lists: () => [...marketKeys.all, 'list'] as const,
  list: (filters: Record<string, unknown>) => [...marketKeys.lists(), { filters }] as const,
  details: () => [...marketKeys.all, 'detail'] as const,
  detail: (marketId: string) => [...marketKeys.details(), marketId] as const,
  userBets: (address: string) => [...marketKeys.all, 'userBets', address] as const,
};

// ==================== READ HOOKS ====================

/**
 * Get all markets with optional filtering
 */
export function useMarkets(filters?: { status?: string; category?: string }) {
  return useQuery({
    queryKey: marketKeys.list(filters || {}),
    queryFn: async () => {
      if (filters?.status) {
        return marketService.getMarketsByStatus(filters.status);
      }
      if (filters?.category) {
        return marketService.getMarketsByCategory(filters.category);
      }
      // Default: get open markets
      return marketService.getMarketsByStatus('open');
    },
    staleTime: 30000, // 30 seconds
  });
}

/**
 * Get a single market by ID
 */
export function useMarket(marketId: string) {
  return useQuery({
    queryKey: marketKeys.detail(marketId),
    queryFn: () => marketService.getMarket(marketId),
    enabled: !!marketId,
    staleTime: 10000,
  });
}

/**
 * Get current user's bets across all markets
 */
export function useUserBets() {
  const { address } = useWallet();
  
  return useQuery({
    queryKey: marketKeys.userBets(address || ''),
    queryFn: () => genLayerClient.getUserBets(address!),
    enabled: !!address,
    staleTime: 30000,
  });
}

// ==================== WRITE HOOKS (MUTATIONS) ====================

/**
 * Create a new prediction market
 * Handles: argument mapping, transaction submission, receipt handling, repository sync
 */
export function useCreateMarket() {
  const queryClient = useQueryClient();
  const { address } = useWallet();

  return useMutation<CreateMarketResult, Error, MarketCreationParams>({
    mutationFn: async (params) => {
      if (!address) throw new Error('Wallet not connected');
      
      return marketService.createMarket({
        ...params,
        creatorAddress: address,
      });
    },
    onSuccess: (result) => {
      // Invalidate and refetch market lists
      queryClient.invalidateQueries({ queryKey: marketKeys.lists() });
      
      // Add new market to cache
      queryClient.setQueryData(marketKeys.detail(result.marketId), result.market);
      
      // Show success notification
      console.log('Market created:', result.marketId, result.receipt);
    },
    onError: (error) => {
      console.error('Failed to create market:', error);
      // Error handled by UI
    },
  });
}

/**
 * Resolve a market using GenLayer AI validators
 * Handles: consensus wait, receipt handling, outcome parsing, repository sync
 */
export function useResolveMarket() {
  const queryClient = useQueryClient();
  const { address } = useWallet();

  return useMutation<ResolveMarketResult, Error, MarketResolutionParams>({
    mutationFn: async (params) => {
      if (!address) throw new Error('Wallet not connected');
      
      return marketService.resolveMarket({
        ...params,
        resolverAddress: address,
      });
    },
    onSuccess: (result) => {
      // Invalidate all market queries
      queryClient.invalidateQueries({ queryKey: marketKeys.all });
      
      // Update specific market in cache
      queryClient.setQueryData(marketKeys.detail(result.marketId), result.market);
      
      // Invalidate user bets (payouts changed)
      queryClient.invalidateQueries({ queryKey: marketKeys.userBets(address!) });
      
      console.log('Market resolved:', result.marketId, result.outcome, result.receipt);
    },
    onError: (error) => {
      console.error('Failed to resolve market:', error);
    },
  });
}

/**
 * Place a bet on a market
 */
export function usePlaceBet() {
  const queryClient = useQueryClient();
  const { address } = useWallet();

  return useMutation<BetResult, Error, { marketId: string; side: 'YES' | 'NO'; amount: bigint }>({
    mutationFn: async ({ marketId, side, amount }) => {
      if (!address) throw new Error('Wallet not connected');
      
      return marketService.placeBet(marketId, side, amount, address);
    },
    onSuccess: (result, variables) => {
      // Invalidate market (totals changed)
      queryClient.invalidateQueries({ queryKey: marketKeys.detail(variables.marketId) });
      
      // Invalidate user bets
      queryClient.invalidateQueries({ queryKey: marketKeys.userBets(address!) });
      
      // Update market in cache
      queryClient.setQueryData(marketKeys.detail(variables.marketId), (old: MarketData | undefined) => {
        if (!old) return old;
        const newMarket = { ...old };
        if (variables.side === 'YES') {
          newMarket.totalYes += variables.amount;
        } else {
          newMarket.totalNo += variables.amount;
        }
        return newMarket;
      });
      
      console.log('Bet placed:', result.receipt);
    },
    onError: (error) => {
      console.error('Failed to place bet:', error);
    },
  });
}

/**
 * Claim winnings from a resolved market
 */
export function useClaim() {
  const queryClient = useQueryClient();
  const { address } = useWallet();

  return useMutation<ClaimResult, Error, string>({
    mutationFn: async (marketId) => {
      if (!address) throw new Error('Wallet not connected');
      
      return marketService.claim(marketId, address);
    },
    onSuccess: (result, marketId) => {
      // Invalidate user bets (claimed status changed)
      queryClient.invalidateQueries({ queryKey: marketKeys.userBets(address!) });
      
      // Invalidate market (payouts updated)
      queryClient.invalidateQueries({ queryKey: marketKeys.detail(marketId) });
      
      console.log('Claimed:', result.amount, result.receipt);
    },
    onError: (error) => {
      console.error('Failed to claim:', error);
    },
  });
}

// ==================== COMBINED HOOK FOR EASY USE ====================

/**
 * All-in-one hook for market operations
 * Provides both read and write operations in a single interface
 */
export function usePredictionMarket() {
  const createMarket = useCreateMarket();
  const resolveMarket = useResolveMarket();
  const placeBet = usePlaceBet();
  const claim = useClaim();
  const markets = useMarkets();
  const userBets = useUserBets();

  return {
    // Read
    markets: markets.data || [],
    isLoadingMarkets: markets.isLoading,
    marketsError: markets.error,
    userBets: userBets.data || [],
    isLoadingUserBets: userBets.isLoading,
    
    // Write
    createMarket: createMarket.mutateAsync,
    isCreatingMarket: createMarket.isPending,
    createMarketError: createMarket.error,
    
    resolveMarket: resolveMarket.mutateAsync,
    isResolvingMarket: resolveMarket.isPending,
    resolveMarketError: resolveMarket.error,
    
    placeBet: placeBet.mutateAsync,
    isPlacingBet: placeBet.isPending,
    placeBetError: placeBet.error,
    
    claim: claim.mutateAsync,
    isClaiming: claim.isPending,
    claimError: claim.error,
    
    // Helpers
    refetchMarkets: markets.refetch,
    refetchUserBets: userBets.refetch,
  };
}

export default usePredictionMarket;