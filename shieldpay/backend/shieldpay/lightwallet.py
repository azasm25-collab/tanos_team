"""Public Testnet lightwalletd. Only signed transactions leave the browser."""
from contextlib import contextmanager

import grpc
import proto
from fastapi import HTTPException
from pydantic import BaseModel, Field

HOST = "testnet.zec.rocks:443"
SERVICE = "/cash.z.wallet.sdk.rpc.CompactTxStreamer/"


class Address(BaseModel):
    address: str = Field(pattern=r"^tm[1-9A-HJ-NP-Za-km-z]{33}$")


class Signed(BaseModel):
    raw: str = Field(pattern=r"^050000800a27a726[0-9a-f]+$", min_length=300, max_length=24000)


# Wire-compatible subset of zcash/lightwallet-protocol walletrpc/service.proto.
class Empty(proto.Message):
    pass


class Info(proto.Message):
    chain = proto.Field(proto.STRING, number=4)
    branch = proto.Field(proto.STRING, number=6)
    height = proto.Field(proto.UINT64, number=7)


class Query(proto.Message):
    addresses = proto.RepeatedField(proto.STRING, number=1)


class Output(proto.Message):
    txid = proto.Field(proto.BYTES, number=1)
    index = proto.Field(proto.INT32, number=2)
    script = proto.Field(proto.BYTES, number=3)
    value = proto.Field(proto.INT64, number=4)
    height = proto.Field(proto.UINT64, number=5)


class Outputs(proto.Message):
    items = proto.RepeatedField(proto.MESSAGE, number=1, message=Output)


class Raw(proto.Message):
    data = proto.Field(proto.BYTES, number=1)


class Result(proto.Message):
    code = proto.Field(proto.INT32, number=1)
    message = proto.Field(proto.STRING, number=2)


@contextmanager
def connect():
    try:
        with grpc.secure_channel(HOST, grpc.ssl_channel_credentials()) as channel:
            def call(name, request, response):
                rpc = channel.unary_unary(SERVICE + name, request_serializer=type(request).serialize,
                                         response_deserializer=response.deserialize)
                return rpc(request, timeout=12)

            info = call("GetLightdInfo", Empty(), Info)
            if info.chain != "test" or not info.height or len(info.branch) != 8:
                raise HTTPException(503, "Zcash Testnet network check failed.")
            yield call, info
    except grpc.RpcError as exc:
        raise HTTPException(503, "No response from Testnet. Check transaction status before retrying.") from exc


def coins(address):
    with connect() as (call, info):
        result = call("GetAddressUtxos", Query(addresses=[address]), Outputs)
        return {"height": info.height, "branch": info.branch, "coins": [
            {"hash": item.txid.hex(), "index": item.index, "script": item.script.hex(),
             "value": item.value, "height": item.height} for item in result.items
        ]}


def broadcast(raw):
    with connect() as (call, info):
        if len(raw) % 2 or raw[16:24] != bytes.fromhex(info.branch)[::-1].hex():
            raise HTTPException(422, "Invalid Testnet branch.")
        tx = bytes.fromhex(raw)
        expiry = int.from_bytes(tx[16:20], "little")
        if not info.height < expiry <= info.height + 50:
            raise HTTPException(409, "Refresh the Testnet transaction.")
        result = call("SendTransaction", Raw(data=tx), Result)
        if result.code:
            raise HTTPException(422, "Testnet rejected the transaction. Check fees and unspent outputs.")
        return {"submitted": True}
