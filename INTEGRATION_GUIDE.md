# Integration Guide: Adding GenLayer Write Paths to Your Existing Project

This guide shows how to integrate the `create_market` and `resolve_market` write paths into your existing GenLayer forecast application.

## 🎯 What You Already Have (Forecast Write)

Based on the rejection feedback, you have a working **forecast write** that submits predictions. Keep this as-is.

## ➕ What You Need to Add

Two new repository-backed write paths:

```
Existing:     forecast_write()  ✅ (keep this)
Add:          create_market()   ❌ (publish approved markets)
Add:          resolve_market()  ❌ (complete settlement via AI consensus)
```

## 📋 Step-by-Step Integration

### 1. Add the GenLayer Contract

Copy `contracts/prediction_market.py` to your contracts folder:

```bash
cp contracts/prediction_market.py YOUR_PROJECT/contracts/
```

### 2. Deploy the Contract

```bash
# Set environment variables
export DEPLOYER_PRIVATE_KEY=your_key
export GENLAYER_RPC_URL=https://rpc.genlayer.com

# Deploy
node scripts/deploy.mjs
```

Save the deployed `CONTRACT_ADDRESS` for the next step.

### 3. Add TypeScript Client to Your Project

Copy the client and adapt to your existing patterns:

```typescript
// YOUR_PROJECT/src/lib/genlayer-market.ts
import { GenLayerMarketClient, PredictionMarketService, SupabaseMarketRepository } 
  from 'genlayer-market-template/src/genlayer-market-client';

// Initialize with YOUR existing config
const marketClient = new GenLayerMarketClient(
  import.meta.env.VITE_GENLAYER_RPC_URL,
  import.meta.env.VITE_CONTRACT_ADDRESS,
  // Use your existing wallet/signer pattern
);

// If you have Supabase, use the repository
const repository = new SupabaseMarketRepository(yourSupabaseClient);
const marketService = new PredictionMarketService(marketClient, repository);

// Export for use in your components
export { marketClient, marketService };
```

### 4. Add the Two Write Paths to Your App/Tooling

#### Path A: `create_market` - Publish Approved Markets

```typescript
// In your market approval flow (where forecasts get approved)
async function publishApprovedMarket(approvedForecast: ApprovedForecast) {
  // Map your forecast data to market creation params
  const result = await marketService.createMarket({
    question: approvedForecast.question,
    resolutionCriteria: approvedForecast.resolutionCriteria,
    resolutionSource: approvedForecast.sourceUrl,
    closeTimestamp: approvedForecast.deadlineTimestamp,
    creatorAddress: approvedForecast.creatorAddress,
    category: approvedForecast.category,
  });

  // Handle receipt - map to your existing receipt format
  const receipt = {
    txHash: result.receipt.transactionHash,
    blockNumber: result.receipt.blockNumber,
    gasUsed: result.receipt.gasUsed.toString(),
    eventType: 'MarketCreated',
    marketId: result.marketId,
    timestamp: new Date().toISOString(),
  };

  // Save to your existing receipt storage
  await saveReceipt(receipt);
  
  return result.marketId;
}
```

#### Path B: `resolve_market` - Complete Settlement

```typescript
// In your settlement/resolution flow
async function settleMarket(marketId: string, resolverAddress: string) {
  const result = await marketService.resolveMarket({
    marketId,
    resolverAddress,
  });

  // Handle receipt - map to your existing receipt format
  const receipt = {
    txHash: result.receipt.transactionHash,
    blockNumber: result.receipt.blockNumber,
    gasUsed: result.receipt.gasUsed.toString(),
    eventType: 'MarketResolved',
    marketId,
    outcome: result.outcome,
    confidence: result.confidence,
    consensusAchieved: result.receipt.consensusAchieved,
    timestamp: new Date().toISOString(),
  };

  // Save to your existing receipt storage
  await saveReceipt(receipt);

  // Process payouts using result.payouts
  for (const [address, amount] of Object.entries(result.payouts)) {
    await processPayout(address, amount);
  }

  return result;
}
```

### 5. Map Receipt Fields to Your Schema

| GenLayer Receipt | Your Schema |
|------------------|-------------|
| `transactionHash` | `txHash` / `transaction_hash` |
| `blockNumber` | `blockNumber` / `block_number` |
| `gasUsed` | `gasUsed` / `gas_used` |
| `event` | `eventType` / `event_type` |
| `consensusAchieved` | `consensus_achieved` (new field) |

### 6. Update Your Database Schema

Add these fields to your markets table:

```sql
-- Add to your existing markets table
ALTER TABLE markets ADD COLUMN IF NOT EXISTS genlayer_market_id VARCHAR(255);
ALTER TABLE markets ADD COLUMN IF NOT EXISTS genlayer_contract_address VARCHAR(42);
ALTER TABLE markets ADD COLUMN IF NOT EXISTS resolved_outcome VARCHAR(10);
ALTER TABLE markets ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMP;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS resolution_confidence INTEGER;
ALTER TABLE markets ADD COLUMN IF NOT EXISTS payouts JSONB;

-- Add to receipts table
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS consensus_achieved BOOLEAN;
ALTER TABLE receipts ADD COLUMN IF NOT EXISTS market_id VARCHAR(255);
```

### 7. Wire Up Your UI/Tooling

If you have a React frontend, use the hooks:

```tsx
// In your market management component
import { usePredictionMarket } from 'genlayer-market-template/src/hooks/usePredictionMarket';

function MarketAdminPanel() {
  const { createMarket, resolveMarket, isCreatingMarket, isResolvingMarket } = usePredictionMarket();

  const handleApproveForecast = async (forecast) => {
    const marketId = await createMarket({
      question: forecast.question,
      resolutionCriteria: forecast.criteria,
      resolutionSource: forecast.source,
      closeTimestamp: forecast.deadline,
      category: forecast.category,
    });
    // Your existing success handling
  };

  const handleResolveMarket = async (marketId) => {
    await resolveMarket({ marketId, resolverAddress: currentUser.address });
    // Your existing success handling
  };

  return (
    <div>
      {/* Your existing UI + new buttons */}
      <button onClick={() => handleApproveForecast(selectedForecast)} disabled={isCreatingMarket}>
        {isCreatingMarket ? 'Publishing...' : 'Publish Market'}
      </button>
      <button onClick={() => handleResolveMarket(selectedMarketId)} disabled={isResolvingMarket}>
        {isResolvingMarket ? 'Resolving...' : 'Resolve Market'}
      </button>
    </div>
  );
}
```

## ✅ Verification Checklist

After integration, verify:

- [ ] `create_market` transaction succeeds and returns market_id
- [ ] Market appears in GenLayer contract (`get_market` read)
- [ ] Market persisted to your repository/database
- [ ] Receipt saved with correct field mapping
- [ ] `resolve_market` triggers AI consensus (wait ~30-60s)
- [ ] Outcome is YES or NO with confidence score
- [ ] Payouts calculated correctly
- [ ] Receipt saved with `consensusAchieved: true`
- [ ] Winners can claim via `claim()` function
- [ ] Full lifecycle test passes: create → bet → resolve → claim

## 🧪 Test With Your Existing Tests

Add to your test suite:

```python
# tests/test_genlayer_integration.py
def test_create_market_integration(your_existing_test_setup):
    """Test create_market works with your existing forecast flow"""
    # 1. Create forecast via your existing flow
    forecast = create_forecast_via_your_flow()
    
    # 2. Approve it
    approved = approve_forecast(forecast.id)
    
    # 3. Publish via create_market (NEW)
    market_id = publish_approved_market(approved)
    
    # 4. Verify on-chain
    market = genlayer_client.get_market(market_id)
    assert market["question"] == forecast.question
    assert market["status"] == "open"

def test_resolve_market_integration(your_existing_test_setup):
    """Test resolve_market completes settlement"""
    # 1. Create market with bets
    market_id = create_test_market_with_bets()
    
    # 2. Resolve via resolve_market (NEW)
    result = settle_market(market_id, resolver_address)
    
    # 3. Verify outcome and payouts
    assert result["outcome"] in ["YES", "NO"]
    assert result["receipt"]["consensusAchieved"] is True
    assert len(result["payouts"]) > 0
```

## 🔗 Key Files to Reference

| File | Purpose |
|------|---------|
| `contracts/prediction_market.py` | GenLayer contract with both write functions |
| `src/genlayer-market-client.ts` | Typed client + repository layer |
| `src/hooks/usePredictionMarket.ts` | React hooks for UI integration |
| `tests/test_prediction_market.py` | Direct-mode tests for CI/CD |

## ❓ Common Issues

| Issue | Solution |
|-------|----------|
| `consensusAchieved: false` | Wait longer, check GenLayer network status |
| `Market not found` | Verify contract address matches deployed contract |
| `Invalid outcome` | Check resolution prompt in contract |
| `Receipt mapping fails` | Ensure all required fields in your schema |

---

**Result**: Your forecast write + these two paths = complete source-backed lifecycle ✅