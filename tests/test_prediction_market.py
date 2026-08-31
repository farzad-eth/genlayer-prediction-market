# GenLayer Direct Mode Test for Prediction Market Contract
# Tests create_market and resolve_market lifecycle

import pytest
from genlayer import gltest
from contracts.prediction_market import PredictionMarket


class TestPredictionMarket:
    """Test the complete market lifecycle: create -> bet -> resolve -> claim"""

    @pytest.fixture
    def contract(self):
        """Deploy a fresh contract for each test"""
        return gltest.deploy(PredictionMarket)

    @pytest.fixture
    def accounts(self):
        """Test accounts"""
        return {
            "creator": "0x1111111111111111111111111111111111111111",
            "bettor_yes": "0x2222222222222222222222222222222222222222",
            "bettor_no": "0x3333333333333333333333333333333333333333",
            "resolver": "0x4444444444444444444444444444444444444444",
        }

    def test_create_market_returns_receipt(self, contract, accounts):
        """create_market should return market_id and transaction receipt"""
        result = contract.create_market(
            question="Will ETH > $5000 by Dec 31 2025?",
            resolution_criteria="ETH price on CoinGecko at market close",
            resolution_source="https://www.coingecko.com/en/coins/ethereum",
            close_timestamp=9999999999,  # Far future
            creator_address=accounts["creator"],
            category="crypto",
        )

        assert result["success"] is True
        assert "market_id" in result
        assert result["market_id"].startswith("market_")
        assert "receipt" in result
        assert result["receipt"]["event"] == "MarketCreated"
        assert result["receipt"]["transaction_hash"] is not None

    def test_create_market_validates_future_timestamp(self, contract, accounts):
        """create_market should reject past timestamps"""
        with pytest.raises(ValueError, match="future"):
            contract.create_market(
                question="Test?",
                resolution_criteria="Test",
                resolution_source="https://test.com",
                close_timestamp=1,  # Past
                creator_address=accounts["creator"],
            )

    def test_create_market_validates_required_fields(self, contract, accounts):
        """create_market should reject empty question/criteria"""
        with pytest.raises(ValueError, match="required"):
            contract.create_market(
                question="",
                resolution_criteria="Test",
                resolution_source="https://test.com",
                close_timestamp=9999999999,
                creator_address=accounts["creator"],
            )

    def test_place_bet_updates_totals(self, contract, accounts):
        """place_bet should update market totals and emit event"""
        # Create market first
        create_result = contract.create_market(
            question="Test market?",
            resolution_criteria="Test criteria",
            resolution_source="https://test.com",
            close_timestamp=9999999999,
            creator_address=accounts["creator"],
        )
        market_id = create_result["market_id"]

        # Place YES bet
        bet_result = contract.place_bet(
            market_id=market_id,
            side="YES",
            amount=1000000000000000000,  # 1 ETH in wei
            bettor_address=accounts["bettor_yes"],
        )

        assert bet_result["success"] is True
        assert bet_result["bet"]["side"] == "YES"
        assert bet_result["bet"]["amount"] == 1000000000000000000
        assert bet_result["receipt"]["event"] == "BetPlaced"

        # Verify market totals updated
        market = contract.get_market(market_id)
        assert market["total_yes"] == 1000000000000000000
        assert market["total_no"] == 0

    def test_place_bet_rejects_after_close(self, contract, accounts):
        """place_bet should reject bets after market close"""
        create_result = contract.create_market(
            question="Test market?",
            resolution_criteria="Test criteria",
            resolution_source="https://test.com",
            close_timestamp=1,  # Already closed
            creator_address=accounts["creator"],
        )
        market_id = create_result["market_id"]

        with pytest.raises(ValueError, match="closed"):
            contract.place_bet(
                market_id=market_id,
                side="YES",
                amount=1000000000000000000,
                bettor_address=accounts["bettor_yes"],
            )

    def test_resolve_market_triggers_ai_consensus(self, contract, accounts):
        """resolve_market should trigger AI validator consensus"""
        # Create market
        create_result = contract.create_market(
            question="Will the sun rise tomorrow?",
            resolution_criteria="Sun rises in the east",
            resolution_source="https://en.wikipedia.org/wiki/Sunrise",
            close_timestamp=1,  # Already closed
            creator_address=accounts["creator"],
        )
        market_id = create_result["market_id"]

        # Place bets on both sides
        contract.place_bet(market_id, "YES", 1000000000000000000, accounts["bettor_yes"])
        contract.place_bet(market_id, "NO", 500000000000000000, accounts["bettor_no"])

        # Resolve market - this triggers GenLayer AI consensus
        result = contract.resolve_market(
            market_id=market_id,
            resolver_address=accounts["resolver"],
        )

        assert result["success"] is True
        assert result["outcome"] in ["YES", "NO"]
        assert "confidence" in result
        assert "reasoning" in result
        assert "payouts" in result
        assert result["receipt"]["event"] == "MarketResolved"
        assert result["receipt"]["consensus_achieved"] is True

        # Verify market state updated
        market = contract.get_market(market_id)
        assert market["status"] == "resolved"
        assert market["resolved_outcome"] == result["outcome"]

    def test_claim_pays_winners(self, contract, accounts):
        """claim should pay winners their proportional share"""
        # Create and resolve market
        create_result = contract.create_market(
            question="Test?",
            resolution_criteria="Test",
            resolution_source="https://test.com",
            close_timestamp=1,
            creator_address=accounts["creator"],
        )
        market_id = create_result["market_id"]

        contract.place_bet(market_id, "YES", 1000000000000000000, accounts["bettor_yes"])
        contract.place_bet(market_id, "NO", 500000000000000000, accounts["bettor_no"])

        resolve_result = contract.resolve_market(
            market_id=market_id,
            resolver_address=accounts["resolver"],
        )

        # Winner claims
        winner = accounts["bettor_yes"] if resolve_result["outcome"] == "YES" else accounts["bettor_no"]
        claim_result = contract.claim(market_id, winner)

        assert claim_result["success"] is True
        assert claim_result["amount"] > 0
        assert claim_result["receipt"]["event"] == "Claimed"

        # Verify bet marked as claimed
        bet = contract.get_market_bets(market_id)[winner]
        assert bet["claimed"] is True

    def test_claim_rejects_losers(self, contract, accounts):
        """claim should reject losers (no payout)"""
        create_result = contract.create_market(
            question="Test?",
            resolution_criteria="Test",
            resolution_source="https://test.com",
            close_timestamp=1,
            creator_address=accounts["creator"],
        )
        market_id = create_result["market_id"]

        contract.place_bet(market_id, "YES", 1000000000000000000, accounts["bettor_yes"])
        contract.place_bet(market_id, "NO", 500000000000000000, accounts["bettor_no"])

        resolve_result = contract.resolve_market(
            market_id=market_id,
            resolver_address=accounts["resolver"],
        )

        # Loser tries to claim
        loser = accounts["bettor_no"] if resolve_result["outcome"] == "YES" else accounts["bettor_yes"]
        
        with pytest.raises(ValueError, match="No winnings"):
            contract.claim(market_id, loser)

    def test_full_lifecycle(self, contract, accounts):
        """Test complete lifecycle: create -> bet -> resolve -> claim"""
        # 1. Create market
        create_result = contract.create_market(
            question="Will Bitcoin reach $100k in 2025?",
            resolution_criteria="BTC price on CoinMarketCap at year end",
            resolution_source="https://coinmarketcap.com/currencies/bitcoin/",
            close_timestamp=9999999999,
            creator_address=accounts["creator"],
            category="crypto",
        )
        market_id = create_result["market_id"]

        # 2. Place bets
        contract.place_bet(market_id, "YES", 2000000000000000000, accounts["bettor_yes"])
        contract.place_bet(market_id, "NO", 1000000000000000000, accounts["bettor_no"])

        # 3. Fast-forward time past close (mock timestamp)
        gl.block.timestamp = 10000000000

        # 4. Resolve
        resolve_result = contract.resolve_market(
            market_id=market_id,
            resolver_address=accounts["resolver"],
        )

        # 5. Claim
        winner = accounts["bettor_yes"] if resolve_result["outcome"] == "YES" else accounts["bettor_no"]
        claim_result = contract.claim(market_id, winner)

        # Verify complete lifecycle
        assert create_result["success"] is True
        assert resolve_result["success"] is True
        assert claim_result["success"] is True
        assert claim_result["amount"] > 0

        # Verify final market state
        final_market = contract.get_market(market_id)
        assert final_market["status"] == "resolved"
        assert final_market["resolved_outcome"] == resolve_result["outcome"]


class TestMarketQueries:
    """Test read-only query methods"""

    @pytest.fixture
    def contract_with_markets(self):
        contract = gltest.deploy(PredictionMarket)
        
        # Create multiple markets
        contract.create_market(
            question="Market 1?", resolution_criteria="Test", resolution_source="https://test.com",
            close_timestamp=9999999999, creator_address="0x111", category="crypto"
        )
        contract.create_market(
            question="Market 2?", resolution_criteria="Test", resolution_source="https://test.com",
            close_timestamp=1, creator_address="0x111", category="sports"
        )
        
        return contract

    def test_get_markets_by_status(self, contract_with_markets):
        """get_markets_by_status should filter correctly"""
        open_markets = contract_with_markets.get_markets_by_status("open")
        closed_markets = contract_with_markets.get_markets_by_status("closed")
        
        assert len(open_markets) == 1
        assert len(closed_markets) == 1
        assert open_markets[0]["category"] == "crypto"
        assert closed_markets[0]["category"] == "sports"

    def test_get_markets_by_category(self, contract_with_markets):
        """get_markets_by_category should filter correctly"""
        crypto_markets = contract_with_markets.get_markets_by_category("crypto")
        sports_markets = contract_with_markets.get_markets_by_category("sports")
        
        assert len(crypto_markets) == 1
        assert len(sports_markets) == 1

    def test_get_user_bets(self, contract_with_markets, accounts):
        """get_user_bets should return all bets for a user"""
        contract = contract_with_markets
        create_result = contract.create_market(
            question="Test?", resolution_criteria="Test", resolution_source="https://test.com",
            close_timestamp=9999999999, creator_address="0x111"
        )
        market_id = create_result["market_id"]
        
        contract.place_bet(market_id, "YES", 1000000000000000000, accounts["bettor_yes"])
        
        user_bets = contract.get_user_bets(accounts["bettor_yes"])
        assert len(user_bets) == 1
        assert user_bets[0]["market_id"] == market_id
        assert user_bets[0]["side"] == "YES"