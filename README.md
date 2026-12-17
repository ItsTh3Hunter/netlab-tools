# NetLab Tools

![HTML5](https://img.shields.io/badge/HTML5-E34F26?logo=html5&logoColor=white)
![CSS](https://img.shields.io/badge/CSS-1572B6?logo=css&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?logo=javascript&logoColor=black)
![Version 1.0.0](https://img.shields.io/badge/version-1.0.0-315cde)
![License AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-315cde)

## Live demo

[Open NetLab Tools](https://netlab-tools.netlify.app/)

## Project overview

NetLab Tools is an educational web application for calculating IPv4 and IPv6 networks, planning subnets and learning how IPv6 compression works. It reduces manual CIDR arithmetic and makes it easier to verify the result against a worked example.

## Screenshots

![Calculator showing the IPv4 block 192.168.1.64/26 and its usable range](assets/images/calculator.png)

![Subnet planning showing a block split into four subnets in graph view](assets/images/planning.png)

## Features

- **Calculator** — Find the canonical network, address range, mask, wildcard, broadcast and usable counts. Compare blocks for overlap, inspect the binary representation and move between adjacent blocks.
- **Subnet planning** — Split or merge blocks in graph, tree or table view. Plan equal subnets by quantity or use IPv4 VLSM for conventional networks, `/31` point-to-point links and `/32` individual addresses. Export final blocks to CSV or Markdown.
- **IPv6 compression** — View the expanded and compressed address and follow the changes in each group. For example, `2001:0db8:0000:0000:0000:ff00:0042:8329` becomes `2001:db8::ff00:42:8329`. An input prefix appears in both results.
- **Learning** — Follow the worked IPv4, IPv6 and AWS VPC examples and load them directly into the calculator.

The planner supports up to 4,096 final blocks. The table displays up to 50 rows per page, and exports include every final block. Graph and tree views are available for plans with up to 384 blocks, including parent blocks.

The browser saves the last configuration, notes and subdivisions by network and mode. Use **Undo** after changing the network or modifying a subdivision. Shared links carry the calculated configuration and subdivisions, with notes available as an opt-in.

Use the Brazil and US flags beside **Share** to switch between Brazilian Portuguese and US English. The browser remembers the language for the next visit.

## Technologies

The application uses HTML, CSS and vanilla JavaScript. IP arithmetic uses `BigInt` to preserve all 128 bits of IPv6 addresses. Node.js runs the test suite without third-party packages.

## Architecture

| Files | Purpose |
| --- | --- |
| `index.html`, `css/style.css` | Interface and responsive layout |
| `js/ip.js`, `js/subnet-plan.js` | Address parsing, CIDR arithmetic and subdivision planning |
| `js/calculator.js`, `js/main.js` | Network state, form actions and navigation |
| `js/english.js`, `js/i18n.js` | English translations, locale preferences and number formatting |
| `js/storage.js`, `js/share.js` | Local workspace storage and link encoding |
| `js/network-comparison.js` | Overlap calculation and comparison form |
| `js/network-summary.js`, `js/network-visualization.js` | Summary, exports, diagrams and paginated table |
| `js/compression.js`, `js/ui.js` | Compression walkthrough and reusable UI utilities |
| `test/network.test.js` | Automated tests |

## Getting started

1. Open `index.html` in a current browser.
2. Choose **IPv4** or **IPv6**, enter an address and select a prefix. You can paste CIDR notation such as `192.168.1.23/24`.
3. Choose **Standard** or **AWS VPC**. Version, prefix and mode changes recalculate automatically. Click **Calculate network** after editing the address.
4. Open **Planning** to divide or merge blocks, add notes and export the results. In graph view, hold **Ctrl** while scrolling to zoom around the pointer.

For shareable links, open the hosted demo or serve the project with any static web host.

## Testing

Run the suite from the project root with Node.js 20 or newer.

```sh
node --test
```

The suite covers valid and invalid addresses, prefix boundaries, IPv6 compression, AWS reservations, equal subnetting, VLSM, overlap, merging, share links and workspace storage.

## Technical references

- A standard IPv4 `/24` has 256 addresses and 254 usable hosts. Both addresses in an IPv4 `/31` can be used on a point-to-point link. [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html)
- The default AWS VPC reservation leaves 251 available addresses in an IPv4 `/24`. An AWS IPv6 split advances the prefix by four bits, producing 16 subnets. [Amazon VPC subnet sizing](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)
- IPv6 representation and compression conventions. [RFC 5952](https://www.rfc-editor.org/rfc/rfc5952.html)

## Author

Developed by Luiz Carvalho. [GitHub](https://github.com/ItsTh3Hunter) · [LinkedIn](https://www.linkedin.com/in/luiz-henrique-pereira-de-carvalho-808387203)

## License

GNU Affero General Public License v3.0. [Read the license](LICENSE)
