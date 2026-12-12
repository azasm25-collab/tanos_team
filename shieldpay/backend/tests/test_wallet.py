import asyncio
from uuid import UUID

from fastapi import HTTPException
import pytest

from shieldpay.config import Settings
from shieldpay.wallet import TESTNET_GENESIS, WalletAdapter, payment_uri


ACCOUNT = str(UUID(int=11))
SAPLING = "ztestsapling1" + "s" * 60
UNIFIED = "utest1" + "a" * 90
TXID = "b" * 64
TIP = {"height": 4_500_000, "blockhash": "0" * 64}


def test_zebra_zallet_adapter_matches_account_destination_and_confirmations():
    settings = Settings("", "fixture-secret-that-is-long-enough", "http://testserver",
                        wallet_account=ACCOUNT)
    output = {"pool": "ironwood", "output_index": 2, "to_account": ACCOUNT, "to_address": UNIFIED,
              "is_change": False, "value": 250_000_001, "memo": "never returned"}

    class ContractAdapter(WalletAdapter):
        async def _rpc(self, service, method, *params):
            if service == "node" and method == "getblockchaininfo":
                return {"chain": "test", "blocks": TIP["height"], "bestblockhash": TIP["blockhash"]}
            if service == "node" and method == "getblockhash":
                assert params == (0,)
                return TESTNET_GENESIS
            if service == "node" and method == "z_listunifiedreceivers":
                assert params == (UNIFIED,)
                return {"sapling": SAPLING, "orchard": UNIFIED}
            if service == "wallet" and method == "z_listaccounts":
                return [{"account_uuid": ACCOUNT, "addresses": [{"ua": UNIFIED}]}]
            if service == "wallet" and method == "getwalletstatus":
                return {"node_tip": TIP, "wallet_tip": TIP,
                        "fully_synced_height": TIP["height"], "locked": False}
            if service == "wallet" and method == "z_listtransactions":
                assert params[0] == ACCOUNT
                return [{"txid": TXID, "account_uuid": ACCOUNT, "mined_height": TIP["height"] - 2,
                         "expired_unmined": False, "outputs": [output, {**output, "is_change": True},
                                                              {**output, "to_address": "different"}]}]
            raise AssertionError(method)

    adapter = ContractAdapter(settings)

    async def scenario():
        addr, privacy, receivers = await adapter.resolve(UNIFIED, shielded_only=True)
        assert addr == UNIFIED and privacy == "shielded"
        result = await adapter.scan(receivers)
        assert len(result) == 1
        assert result[0].key == f"ironwood:{TXID}:2"
        assert result[0].confirmations == 3 and result[0].amount == 250_000_001
        assert payment_uri(addr, result[0].amount) == f"zcash:{UNIFIED}?amount=2.50000001"

    asyncio.run(scenario())


def test_mainnet_is_rejected_before_any_wallet_read():
    class WrongNetwork(WalletAdapter):
        async def _rpc(self, service, method, *params):
            assert service == "node" and method == "getblockchaininfo"
            return {"chain": "main"}
    with pytest.raises(HTTPException) as failure:
        asyncio.run(WrongNetwork(None).resolve(UNIFIED))
    assert failure.value.status_code == 503
