import { addressCount, formatAddress, netmask, usableHosts } from './ipv4';

/** The subnet_planning prompt. */
export function planningPrompt(network: string, requirement: string): string {
  return `Plan IPv4 subnets inside ${network} for this requirement: ${requirement}.
1) Call subnet_info on ${network} to confirm its network address and size.
2) Work out the prefix length each part of the requirement needs, where usable hosts are 2^(32-prefix)-2, except /31 has 2 and /32 has 1.
3) Call subnet_split on ${network} to carve the subnets, largest first, so every block stays aligned.
4) Call subnet_contains to confirm any address the requirement names falls in the subnet assigned to it.
5) Answer with a table of name, CIDR, netmask, usable hosts and gateway (the first host), then the address space left over, and say plainly if ${network} is too small.`;
}

const rows = Array.from({ length: 25 }, (_, i) => i + 8).map(
  (prefix) => `| /${prefix} | ${formatAddress(netmask(prefix))} | ${addressCount(prefix)} | ${usableHosts(prefix)} |`,
);

/** The subnet-calculator://guides/cidr-cheatsheet resource. */
export const CIDR_CHEAT_SHEET = `# CIDR cheat sheet

| Prefix | Netmask | Addresses | Usable hosts |
|---|---|---|---|
${rows.join('\n')}

Private ranges (RFC 1918): 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16`;
