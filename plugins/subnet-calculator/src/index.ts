import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { CIDR_CHEAT_SHEET, planningPrompt } from './guide';
import { addressCount, formatAddress, parseAddress, parseBlock, usableHosts } from './ipv4';
import { buildJsonResponse } from './shared';

const MAX_SUBNETS = 256;

/** The result in the form that registerTool takes: an interface has no index signature, and a copy has one. */
const answer = (data: Record<string, unknown>) => ({ ...buildJsonResponse(data) });

const annotations = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const cidr = z.string().max(64).describe('IPv4 CIDR notation (e.g., 192.168.1.0/24)');

export async function createPlugin(server: McpServer): Promise<void> {
  server.registerTool(
    'subnet_info',
    {
      title: 'Subnet Info',
      description:
        'Calculates subnet details for a given CIDR block including network, broadcast, netmask, wildcard, prefix, first/last host, usable hosts, and network address flag.',
      inputSchema: { cidr },
      outputSchema: {
        network: z.string(),
        broadcast: z.string(),
        netmask: z.string(),
        wildcard: z.string(),
        prefix: z.number(),
        first_host: z.string(),
        last_host: z.string(),
        usable_hosts: z.number(),
        is_network_address: z.boolean(),
      },
      annotations,
    },
    async (args) => {
      const { address, prefix, mask, network } = parseBlock(args.cidr);
      const wildcard = ~mask >>> 0;
      const broadcast = network + wildcard;
      // A /31 and a /32 have no network or broadcast address to leave out.
      const edge = prefix >= 31 ? 0 : 1;
      return answer({
        network: formatAddress(network),
        broadcast: formatAddress(broadcast),
        netmask: formatAddress(mask),
        wildcard: formatAddress(wildcard),
        prefix,
        first_host: formatAddress(network + edge),
        last_host: formatAddress(broadcast - edge),
        usable_hosts: usableHosts(prefix),
        is_network_address: address === network,
      });
    },
  );

  server.registerTool(
    'subnet_contains',
    {
      title: 'Subnet Contains',
      description: 'Checks if a given IP address is within the specified CIDR subnet.',
      inputSchema: { cidr, ip: z.string().max(64).describe('IPv4 address to check (e.g., 192.168.1.5)') },
      outputSchema: { contains: z.boolean() },
      annotations,
    },
    async (args) => {
      const { mask, network } = parseBlock(args.cidr);
      return answer({ contains: (parseAddress(args.ip) & mask) >>> 0 === network });
    },
  );

  server.registerTool(
    'subnet_split',
    {
      title: 'Subnet Split',
      description: `Splits a CIDR block into smaller subnets based on a new prefix length. Refuses a split into more than ${MAX_SUBNETS} subnets.`,
      inputSchema: { cidr, new_prefix: z.number().int().min(0).max(32).describe('New prefix length (e.g., 26)') },
      outputSchema: { subnets: z.array(z.string()) },
      annotations,
    },
    async (args) => {
      const { prefix, network } = parseBlock(args.cidr);
      if (args.new_prefix < prefix) {
        throw new Error(`new_prefix must be at least ${prefix}, the prefix of the block being split`);
      }
      const count = 2 ** (args.new_prefix - prefix);
      if (count > MAX_SUBNETS) {
        throw new Error(`That split makes ${count} subnets. The most is ${MAX_SUBNETS}: split in two steps`);
      }
      const size = addressCount(args.new_prefix);
      return answer({
        subnets: Array.from({ length: count }, (_, i) => `${formatAddress(network + i * size)}/${args.new_prefix}`),
      });
    },
  );

  const planning =
    'Assists in planning IPv4 subnets by calculating info, checking containment, and splitting networks.';
  server.registerPrompt(
    'subnet_planning',
    {
      title: 'Subnet Planning',
      description: planning,
      argsSchema: {
        network: z.string().max(64).describe('The address block to plan in CIDR form (e.g. 10.20.0.0/16)'),
        requirement: z
          .string()
          .max(4000)
          .describe('What must fit in it (e.g. four VLANs of at least 50 hosts each plus a /30 router link)'),
      },
    },
    ({ network, requirement }) => ({
      description: planning,
      messages: [{ role: 'user', content: { type: 'text', text: planningPrompt(network, requirement) } }],
    }),
  );

  server.registerResource(
    'cidr-cheatsheet',
    'subnet-calculator://guides/cidr-cheatsheet',
    {
      title: 'CIDR Cheat Sheet',
      description:
        'IPv4 prefix lengths /8 to /32 with netmask, total addresses and usable hosts, for planning with the subnet tools.',
      mimeType: 'text/markdown',
    },
    (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: CIDR_CHEAT_SHEET }] }),
  );
}
