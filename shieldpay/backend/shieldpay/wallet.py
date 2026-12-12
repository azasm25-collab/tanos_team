from dataclasses import dataclass
from urllib.parse import urlencode
import re

from fastapi import HTTPException
import httpx

from .domain import MAX_ZAT, zec

TESTNET_GENESIS = "05a60a92d99d85997cce3b87616c089f6124d7342af37106edc76126334a2c38"

@dataclass(frozen=True)
class Note:
    key: str
    txid: str
    amount: int
    confirmations: int


def payment_uri(address, amount):
    return f"zcash:{address}?{urlencode({'amount': zec(amount)})}"


class WalletAdapter:
    """Read-only Zebra and Zallet JSON-RPC integration for public Testnet."""

    def __init__(self, settings):
        self.settings = settings

    @property
    def configured(self):
        return all((self.settings.zebra_url, self.settings.rpc_url, self.settings.rpc_user,
                    self.settings.rpc_password, self.settings.wallet_account, self.settings.testnet_email))

    async def _rpc(self, service, method, *params):
        if not self.configured:
            raise HTTPException(503, "Testnet wallet RPC is not configured.")
        url = self.settings.zebra_url
        auth = None
        if service == "wallet":
            url = self.settings.rpc_url
            auth = (self.settings.rpc_user, self.settings.rpc_password)
        try:
            async with httpx.AsyncClient(timeout=8, trust_env=False) as client:
                response = await client.post(url, auth=auth, json={
                    "jsonrpc": "2.0", "id": "shieldpay", "method": method, "params": params,
                })
                if response.is_success:
                    payload = response.json()
                    if not payload.get("error") and "result" in payload:
                        return payload["result"]
                    if (payload.get("error") or {}).get("code") in {-5, -8, -32602}:
                        raise HTTPException(422, "The wallet rejected the supplied address or parameters.")
        except (httpx.HTTPError, ValueError, AttributeError, TypeError):
            pass
        raise HTTPException(503, "Testnet wallet could not verify this request.")

    async def check_network(self):
        chain = await self._rpc("node", "getblockchaininfo")
        if (not isinstance(chain, dict) or chain.get("chain") != "test"
                or await self._rpc("node", "getblockhash", 0) != TESTNET_GENESIS):
            raise HTTPException(503, "A Zcash Testnet Zebra node is required.")
        return chain

    async def _synced_tip(self):
        chain = await self.check_network()
        wallet = await self._rpc("wallet", "getwalletstatus")
        try:
            height, block_hash = chain["blocks"], chain["bestblockhash"]
            if (type(height) is int and height > 0 and isinstance(block_hash, str)
                    and wallet["wallet_tip"] == wallet["node_tip"]
                    and wallet["wallet_tip"]["blockhash"] == block_hash
                    and wallet["fully_synced_height"] == height and wallet.get("locked") is not True):
                return height, block_hash
        except (KeyError, TypeError, AttributeError):
            pass
        raise HTTPException(503, "The Zallet watch-only wallet must be synced to the Testnet node.")

    async def resolve(self, address, *, shielded_only=False):
        if not re.fullmatch(r"[a-zA-Z0-9]{20,512}", address):
            raise HTTPException(422, "Enter a valid Zcash Testnet address.")
        await self.check_network()
        if address.lower().startswith(("utest1", "ztestsapling1")):
            if not (address.islower() or address.isupper()):
                raise HTTPException(422, "A Zcash shielded address cannot mix letter case.")
            address = address.lower()
        if address.startswith("utest1"):
            receivers = await self._rpc("node", "z_listunifiedreceivers", address)
            if not isinstance(receivers, dict):
                raise HTTPException(503, "Unexpected unified receiver response from Zebra.")
            shielded = [receivers[name] for name in ("orchard", "sapling") if isinstance(receivers.get(name), str)]
            transparent = "p2pkh" in receivers or "p2sh" in receivers
            if shielded_only and (not shielded or transparent):
                raise HTTPException(422, "Invoices require shielded receivers only.")
            if not shielded and not transparent:
                raise HTTPException(422, "No supported receivers were found in this Unified Address.")
            if shielded_only:
                await self._assert_tracked(address, shielded)
            privacy = "unified_mixed" if transparent and shielded else "transparent" if transparent else "shielded"
            return address, privacy, list(dict.fromkeys([address, *shielded]))

        if not address.startswith(("tm", "t2", "ztestsapling1")):
            raise HTTPException(422, "Use a supported Testnet Unified, Sapling or transparent address.")
        result = await self._rpc("node", "z_validateaddress", address)
        kind = result.get("address_type")
        if not result.get("isvalid") or kind not in {"sapling", "p2pkh", "p2sh"}:
            raise HTTPException(422, "The wallet rejected this Zcash Testnet address.")
        if shielded_only:
            if kind != "sapling":
                raise HTTPException(422, "Invoices require a shielded destination.")
            await self._assert_tracked(address, [address])
        return address, "shielded" if kind == "sapling" else "transparent", [address]

    async def _assert_tracked(self, address, receivers):
        accounts = await self._rpc("wallet", "z_listaccounts", True)
        for account in accounts:
            if account["account_uuid"] != self.settings.wallet_account:
                continue
            if account.get("seedfp"):
                raise HTTPException(503, "Configure a dedicated watch-only Zallet account.")
            known = {value for entry in account.get("addresses", []) for value in (entry.get("ua"), entry.get("sapling")) if value}
            if address in known or set(receivers).issubset(known):
                return
        raise HTTPException(422, "The address is not tracked by the dedicated Zallet watch-only account.")

    async def scan(self, receivers):
        tip = await self._synced_tip()
        height = tip[0]
        notes = {}
        # This scoped RPC returns spent and unspent incoming outputs. Read all
        # pages before applying any changes so partial histories cannot undo payments.
        page_size = 100
        for offset in range(0, 10_000, page_size):
            transactions = await self._rpc("wallet", "z_listtransactions", self.settings.wallet_account,
                                           None, None, offset, page_size)
            if not isinstance(transactions, list):
                raise HTTPException(503, "Unexpected Zallet transaction response.")
            for transaction in transactions:
                try:
                    txid = transaction["txid"]
                    if not isinstance(txid, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", txid):
                        raise ValueError
                    if transaction["expired_unmined"] or transaction["account_uuid"] != self.settings.wallet_account:
                        continue
                    mined_at = transaction["mined_height"]
                    if mined_at is not None and (type(mined_at) is not int or not 0 < mined_at <= height):
                        raise ValueError
                    confirmations = height - mined_at + 1 if mined_at is not None else 0
                    for output in transaction["outputs"]:
                        if (output.get("to_address") not in receivers or output.get("is_change") is not False
                                or output.get("to_account") != self.settings.wallet_account):
                            continue
                        pool, index, amount = output["pool"], output["output_index"], output["value"]
                        if pool not in {"sapling", "orchard", "ironwood"}:
                            continue
                        if type(index) is not int or index < 0 or type(amount) is not int or not 0 <= amount <= MAX_ZAT:
                            raise ValueError
                        if amount:
                            key = f"{pool}:{txid.lower()}:{index}"
                            notes[key] = Note(key, txid.lower(), amount, confirmations)
                except (KeyError, TypeError, ValueError, AttributeError):
                    raise HTTPException(503, "Unexpected Zallet payment data.") from None
            if len(transactions) < page_size:
                if await self._synced_tip() != tip:
                    raise HTTPException(503, "Testnet advanced during the scan. Try again.")
                return list(notes.values())
        raise HTTPException(503, "The dedicated Zallet account exceeds the supported scan window.")
