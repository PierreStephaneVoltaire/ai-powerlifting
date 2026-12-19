#!/usr/bin/env python3
import base64
import hashlib
import json
import sys


def read_length(data, idx):
    first = data[idx]
    idx += 1
    if first < 0x80:
        return first, idx
    size = first & 0x7F
    return int.from_bytes(data[idx : idx + size], "big"), idx + size


def read_tlv(data, idx):
    tag = data[idx]
    idx += 1
    length, idx = read_length(data, idx)
    return tag, data[idx : idx + length], idx + length


def read_int(data, idx):
    tag, value, idx = read_tlv(data, idx)
    if tag != 0x02:
        raise ValueError("expected ASN.1 INTEGER")
    return int.from_bytes(value, "big"), idx


def read_sequence(data, idx):
    tag, value, idx = read_tlv(data, idx)
    if tag != 0x30:
        raise ValueError("expected ASN.1 SEQUENCE")
    return value, idx


def parse_pkcs1(seq):
    idx = 0
    _, idx = read_int(seq, idx)
    values = []
    for _ in range(8):
        value, idx = read_int(seq, idx)
        values.append(value)
    n, e, d, p, q, dp, dq, qi = values
    return {"n": n, "e": e, "d": d, "p": p, "q": q, "dp": dp, "dq": dq, "qi": qi}


def parse_der(der):
    seq, _ = read_sequence(der, 0)
    first_tag, first_value, next_idx = read_tlv(seq, 0)
    if first_tag == 0x02 and int.from_bytes(first_value, "big") == 0:
        second_tag, _, second_idx = read_tlv(seq, next_idx)
        if second_tag == 0x30:
            third_tag, third_value, _ = read_tlv(seq, second_idx)
            if third_tag != 0x04:
                raise ValueError("expected PKCS#8 privateKey OCTET STRING")
            inner, _ = read_sequence(third_value, 0)
            return parse_pkcs1(inner)
    return parse_pkcs1(seq)


def b64u_uint(value):
    raw = b"\x00" if value == 0 else value.to_bytes((value.bit_length() + 7) // 8, "big")
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def main():
    query = json.load(sys.stdin)
    pem = query["private_key_pem"]
    lines = [line.strip() for line in pem.splitlines() if line.strip() and not line.startswith("-----")]
    params = parse_der(base64.b64decode("".join(lines)))
    if params["n"] == 0 or params["e"] == 0:
        raise ValueError("expected an RSA private key")

    n = b64u_uint(params["n"])
    e = b64u_uint(params["e"])
    core = json.dumps({"e": e, "kty": "RSA", "n": n}, separators=(",", ":"))
    kid = base64.urlsafe_b64encode(hashlib.sha256(core.encode()).digest()).rstrip(b"=").decode()
    public_jwk = {"e": e, "kty": "RSA", "n": n, "alg": "RS256", "kid": kid, "use": "sig"}
    private_jwk = {
        **public_jwk,
        "d": b64u_uint(params["d"]),
        "p": b64u_uint(params["p"]),
        "q": b64u_uint(params["q"]),
        "dp": b64u_uint(params["dp"]),
        "dq": b64u_uint(params["dq"]),
        "qi": b64u_uint(params["qi"]),
    }
    print(
        json.dumps(
            {
                "jwks_key": json.dumps({"keys": [private_jwk]}, separators=(",", ":")),
                "jwks_public_key": json.dumps({"keys": [public_jwk]}, separators=(",", ":")),
            }
        )
    )


if __name__ == "__main__":
    main()
