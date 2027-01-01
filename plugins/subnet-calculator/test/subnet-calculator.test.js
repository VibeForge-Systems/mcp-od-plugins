'use strict';

const assert = require('node:assert/strict');
const net = require('node:net');
const { before, test } = require('node:test');

const { z } = require('zod');

const { callTool, captureTypedPlugin } = require('../../../test/helpers/plugins.js');

let plugin;
before(async () => {
  plugin = await captureTypedPlugin('subnet-calculator');
});

async function call(name, input) {
  const { data, refused } = await callTool(plugin, name, input);
  assert.equal(refused, undefined, JSON.stringify(input));
  // The server checks the answer against this schema and refuses one that differs.
  return z.strictObject(plugin.findTool(name).outputSchema).parse(data);
}

async function refuses(name, input, pattern = /./) {
  const { refused } = await callTool(plugin, name, input);
  assert.match(refused ?? 'it answered', pattern, JSON.stringify(input));
}

// Expected values from Python's ipaddress module.
test('subnet_info', async () => {
  const expected = [
    ['192.0.2.37/24', '192.0.2.0', '192.0.2.255', '255.255.255.0', '0.0.0.255', '192.0.2.1', '192.0.2.254', 254],
    ['10.0.0.0/8', '10.0.0.0', '10.255.255.255', '255.0.0.0', '0.255.255.255', '10.0.0.1', '10.255.255.254', 16777214],
    ['172.16.5.4/30', '172.16.5.4', '172.16.5.7', '255.255.255.252', '0.0.0.3', '172.16.5.5', '172.16.5.6', 2],
    ['1.2.3.4/31', '1.2.3.4', '1.2.3.5', '255.255.255.254', '0.0.0.1', '1.2.3.4', '1.2.3.5', 2],
    ['1.2.3.4/32', '1.2.3.4', '1.2.3.4', '255.255.255.255', '0.0.0.0', '1.2.3.4', '1.2.3.4', 1],
    [
      '10.1.2.3/0',
      '0.0.0.0',
      '255.255.255.255',
      '0.0.0.0',
      '255.255.255.255',
      '0.0.0.1',
      '255.255.255.254',
      4294967294,
    ],
    [
      ' 255.255.255.255/1 ',
      '128.0.0.0',
      '255.255.255.255',
      '128.0.0.0',
      '127.255.255.255',
      '128.0.0.1',
      '255.255.255.254',
      2147483646,
    ],
  ];
  for (const [cidr, network, broadcast, netmask, wildcard, first_host, last_host, usable_hosts] of expected) {
    const [address, prefix] = cidr.trim().split('/');
    assert.deepEqual(await call('subnet_info', { cidr }), {
      network,
      broadcast,
      netmask,
      wildcard,
      prefix: Number(prefix),
      first_host,
      last_host,
      usable_hosts,
      is_network_address: address === network,
    });
  }
});

test('subnet_contains', async () => {
  for (const [cidr, ip, contains] of [
    ['10.0.0.0/8', '10.255.255.255', true],
    ['10.0.0.0/8', '11.0.0.0', false],
    ['10.0.0.0/8', '9.255.255.255', false],
    ['192.0.2.0/24', ' 192.0.2.37 ', true],
    ['192.0.2.99/24', '192.0.3.1', false],
    ['1.2.3.4/32', '1.2.3.4', true],
    ['1.2.3.4/32', '1.2.3.5', false],
    ['10.0.0.0/0', '203.0.113.9', true],
  ]) {
    assert.deepEqual(await call('subnet_contains', { cidr, ip }), { contains }, `${ip} in ${cidr}`);
  }
});

test('subnet_split', async () => {
  const split = async (cidr, new_prefix) => (await call('subnet_split', { cidr, new_prefix })).subnets;
  assert.deepEqual(await split('192.168.0.200/24', 26), [
    '192.168.0.0/26',
    '192.168.0.64/26',
    '192.168.0.128/26',
    '192.168.0.192/26',
  ]);
  assert.deepEqual(await split('192.168.0.0/24', 24), ['192.168.0.0/24']);
  // 1.0.0 gave 10.1.2.3/1 and 138.1.2.3/1 here.
  assert.deepEqual(await split('10.1.2.3/0', 1), ['0.0.0.0/1', '128.0.0.0/1']);
  const most = await split('10.0.0.0/8', 16);
  assert.deepEqual([most.length, most[0], most[255]], [256, '10.0.0.0/16', '10.255.0.0/16']);
  assert.deepEqual((await split('255.255.255.0/24', 32)).at(-1), '255.255.255.255/32');

  await refuses('subnet_split', { cidr: '10.0.0.0/8', new_prefix: 17 }, /makes 512 subnets\. The most is 256/);
  await refuses('subnet_split', { cidr: '10.0.0.0/24', new_prefix: 23 }, /at least 24/);
  for (const new_prefix of [33, -1, 26.5, '26', undefined])
    await refuses('subnet_split', { cidr: '10.0.0.0/24', new_prefix });
});

test('splitting agrees with the block list of Node.js for every prefix', async () => {
  let seed = 7;
  const random = (limit) => (seed = (seed * 48271) % 2147483647) % limit;
  for (let prefix = 0; prefix <= 32; prefix += 1) {
    const address = Array.from({ length: 4 }, () => random(256)).join('.');
    const new_prefix = Math.min(32, prefix + random(9));
    const whole = new net.BlockList();
    whole.addSubnet(address, prefix, 'ipv4');
    const { subnets } = await call('subnet_split', { cidr: `${address}/${prefix}`, new_prefix });
    assert.equal(subnets.length, 2 ** (new_prefix - prefix));
    assert.equal(new Set(subnets).size, subnets.length);
    for (const subnet of subnets) {
      assert.ok(whole.check(subnet.split('/')[0], 'ipv4'), `${subnet} in ${address}/${prefix}`);
      assert.equal((await call('subnet_info', { cidr: subnet })).is_network_address, true, subnet);
    }
  }
});

test('an address or a block in any other form is refused', async () => {
  const blocks = [
    '10.0.0.0/2x',
    '0x0A.0.0.0/8',
    '1e1.0.0.0/8',
    '256.0.0.0/8',
    '10.0.0/8',
    '10.0.0.0.0/8',
    '10.0.0.0/33',
  ];
  blocks.push('10.0.0.0/-1', '10.0.0.0', '10.0.0.0/', '/24', '', 'abc', '10.0.0.0/ 8', '10.0.0.0 /8', '-1.0.0.0/8');
  blocks.push('10.0.0.0/8/8', '10.0.0.0/08', '10..0.0/8', '١٠.0.0.0/8', `${'1'.repeat(65)}/8`);
  for (const cidr of blocks) await refuses('subnet_info', { cidr });
  for (const ip of ['10.0.0.256', '10.0.0', '0x0A.0.0.1', 'abc', '', '10.0.0.1/32']) {
    await refuses('subnet_contains', { cidr: '10.0.0.0/8', ip });
  }
});

test('a leading zero is refused, because other tools read it as octal', async () => {
  for (const cidr of ['010.0.0.0/8', '10.00.0.0/8', '10.0.0.08/24']) {
    await refuses('subnet_info', { cidr }, /a leading zero can be read as octal/);
  }
  await refuses('subnet_contains', { cidr: '10.0.0.0/8', ip: '10.0.0.010' }, /a leading zero can be read as octal/);
});

test('the prompt uses its arguments, and names tools that exist', async () => {
  const [{ handler, argsSchema }] = plugin.prompts;
  const given = { network: '10.20.0.0/16', requirement: '3 VLANs of 500 hosts' };
  const { messages } = await handler(z.object(argsSchema).parse(given));
  const { text } = messages[0].content;
  assert.ok(text.startsWith('Plan IPv4 subnets inside 10.20.0.0/16 for this requirement: 3 VLANs of 500 hosts.'));
  for (const name of new Set(text.match(/\bsubnet_\w+/g))) assert.ok(plugin.findTool(name), name);
  const limits = { network: 64, requirement: 4000 };
  for (const [name, most] of Object.entries(limits)) {
    assert.throws(() => z.object(argsSchema).parse({ ...given, [name]: 'x'.repeat(most + 1) }), /too_big/, name);
  }
});

test('the cheat sheet agrees with subnet_info', async () => {
  const { CIDR_CHEAT_SHEET } = require('../dist/guide.js');
  const rows = CIDR_CHEAT_SHEET.split('\n').filter((line) => line.startsWith('| /'));
  assert.equal(rows.length, 25);
  for (const row of rows) {
    const [prefix, netmask, addresses, usable] = row
      .split('|')
      .slice(1, 5)
      .map((cell) => cell.trim());
    const info = await call('subnet_info', { cidr: `10.0.0.0${prefix}` });
    assert.deepEqual([netmask, Number(usable)], [info.netmask, info.usable_hosts], row);
    assert.equal(Number(addresses), 2 ** (32 - info.prefix), row);
  }
});
