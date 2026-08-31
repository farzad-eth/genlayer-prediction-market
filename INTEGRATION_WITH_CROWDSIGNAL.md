# Integrating with CrowdSignal Registry

This guide shows how to connect the GenLayer Prediction Market template with your existing `CrowdSignalRegistry` contract from the `crowdsignal` project.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      CrowdSignalRegistry                        │
│  ┌─────────────────┐    ┌─────────────────┐                    │
│  │  create_market  │    │ resolve_market  │                    │
│  │  (from template)│    │  (from template)│                    │
│  └────────┬────────┘    └────────┬────────┘                    │
│           │                      │                              │
│           ▼                      ▼                              │
│  ┌─────────────────────────────────────────┐                   │
│  │         Forecast Markets Storage        │                   │
│  │  (markets, forecasts, user profiles)    │                   │
│  └─────────────────────────────────────────┘                   │
└─────────────────────────────────────────────────────────────────┘
```

## Integration Points

### 1. Shared Types

The template's `MarketParams` and `Market` types align with CrowdSignal's market structure:

```python
# From template (contracts/prediction_market.py)
class MarketParams:
    question: str
    outcomes: List[str]
    category: str
    closes_at: datetime
    resolution_rule: str
    source_url: str

# Maps to CrowdSignal's market dict:
{
    "market_id": "signal_1",
    "creator": "0x...",
    "question": "...",
    "outcome_a": "...",
    "outcome_b": "...",
    "category": "Open",
    "closes_at": "2026-10-18T18:00:00Z",
    "source_url": "https://...",
    "resolution_rule": "...",
    "state": "OPEN",
    ...
}
```

### 2. Contract Integration Pattern

Create a wrapper contract that delegates to both systems:

```python
# contracts/prediction_market_integrated.py
from genlayer import *
import genlayer.gl as gl
import json

# Import your existing CrowdSignal logic
# from CrowdSignalRegistry import CrowdSignalRegistry

class PredictionMarketWithCrowdSignal(gl.Contract):
    """
    Integrated Prediction Market that:
    1. Creates markets via template's create_market
    2. Registers with CrowdSignalRegistry for forecasting
    3. Resolves via template's resolve_market
    4. Updates CrowdSignal user profiles on resolution
    """
    
    owner: str
    prediction_market: gl.Address  # The template contract
    crowd_signal_registry: gl.Address  # Your existing contract
    
    def __init__(self, crowd_signal_registry_address: str):
        self.owner = str(gl.message.sender_address)
        self.crowd_signal_registry = gl.Address(crowd_signal_registry_address)
        # Deploy the prediction market template as a sub-contract
        self.prediction_market = gl.Address("")  # Set after deployment
    
    def set_prediction_market(self, address: str):
        """Call once after deploying the template contract"""
        assert str(gl.message.sender_address) == self.owner
        self.prediction_market = gl.Address(address)
    
    @gl.public.write
    def create_market_integrated(
        self,
        question: str,
        outcome_a: str,
        outcome_b: str,
        category: str,
        closes_at: str,
        resolution_rule: str,
        source_url: str
    ) -> str:
        """
        Creates a market in BOTH systems:
        1. Template's prediction market (for settlement/escrow)
        2. CrowdSignal registry (for forecasting/reputation)
        """
        # 1. Create in prediction market template (handles escrow, settlement)
        market_id = self.prediction_market.create_market(
            question=question,
            outcome_a=outcome_a,
            outcome_b=outcome_b,
            category=category,
            closes_at=closes_at,
            resolution_rule=resolution_rule,
            source_url=source_url
        )
        
        # 2. Register in CrowdSignal for forecasting
        # This allows users to forecast on the market
        self.crowd_signal_registry.create_market(
            question=question,
            outcome_a=outcome_a,
            outcome_b=outcome_b,
            closes_at=closes_at,
            source_url=source_url,
            resolution_rule=resolution_rule,
            category=category
        )
        
        return market_id
    
    @gl.public.write
    def resolve_market_integrated(self, market_id: str) -> dict:
        """
        Resolves market in BOTH systems:
        1. Template's resolve_market (settles escrow, pays winners)
        2. CrowdSignal's resolve_market (updates user profiles, reputation)
        """
        # 1. Resolve in prediction market (escrow settlement)
        result = self.prediction_market.resolve_market(market_id=market_id)
        
        # 2. Resolve in CrowdSignal (reputation updates)
        # The CrowdSignal contract fetches the outcome from the source
        crowd_result = self.crowd_signal_registry.resolve_market(market_id=market_id)
        
        return {
            "prediction_market_result": result,
            "crowd_signal_result": crowd_result,
            "market_id": market_id
        }
    
    @gl.public.view
    def get_market_combined(self, market_id: str) -> dict:
        """Get market data from both systems"""
        pm_market = self.prediction_market.get_market(market_id=market_id)
        cs_market = self.crowd_signal_registry.get_market(market_id=market_id)
        
        return {
            "prediction_market": pm_market,
            "crowd_signal": cs_market
        }
```

### 3. TypeScript Client Integration

```typescript
// src/integrations/crowdSignalIntegration.ts
import { GenLayerClient, createGenLayerClient } from '../genlayer-client';
import { PredictionMarketClient } from '../genlayer-market-client';

export class CrowdSignalIntegratedClient {
  private predictionMarket: PredictionMarketClient;
  private crowdSignalRegistry: GenLayerClient;
  
  constructor(
    predictionMarketAddress: string,
    crowdSignalRegistryAddress: string,
    rpcUrl: string = 'https://rpc.genlayer.com'
  ) {
    this.predictionMarket = new PredictionMarketClient(predictionMarketAddress, rpcUrl);
    this.crowdSignalRegistry = createGenLayerClient(crowdSignalRegistryAddress, rpcUrl);
  }
  
  async createMarketIntegrated(params: {
    question: string;
    outcomeA: string;
    outcomeB: string;
    category: string;
    closesAt: string;
    resolutionRule: string;
    sourceUrl: string;
  }) {
    // Create in both systems in parallel
    const [pmResult, csResult] = await Promise.all([
      this.predictionMarket.createMarket({
        question: params.question,
        outcomeA: params.outcomeA,
        outcomeB: params.outcomeB,
        category: params.category,
        closesAt: params.closesAt,
        resolutionRule: params.resolutionRule,
        sourceUrl: params.sourceUrl,
      }),
      this.crowdSignalRegistry.write('create_market', {
        question: params.question,
        outcome_a: params.outcomeA,
        outcome_b: params.outcomeB,
        closes_at: params.closesAt,
        source_url: params.sourceUrl,
        resolution_rule: params.resolutionRule,
        category: params.category,
      }),
    ]);
    
    return {
      marketId: pmResult.marketId,
      predictionMarketTx: pmResult.txHash,
      crowdSignalTx: csResult.txHash,
    };
  }
  
  async resolveMarketIntegrated(marketId: string) {
    const [pmResult, csResult] = await Promise.all([
      this.predictionMarket.resolveMarket(marketId),
      this.crowdSignalRegistry.write('resolve_market', { market_id: marketId }),
    ]);
    
    return {
      marketId,
      predictionMarketResult: pmResult,
      crowdSignalResult: csResult,
    };
  }
  
  async getMarketCombined(marketId: string) {
    const [pmMarket, csMarket] = await Promise.all([
      this.predictionMarket.getMarket(marketId),
      this.crowdSignalRegistry.read('get_market', { market_id: marketId }),
    ]);
    
    return { predictionMarket: pmMarket, crowdSignal: csMarket };
  }
}
```

### 4. React Hook Integration

```typescript
// src/hooks/useCrowdSignalIntegrated.ts
import { useCallback, useState } from 'react';
import { CrowdSignalIntegratedClient } from '../integrations/crowdSignalIntegration';

export function useCrowdSignalIntegrated(
  predictionMarketAddress: string,
  crowdSignalRegistryAddress: string
) {
  const [client] = useState(() => 
    new CrowdSignalIntegratedClient(predictionMarketAddress, crowdSignalRegistryAddress)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  
  const createMarket = useCallback(async (params: {
    question: string;
    outcomeA: string;
    outcomeB: string;
    category: string;
    closesAt: string;
    resolutionRule: string;
    sourceUrl: string;
  }) => {
    setLoading(true);
    setError(null);
    try {
      const result = await client.createMarketIntegrated(params);
      return result;
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [client]);
  
  const resolveMarket = useCallback(async (marketId: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await client.resolveMarketIntegrated(marketId);
      return result;
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [client]);
  
  const getMarket = useCallback(async (marketId: string) => {
    setLoading(true);
    setError(null);
    try {
      const result = await client.getMarketCombined(marketId);
      return result;
    } catch (err) {
      setError(err as Error);
      throw err;
    } finally {
      setLoading(false);
    }
  }, [client]);
  
  return {
    createMarket,
    resolveMarket,
    getMarket,
    loading,
    error,
  };
}
```

## Deployment Sequence

```bash
# 1. Deploy CrowdSignalRegistry (your existing contract)
# Already deployed at: <CROWD_SIGNAL_ADDRESS>

# 2. Deploy PredictionMarket template
node scripts/deploy.mjs --network mainnet
# Returns: <PREDICTION_MARKET_ADDRESS>

# 3. Deploy integrated wrapper
node scripts/deploy_integrated.mjs --crowd-signal <CROWD_SIGNAL_ADDRESS> --prediction-market <PREDICTION_MARKET_ADDRESS>
# Returns: <INTEGRATED_ADDRESS>

# 4. Set prediction market address on integrated contract
# (if using the wrapper pattern above)
```

## Configuration

Add to `.env`:

```env
# Existing
CROWD_SIGNAL_REGISTRY_ADDRESS=0x...

# New (after deployment)
PREDICTION_MARKET_ADDRESS=0x...
INTEGRATED_CONTRACT_ADDRESS=0x...

# RPC
GENLAYER_RPC_URL=https://rpc.genlayer.com
```

## Testing the Integration

```bash
# Run template tests
python -m pytest tests/test_prediction_market.py -v

# Run integration tests (create new test file)
python -m pytest tests/test_crowd_signal_integration.py -v
```

## Key Differences: Template vs CrowdSignal

| Feature | Template (PredictionMarket) | CrowdSignalRegistry |
|---------|---------------------------|---------------------|
| **Purpose** | Settlement, escrow, payouts | Forecasting, reputation |
| **Tokens** | Handles real value/escrow | Non-financial (points only) |
| **Resolution** | Deterministic via source URL | LLM-based assessment |
| **Participants** | Bettors (financial stake) | Forecasters (reputation stake) |
| **Outcome** | Payouts to winners | Points, streaks, leaderboard |

## Best Practices

1. **Deploy template first** — It handles the financial layer (escrow, settlement)
2. **Link via market_id** — Use the same market_id in both systems
3. **Resolve in order** — Prediction market first (settles funds), then CrowdSignal (updates reputation)
4. **Shared resolution source** — Both use the same `source_url` and `resolution_rule`
5. **Event sync** — Listen to both contracts' events for UI updates