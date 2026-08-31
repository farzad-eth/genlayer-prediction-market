# GenLayer Prediction Market Template

Complete implementation of **repository-backed GenLayer write paths** for `create_market` and `resolve_market` with argument mapping and receipt handling.

## 🎯 What This Provides

| Component | Purpose |
|-----------|---------|
| `contracts/prediction_market.py` | GenLayer Intelligent Contract with `create_market`, `resolve_market`, `place_bet`, `claim` |
| `src/genlayer-market-client.ts` | TypeScript client with typed write paths + repository layer |
| `src/hooks/usePredictionMarket.ts` | React hooks for mutations with TanStack Query |
| `tests/test_prediction_market.py` | gltest direct-mode tests for full lifecycle |
| `scripts/deploy.mjs` | Deployment script |

## 🔑 Core Write Paths Implemented

### 1. `create_market` - Publish Approved Markets
```typescript
const result = await marketService.createMarket({
  question: "Will ETH > $5000 by Dec 31 2025?",
  resolutionCriteria: "ETH price on CoinGecko at market close",
  resolutionSource: "https://www.coingecko.com/en/coins/ethereum",
  closeTimestamp: Math.floor(Date.now() / 1000) + 86400 * 30, // 30 days
  creatorAddress: "0x...",
  category: "crypto",
});

// Returns:
{
  success: true,
  marketId: "market_1_1234567890",
  market: { ... },
  receipt: {
    transactionHash: "0x...",
    blockNumber: 12345,
    gasUsed: 210000,
    event: "MarketCreated"
  }
}
```

### 2. `resolve_market` - Complete Settlement via AI Consensus
```typescript
const result = await marketService.resolveMarket({
  marketId: "market_1_1234567890",
  resolverAddress: "0x...",
});

// Returns:
{
  success: true,
  marketId: "market_1_1234567890",
  outcome: "YES",
  confidence: 95,
  reasoning: "ETH price was $5,234 at close...",
  payouts: { "0x...": 1500000000000000000n },
  market: { status: "resolved", resolvedOutcome: "YES", ... },
  receipt: {
    transactionHash: "0x...",
    blockNumber: 12350,
    gasUsed: 850000,
    event: "MarketResolved",
    consensusAchieved: true
  }
}
```

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    PREDICTION MARKET SERVICE                 │
├─────────────────────────────────────────────────────────────┤
│  createMarket() ──► GenLayer Contract ──► Repository        │
│  resolveMarket() ──► GenLayer AI Consensus ──► Repository   │
│  placeBet()      ──► GenLayer Contract ──► Repository       │
│  claim()         ──► GenLayer Contract ──► Repository       │
└─────────────────────────────────────────────────────────────┘
         │                              │
         ▼                              ▼
┌─────────────────────┐      ┌─────────────────────┐
│   GenLayer Network  │      │   Supabase/Postgres │
│  (AI Validators)    │      │   (Off-chain Index) │
└─────────────────────┘      └─────────────────────┘
```

## 📁 Project Structure

```
genlayer-market-template/
├── contracts/
│   └── prediction_market.py      # GenLayer Intelligent Contract
├── src/
│   ├── genlayer-market-client.ts # TypeScript client + repository
│   └── hooks/
│       └── usePredictionMarket.ts # React hooks
├── tests/
│   └── test_prediction_market.py # gltest direct-mode tests
├── scripts/
│   └── deploy.mjs                # Deployment script
├── package.json
├── tsconfig.json
└── README.md
```

## 🚀 Quick Start

### 1. Install Dependencies
```bash
npm install
# or
pip install genlayer gltest  # For Python contract testing
```

### 2. Configure Environment
```bash
# .env
GENLAYER_RPC_URL=https://rpc.genlayer.com
DEPLOYER_PRIVATE_KEY=your_private_key
VITE_CONTRACT_ADDRESS=deployed_contract_address
VITE_GENLAYER_RPC_URL=https://rpc.genlayer.com
VITE_SUPABASE_URL=your_supabase_url
VITE_SUPABASE_ANON_KEY=your_anon_key
```

### 3. Run Tests (Direct Mode - No Studio Required)
```bash
# Python contract tests
pytest tests/test_prediction_market.py -v

# TypeScript tests
npm test
```

### 4. Deploy Contract
```bash
node scripts/deploy.mjs
```

### 5. Use in React App
```tsx
import { usePredictionMarket } from './hooks/usePredictionMarket';

function CreateMarketForm() {
  const { createMarket, isCreatingMarket } = usePredictionMarket();
  
  const handleSubmit = async (data) => {
    const result = await createMarket({
      question: data.question,
      resolutionCriteria: data.criteria,
      resolutionSource: data.source,
      closeTimestamp: data.closeDate.getTime() / 1000,
      category: data.category,
    });
    console.log('Market created:', result.marketId);
  };
  
  return <form onSubmit={handleSubmit}>...</form>;
}

function ResolveMarketButton({ marketId }) {
  const { resolveMarket, isResolvingMarket } = usePredictionMarket();
  
  return (
    <button 
      onClick={() => resolveMarket({ marketId })}
      disabled={isResolvingMarket}
    >
      {isResolvingMarket ? 'Resolving...' : 'Resolve Market'}
    </button>
  );
}
```

## 🧪 Testing

### Direct Mode (Fast, No Studio)
```bash
pytest tests/test_prediction_market.py -v
```
Tests run in milliseconds without a running GenLayer Studio instance.

### Integration Mode (Full Consensus)
```bash
gltest tests/integration/ -v -s
```
Requires GenLayer Studio running - tests actual validator consensus.

## 🔌 Integrating With Your Existing Codebase

### 1. Copy the Contract
```bash
cp contracts/prediction_market.py YOUR_PROJECT/contracts/
```

### 2. Adapt the Client
```typescript
// In your existing genlayer-client.ts, add:
import { GenLayerMarketClient } from './genlayer-market-client';

export const marketClient = new GenLayerMarketClient(
  RPC_URL,
  CONTRACT_ADDRESS,
  PRIVATE_KEY
);
```

### 3. Add Repository Layer
```typescript
// If using Supabase (already implemented):
import { SupabaseMarketRepository } from './genlayer-market-client';

const repo = new SupabaseMarketRepository(supabaseClient);
const service = new PredictionMarketService(marketClient, repo);
```

### 4. Use Write Paths
```typescript
// Your existing forecast write stays as-is
// Add these two new write paths:

// PUBLISH approved market
await service.createMarket({ ... });

// COMPLETE settlement
await service.resolveMarket({ marketId, resolverAddress });
```

## 📋 Receipt Handling

Both write paths return full transaction receipts:

```typescript
interface TransactionReceipt {
  transactionHash: string;
  blockNumber: number;
  gasUsed: bigint;
  event: 'MarketCreated' | 'MarketResolved' | 'BetPlaced' | 'Claimed';
  consensusAchieved?: boolean;  // Only for resolve_market
}
```

Map these to your existing receipt handling:
- `transactionHash` → your `txHash` field
- `blockNumber` → your `blockNumber` field  
- `gasUsed` → your `gasUsed` field
- `event` → your `eventType` field

## 🎯 Key Features

| Feature | Implementation |
|---------|----------------|
| **Argument Mapping** | Typed args → contract ABI |
| **Receipt Handling** | Full receipt + event parsing |
| **Repository Sync** | Auto-persist to Supabase/Postgres |
| **AI Consensus** | `gl.nondet.exec_prompt` + `strict_eq` |
| **Payout Calculation** | Proportional share of losing pool |
| **Fee Collection** | 2% protocol fee on bets |
| **Direct Mode Tests** | Fast CI/CD without Studio |

## 🔧 Customization

### Modify Resolution Prompt
Edit the `research_prompt` in `resolve_market()`:
```python
research_prompt = f"""
Your custom prompt here...
Market: {market["question"]}
Criteria: {market["resolution_criteria"]}
Source: {market["resolution_source"]}
"""
```

### Change Fee Structure
```python
# In place_bet():
fee = amount // 50  # 2% - change divisor for different fee
```

### Add Market Categories
```python
# In create_market():
category: str = "general"  # Add your categories
```

## 📚 References

- [GenLayer Documentation](https://docs.genlayer.com/)
- [genlayer-js SDK](https://github.com/genlayerlabs/genlayer-js)
- [gltest Direct Mode](https://github.com/genlayerlabs/genlayer-project-boilerplate)
- [Intelligent Oracle Pattern](https://github.com/genlayerlabs/intelligent-oracle)

## 📄 License

MIT - Use freely in your project.