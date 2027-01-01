// IPv4 addresses and blocks, as unsigned 32-bit numbers.

export interface Block {
  /** The address as it was given, which need not be the first of the block. */
  address: number;
  prefix: number;
  network: number;
  mask: number;
}

export function parseAddress(text: string): number {
  const octets = text.trim().split('.');
  if (octets.length !== 4) throw new Error(`Invalid IPv4 address ${JSON.stringify(text)}: it needs four octets`);
  let address = 0;
  for (const octet of octets) {
    // Some tools read 010 as octal, so the same text could mean another network there.
    if (/^0\d+$/.test(octet)) {
      throw new Error(`Invalid IPv4 octet ${JSON.stringify(octet)}: a leading zero can be read as octal`);
    }
    if (!/^\d{1,3}$/.test(octet) || Number(octet) > 255) {
      throw new Error(`Invalid IPv4 octet ${JSON.stringify(octet)}: it must be a number from 0 to 255`);
    }
    address = address * 256 + Number(octet);
  }
  return address;
}

export function formatAddress(address: number): string {
  return [24, 16, 8, 0].map((shift) => (address >>> shift) & 255).join('.');
}

export function netmask(prefix: number): number {
  // JavaScript shifts by 32 as by 0, so /0 has to be told apart.
  return prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
}

export function parseBlock(text: string): Block {
  const [address = '', prefixText = '', ...rest] = text.trim().split('/');
  if (rest.length > 0 || !/^(?:\d|[12]\d|3[0-2])$/.test(prefixText) || /^\s|\s$/.test(address)) {
    throw new Error(
      `Invalid CIDR block ${JSON.stringify(text)}: write an address, a slash and a prefix from 0 to 32, e.g. 192.168.1.0/24`,
    );
  }
  const prefix = Number(prefixText);
  const mask = netmask(prefix);
  const parsed = parseAddress(address);
  return { address: parsed, prefix, mask, network: (parsed & mask) >>> 0 };
}

export function addressCount(prefix: number): number {
  return 2 ** (32 - prefix);
}

/** Every address but the first and the last. A /31 is a link of two hosts (RFC 3021), and a /32 is one host. */
export function usableHosts(prefix: number): number {
  return prefix >= 31 ? addressCount(prefix) : addressCount(prefix) - 2;
}
