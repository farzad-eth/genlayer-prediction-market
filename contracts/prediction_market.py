# GenLayer Intelligent Contract: Prediction Market
# Implements create_market, resolve_market with proper argument/receipt handling

import json
from typing import Any, Dict, List, Optional

# GenLayer imports
import gl
from gl import eq_principle, nondet


class PredictionMarket:
    """
    GenLayer Intelligent Contract for prediction markets with AI-powered resolution.
    
    Lifecycle:
    1. create_market() - Deploy new market with question, criteria, deadline
    2. place_bet() - Users bet YES/NO with ETH
    3. resolve_market() - AI validators research and reach consensus
    4. claim() - Winners claim payouts
    """

    def __init__(self):
        # Market storage: market_id -> market_data
        self.markets: Dict[str, Dict] = {}
        # Bet storage: market_id -> {user_address: {side, amount, claimed}}
        self.bets: Dict[str, Dict[str, Dict]] = {}
        # Market factory counter
        self.market_counter = 0

    def create_market(
        self,
        question: str,
        resolution_criteria: str,
        resolution_source: str,
        close_timestamp: int,
        creator_address: str,
        category: str = "general"
    ) -> Dict[str, Any]:
        """
        Create a new prediction market.
        
        Args:
            question: The market question (e.g., "Will ETH > $5000 by Dec 31 2025?")
            resolution_criteria: Detailed criteria for resolution
            resolution_source: URL or source for validators to research
            close_timestamp: Unix timestamp when betting closes
            creator_address: Address of market creator
            category: Market category for filtering
            
        Returns:
            Dict with market_id, transaction receipt, and market data
        """
        # Validate inputs
        if close_timestamp <= gl.block.timestamp:
            raise ValueError("Close timestamp must be in the future")
        
        if not question or not resolution_criteria:
            raise ValueError("Question and resolution criteria are required")
        
        # Generate unique market ID
        self.market_counter += 1
        market_id = f"market_{self.market_counter}_{gl.block.timestamp}"
        
        # Create market record
        market_data = {
            "market_id": market_id,
            "question": question,
            "resolution_criteria": resolution_criteria,
            "resolution_source": resolution_source,
            "close_timestamp": close_timestamp,
            "creator": creator_address,
            "category": category,
            "status": "open",  # open, closed, resolved, disputed
            "created_at": gl.block.timestamp,
            "resolved_outcome": None,
            "resolved_at": None,
            "total_yes": 0,
            "total_no": 0,
            "fee_collected": 0,
        }
        
        # Initialize bet tracking
        self.bets[market_id] = {}
        self.markets[market_id] = market_data
        
        # Emit event for indexing
        gl.emit_event("MarketCreated", {
            "market_id": market_id,
            "question": question,
            "creator": creator_address,
            "close_timestamp": close_timestamp,
        })
        
        # Return receipt-compatible response
        return {
            "success": True,
            "market_id": market_id,
            "market": market_data,
            "receipt": {
                "transaction_hash": gl.tx.hash,
                "block_number": gl.block.number,
                "gas_used": gl.tx.gas_used,
                "event": "MarketCreated",
            }
        }

    def place_bet(
        self,
        market_id: str,
        side: str,  # "YES" or "NO"
        amount: int,  # in wei
        bettor_address: str
    ) -> Dict[str, Any]:
        """Place a bet on a market."""
        market = self.markets.get(market_id)
        if not market:
            raise ValueError("Market not found")
        
        if market["status"] != "open":
            raise ValueError("Market is not open for betting")
        
        if gl.block.timestamp >= market["close_timestamp"]:
            market["status"] = "closed"
            raise ValueError("Market has closed")
        
        if side not in ["YES", "NO"]:
            raise ValueError("Side must be YES or NO")
        
        if amount <= 0:
            raise ValueError("Bet amount must be positive")
        
        # Record bet
        if bettor_address not in self.bets[market_id]:
            self.bets[market_id][bettor_address] = {"side": side, "amount": 0, "claimed": False}
        
        self.bets[market_id][bettor_address]["amount"] += amount
        self.bets[market_id][bettor_address]["side"] = side
        
        # Update market totals
        if side == "YES":
            market["total_yes"] += amount
        else:
            market["total_no"] += amount
        
        # Collect fee (2%)
        fee = amount // 50
        market["fee_collected"] += fee
        
        gl.emit_event("BetPlaced", {
            "market_id": market_id,
            "bettor": bettor_address,
            "side": side,
            "amount": amount,
        })
        
        return {
            "success": True,
            "market_id": market_id,
            "bet": self.bets[market_id][bettor_address],
            "receipt": {
                "transaction_hash": gl.tx.hash,
                "block_number": gl.block.number,
                "gas_used": gl.tx.gas_used,
                "event": "BetPlaced",
            }
        }

    def resolve_market(
        self,
        market_id: str,
        resolver_address: str
    ) -> Dict[str, Any]:
        """
        Resolve a market using GenLayer's AI validators.
        
        This is the core GenLayer write path - validators independently
        research the outcome and reach consensus via strict_eq.
        
        Args:
            market_id: ID of market to resolve
            resolver_address: Address triggering resolution
            
        Returns:
            Dict with outcome, receipt, and payout calculations
        """
        market = self.markets.get(market_id)
        if not market:
            raise ValueError("Market not found")
        
        if market["status"] in ["resolved", "disputed"]:
            raise ValueError("Market already resolved")
        
        if gl.block.timestamp < market["close_timestamp"]:
            raise ValueError("Market has not closed yet")
        
        # Build the research prompt for validators
        research_prompt = f"""
        Market Question: {market["question"]}
        
        Resolution Criteria: {market["resolution_criteria"]}
        
        Resolution Source: {market["resolution_source"]}
        
        Market Close Time: {market["close_timestamp"]}
        Current Time: {gl.block.timestamp}
        
        Research this question thoroughly using the provided source and any 
        publicly available information. Determine the outcome as either 
        "YES" or "NO" based on the resolution criteria.
        
        Return ONLY a JSON object with:
        {{
            "outcome": "YES" or "NO",
            "confidence": 0-100,
            "reasoning": "Brief explanation of your decision",
            "sources": ["url1", "url2", ...]
        }}
        """
        
        # Each validator runs this independently via gl.nondet.exec_prompt
        # GenLayer consensus requires strict_eq on the outcome field
        def extract_outcome(result: Dict) -> str:
            return result.get("outcome", "").upper()
        
        # Execute non-deterministic AI research
        # Validators run this independently; consensus is enforced by eq_principle.strict_eq
        resolution_result = gl.nondet.exec_prompt(
            prompt=research_prompt,
            eq_principle=eq_principle.strict_eq(extract_outcome)
        )
        
        # Parse the consensus result
        outcome = resolution_result.get("outcome", "").upper()
        if outcome not in ["YES", "NO"]:
            raise ValueError(f"Invalid consensus outcome: {outcome}")
        
        # Update market with resolution
        market["status"] = "resolved"
        market["resolved_outcome"] = outcome
        market["resolved_at"] = gl.block.timestamp
        market["resolution_confidence"] = resolution_result.get("confidence", 0)
        market["resolution_reasoning"] = resolution_result.get("reasoning", "")
        market["resolution_sources"] = resolution_result.get("sources", [])
        
        # Calculate payouts
        total_pool = market["total_yes"] + market["total_no"]
        winning_pool = market["total_yes"] if outcome == "YES" else market["total_no"]
        losing_pool = market["total_no"] if outcome == "YES" else market["total_yes"]
        
        payouts = {}
        for bettor, bet_data in self.bets[market_id].items():
            if bet_data["side"] == outcome and bet_data["amount"] > 0:
                # Winner gets their stake back + proportional share of losing pool
                share = bet_data["amount"] / winning_pool if winning_pool > 0 else 0
                payout = bet_data["amount"] + int(losing_pool * share)
                payouts[bettor] = payout
            else:
                payouts[bettor] = 0
        
        market["payouts"] = payouts
        
        gl.emit_event("MarketResolved", {
            "market_id": market_id,
            "outcome": outcome,
            "resolver": resolver_address,
            "total_pool": total_pool,
            "winning_pool": winning_pool,
        })
        
        return {
            "success": True,
            "market_id": market_id,
            "outcome": outcome,
            "confidence": resolution_result.get("confidence", 0),
            "reasoning": resolution_result.get("reasoning", ""),
            "payouts": payouts,
            "market": market,
            "receipt": {
                "transaction_hash": gl.tx.hash,
                "block_number": gl.block.number,
                "gas_used": gl.tx.gas_used,
                "event": "MarketResolved",
                "consensus_achieved": True,
            }
        }

    def claim(self, market_id: str, claimant_address: str) -> Dict[str, Any]:
        """Claim winnings for a resolved market."""
        market = self.markets.get(market_id)
        if not market:
            raise ValueError("Market not found")
        
        if market["status"] != "resolved":
            raise ValueError("Market not yet resolved")
        
        bet = self.bets[market_id].get(claimant_address)
        if not bet:
            raise ValueError("No bet found for this address")
        
        if bet["claimed"]:
            raise ValueError("Already claimed")
        
        payout = market["payouts"].get(claimant_address, 0)
        if payout <= 0:
            raise ValueError("No winnings to claim")
        
        bet["claimed"] = True
        
        gl.emit_event("Claimed", {
            "market_id": market_id,
            "claimant": claimant_address,
            "amount": payout,
        })
        
        return {
            "success": True,
            "market_id": market_id,
            "amount": payout,
            "receipt": {
                "transaction_hash": gl.tx.hash,
                "block_number": gl.block.number,
                "gas_used": gl.tx.gas_used,
                "event": "Claimed",
            }
        }

    # Read-only methods
    def get_market(self, market_id: str) -> Optional[Dict]:
        """Get market data."""
        return self.markets.get(market_id)

    def get_market_bets(self, market_id: str) -> Dict:
        """Get all bets for a market."""
        return self.bets.get(market_id, {})

    def get_user_bets(self, address: str) -> List[Dict]:
        """Get all bets by a user across markets."""
        user_bets = []
        for market_id, bets in self.bets.items():
            if address in bets:
                bet = bets[address].copy()
                bet["market_id"] = market_id
                bet["market_question"] = self.markets[market_id]["question"]
                user_bets.append(bet)
        return user_bets

    def get_markets_by_status(self, status: str) -> List[Dict]:
        """Get markets filtered by status."""
        return [m for m in self.markets.values() if m["status"] == status]

    def get_markets_by_category(self, category: str) -> List[Dict]:
        """Get markets filtered by category."""
        return [m for m in self.markets.values() if m["category"] == category]


# Contract entry point for GenLayer
contract = PredictionMarket()