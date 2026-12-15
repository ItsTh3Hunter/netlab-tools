# Subnet Lab

Educational web application for calculating IPv4 and IPv6 addresses, viewing blocks and learning how to compress IPv6 addresses.

**Problem solved:** doing subnet calculations by hand is slow and error-prone — this tool calculates, visualizes and splits CIDR blocks in the browser.

## How to open

Open `index.html` in a current browser. The application uses HTML, CSS and JavaScript and runs locally, with no dependencies to install. To share a link that other people can open, host the folder on a static server and use **Share** in that version.

## Calculator

1. Choose **IPv4** or **IPv6**.
2. Type an address and select the prefix. You can also paste a CIDR block, such as `192.168.1.23/24`.
3. Select **Standard** or **AWS VPC** and click **Calculate network**.
4. Explore the result in **Graph**, **Tree** or **Table**. Use **Split** to create smaller blocks and **Merge** to go back to the parent block. Notes follow the block across views.

The IPv4 block `192.168.1.0/24` contains 256 addresses, of which 254 are usable in standard mode. In AWS VPC mode, the same block has 251 available IPs considering the default reservation. AWS IPv6 mode splits a block into 16 when advancing four prefix bits. [Amazon VPC subnet sizing documentation](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)

The standard calculation accepts any prefix between `/0` and `/32` in IPv4 and between `/0` and `/128` in IPv6, including both addresses of an IPv4 `/31` on point-to-point links. [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html)

## IPv6 compression

Open **Compress IPv6** and enter an address. The tool shows the expanded and compressed forms and highlights the longest run of zero groups. For example, `2001:0db8:0000:0000:0000:ff00:0042:8329` becomes `2001:db8::ff00:42:8329`. If there is a prefix, it appears in both results. [RFC 5952](https://www.rfc-editor.org/rfc/rfc5952.html)

## Structure

```text
subnet-calculator/
├── assets/
│   ├── fonts/
│   ├── icons/
│   └── images/
├── css/
│   └── style.css
├── js/
│   └── main.js
├── index.html
├── README.md
├── .gitignore
└── LICENSE
```

Folder names, code file names and CSS classes follow `kebab-case`. In JavaScript, variables and functions use `camelCase`, classes use `PascalCase` and fixed constants use `UPPER_SNAKE_CASE`.
