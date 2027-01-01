# subnet-calculator

Calculates with IPv4 subnets. It opens no connections, runs no programs and reads no files.

| Tool              | What it does                                                    |
| ----------------- | --------------------------------------------------------------- |
| `subnet_info`     | Show the network, broadcast address, masks and hosts of a block |
| `subnet_contains` | Say whether an address is in a block                            |
| `subnet_split`    | Split a block into at most 256 smaller ones                     |

It also has the prompt `subnet_planning` and the resource `subnet-calculator://guides/cidr-cheatsheet`.

An octet with a leading zero, such as `010`, is refused. Some tools read it as octal, so the same text could
mean another network there.

The plugin runs inside the server's process.
