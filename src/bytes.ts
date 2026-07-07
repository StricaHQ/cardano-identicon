/** Accepted input types: a bech32 string ("addr...", "pool..."), a hex string, or any byte view (Buffer is a Uint8Array). */
export type IdenticonInput = string | Uint8Array;

/** Entity kind, rendered as the glyph at the identicon's core. */
export type IdenticonType = "address" | "stake" | "pool" | "drep";

const HEX_RE = /^(0x)?[0-9a-fA-F]+$/;
const BECH32_CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** CIP-5 / CIP-129 human-readable prefixes mapped to the entity kinds we render. */
const HRP_TYPES: Record<string, IdenticonType | undefined> = {
  addr: "address",
  addr_test: "address",
  stake: "stake",
  stake_test: "stake",
  pool: "pool",
  drep: "drep",
};

export interface NormalizedInput {
  bytes: Uint8Array;
  /** Entity kind derived from the bech32 prefix, when the input carried one. */
  type?: IdenticonType;
}

/**
 * Permissive bech32 decode: charset and case rules are enforced, but the
 * checksum is stripped without being verified — validation is not this
 * library's job, and the identicon should depend only on the payload bytes.
 */
function decodeBech32(
  value: string,
): { hrp: string; bytes: Uint8Array } | null {
  const lower = value.toLowerCase();
  if (value !== lower && value !== value.toUpperCase()) return null; // mixed case
  const sep = lower.lastIndexOf("1");
  if (sep < 1 || lower.length - sep - 1 < 6) return null;

  const groups: number[] = [];
  for (const ch of lower.slice(sep + 1)) {
    const v = BECH32_CHARSET.indexOf(ch);
    if (v === -1) return null;
    groups.push(v);
  }

  // Drop the 6-character checksum, then regroup the 5-bit values into bytes.
  const bytes: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const v of groups.slice(0, -6)) {
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acc >>> bits) & 0xff);
    }
  }
  return { hrp: lower.slice(0, sep), bytes: Uint8Array.from(bytes) };
}

/**
 * Normalize the input to the bytes that seed the identicon, detecting the
 * entity kind where possible.
 *
 * Hex strings (with or without `0x`) and bech32 strings are decoded, so the
 * bech32 and hex forms of the same entity produce the same identicon. Other
 * strings hash from their UTF-8 bytes.
 */
export function normalizeInput(input: IdenticonInput): NormalizedInput {
  if (input instanceof Uint8Array) {
    if (input.length === 0) {
      throw new TypeError("identicon input must not be empty");
    }
    return { bytes: input };
  }
  if (typeof input !== "string" || input.trim().length === 0) {
    throw new TypeError(
      "identicon input must be a non-empty string or Uint8Array",
    );
  }
  const value = input.trim();

  if (HEX_RE.test(value) && value.length % 2 === 0) {
    const hex = value.startsWith("0x") ? value.slice(2) : value;
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return { bytes };
  }

  const decoded = decodeBech32(value);
  if (decoded) {
    return { bytes: decoded.bytes, type: HRP_TYPES[decoded.hrp] };
  }

  return { bytes: new TextEncoder().encode(value) };
}
