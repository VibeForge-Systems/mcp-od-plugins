# subnet-calculator changelog

## 1.1.1

- The package now includes its license text and names its copyright holder and maintainers. No change to the tools.

## 1.1.0

The first release from this repository. The marketplace also has 1.0.0, from October 2026.

- `subnet_split` gave wrong subnets for a `/0` block whose address is not `0.0.0.0`: `10.1.2.3/0` split to `/1` gave `10.1.2.3/1` and `138.1.2.3/1`. It now gives `0.0.0.0/1` and `128.0.0.0/1`.
- An octet or a prefix with a leading zero, such as `010` or `/08`, is refused. Some tools read such an octet as octal.
- The description of `subnet_split` says that it refuses more than 256 subnets. It said that it returns at most 256.
