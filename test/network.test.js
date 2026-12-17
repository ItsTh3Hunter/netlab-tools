"use strict";

const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { createContext, runInContext } = require("node:vm");

const storedValues = new Map();
const context = createContext({
    localStorage: {
        getItem: key => storedValues.get(key) ?? null,
        setItem: (key, value) => storedValues.set(key, value),
    },
});
for (const file of ["english.js", "i18n.js", "ip.js", "ui.js", "subnet-plan.js", "storage.js", "share.js", "network-comparison.js"]) {
    const filename = join(__dirname, "..", "js", file);
    runInContext(readFileSync(filename, "utf8"), context, { filename });
}
const { Ip, SubnetPlan, NetworkComparison, NetworkShare, WorkspaceStorage } = runInContext(
    "({ Ip, SubnetPlan, NetworkComparison, NetworkShare, WorkspaceStorage })", context,
);

test("normalizes IPv4 CIDR and calculates mask, wildcard, broadcast and host interval", () => {
    const network = Ip.parseNetwork(" 192.168.1.77 /26 ");
    assert.equal(network.cidr, "192.168.1.64/26");
    assert.equal(network.total, 64n);
    assert.equal(network.usable, 62n);
    assert.equal(Ip.format(network.mask, 4), "255.255.255.192");
    assert.equal(Ip.format(network.wildcard, 4), "0.0.0.63");
    assert.equal(Ip.format(network.broadcast, 4), "192.168.1.127");
    assert.equal(Ip.format(network.firstUsable, 4), "192.168.1.65");
    assert.equal(Ip.format(network.lastUsable, 4), "192.168.1.126");
});

test("accepts compressed, expanded and IPv4-mapped IPv6 addresses", () => {
    assert.equal(Ip.parseAddress("2001:0DB8:0000:0000:0000:0000:0000:00AB", 6), Ip.parseAddress("2001:db8::ab", 6));
    assert.equal(Ip.format(Ip.parseAddress("::ffff:c000:201", 6), 6), "::ffff:192.0.2.1");
    assert.equal(Ip.parseNetwork("2001:db8:12:34::100/64").cidr, "2001:db8:12:34::/64");
});

test("rejects invalid addresses with distinct reasons", () => {
    assert.throws(() => Ip.parseAddress("999.168.1.1", 4), /0 a 255/);
    assert.throws(() => Ip.parseAddress("192.168.1", 4), /quatro octetos/);
    assert.throws(() => Ip.parseAddress("192.168.001.1", 4), /zeros/);
    assert.throws(() => Ip.parseAddress("fe80::1%eth0", 6), /zona/);
    assert.throws(() => Ip.parseAddress("2001::db8::1", 6), /uma/);
    assert.throws(() => Ip.parseAddress("2001:db8:1:2:3:4:5:ghij", 6), /hexadecimais/);
});

test("supports both /0 address spaces and the maximum IPv6 prefix", () => {
    const entireIpv4 = Ip.parseNetwork("255.255.255.255/0");
    const entireIpv6 = Ip.parseNetwork("ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/0");
    const hostIpv6 = Ip.parseNetwork("ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/128");
    assert.equal(entireIpv4.total, 2n ** 32n);
    assert.equal(entireIpv6.total, 2n ** 128n);
    assert.equal(entireIpv6.last, 2n ** 128n - 1n);
    assert.equal(hostIpv6.total, 1n);
    assert.equal(hostIpv6.base, hostIpv6.last);
    assert.throws(() => Ip.parseNetwork("192.0.2.1/33"), /\/32/);
    assert.throws(() => Ip.parseNetwork("::1/129"), /\/128/);
});

test("keeps both /31 endpoints and the single /32 address usable", () => {
    const link = Ip.parseNetwork("192.0.2.3/31");
    const host = Ip.parseNetwork("192.0.2.3/32");
    assert.equal(link.cidr, "192.0.2.2/31");
    assert.equal(link.usable, 2n);
    assert.equal(link.firstUsable, link.base);
    assert.equal(link.lastUsable, link.last);
    assert.equal(link.broadcast, null);
    assert.equal(host.usable, 1n);
    assert.equal(host.broadcast, null);
});

test("compresses the longest IPv6 zero run, choosing the first run on ties", () => {
    assert.equal(Ip.format(Ip.parseAddress("2001:0:0:1:0:0:1:1", 6), 6), "2001::1:0:0:1:1");
    assert.equal(Ip.format(Ip.parseAddress("1:2:3:4:5:6:0:8", 6), 6), "1:2:3:4:5:6:0:8");
    assert.equal(Ip.format(Ip.parseAddress("0:0:0:0:0:0:0:0", 6), 6), "::");
});

test("applies AWS endpoint reservations to both address families", () => {
    for (const cidr of ["192.168.1.0/24", "2001:db8::/64"]) {
        const network = Ip.parseNetwork(cidr, "aws");
        assert.equal(network.usable, network.total - 5n);
        assert.equal(network.firstUsable, network.base + 4n);
        assert.equal(network.lastUsable, network.last - 1n);
        assert.deepEqual(Array.from(Ip.reservations(network), ([address]) => address),
            [network.base, network.base + 1n, network.base + 2n, network.base + 3n, network.last]);
    }
    assert.throws(() => Ip.parseNetwork("2001:db8::/61", "aws"), /passos de 4/);
});

test("plans 256 final /32s from a /24 independently of the visualization", () => {
    const network = Ip.parseNetwork("192.0.2.0/24");
    const plan = SubnetPlan.read();
    assert.equal(SubnetPlan.splitEqual(plan, { ...network, path: "" }, 256, 1), 256);
    const result = SubnetPlan.build(network, plan);
    assert.equal(result.nodes.length, 511);
    assert.equal(result.leaves.length, 256);
    assert.equal(result.leaves[0].cidr, "192.0.2.0/32");
    assert.equal(result.leaves.at(-1).cidr, "192.0.2.255/32");
    assert.ok(result.leaves.every(block => block.usable === 1n));
    assert.throws(() => SubnetPlan.splitEqual(plan, { ...network, path: "" }, 1024, 1), /não comporta/);
});

test("respects the computational limit and AWS IPv6 increments", () => {
    const network = Ip.parseNetwork("2001:db8::/44", "aws");
    const plan = SubnetPlan.read();
    assert.equal(SubnetPlan.splitEqual(plan, { ...network, path: "" }, 17, 1), 256);
    const result = SubnetPlan.build(network, plan);
    assert.equal(result.leaves[0].prefix, 52);
    assert.equal(result.leaves.length, 256);
    const before = plan.splits.size;
    assert.throws(() => SubnetPlan.splitEqual(plan, result.leaves[0], 256, 4000), /4\.096 blocos finais/);
    assert.equal(plan.splits.size, before);
});

test("allocates conventional VLSM demands from largest to smallest without overlap", () => {
    const network = Ip.parseNetwork("10.0.0.0/24");
    const plan = SubnetPlan.read();
    assert.equal(SubnetPlan.allocate(plan, { ...network, path: "" }, "12, 60, 30", 1), 3);
    const { leaves } = SubnetPlan.build(network, plan);
    assert.deepEqual(Array.from(leaves).filter(node => node.demand).map(({ demand, prefix }) => [demand, prefix]),
        [["60", 26], ["30", 27], ["12", 28]]);
    assert.ok(leaves.every((node, index) => !index || node.base === leaves[index - 1].last + 1n));
});

test("allocates /31 links and /32 hosts with a matching demand", () => {
    const network = Ip.parseNetwork("192.0.2.4/31");
    const link = SubnetPlan.read();
    assert.throws(() => SubnetPlan.allocate(link, { ...network, path: "" }, "2", 1), /4 endereços/);
    assert.equal(SubnetPlan.allocate(link, { ...network, path: "" }, "2", 1, "point-to-point"), 1);
    assert.equal(SubnetPlan.build(network, link).leaves[0].demand, "2");
    assert.throws(() => SubnetPlan.allocate(link, { ...network, path: "" }, "1", 1, "point-to-point"), /2 hosts/);
    const hosts = SubnetPlan.read();
    SubnetPlan.allocate(hosts, { ...network, path: "" }, "1, 1", 1, "host");
    assert.deepEqual(Array.from(SubnetPlan.build(network, hosts).leaves, ({ cidr, demand }) => [cidr, demand]),
        [["192.0.2.4/32", "1"], ["192.0.2.5/32", "1"]]);
});

test("compares overlap for nested, disjoint and mixed-family networks", () => {
    const network = Ip.parseNetwork("2001:db8::/32");
    const inner = Ip.parseNetwork("2001:db8:abcd::/48");
    const result = NetworkComparison.intersection(network, inner);
    assert.equal(result.base, inner.base);
    assert.equal(result.last, inner.last);
    assert.equal(result.size, 2n ** 80n);
    assert.equal(NetworkComparison.intersection(network, Ip.parseNetwork("2001:db9::/32")), null);
    assert.equal(NetworkComparison.intersection(network, Ip.parseNetwork("192.0.2.0/24")), null);
});

test("joins a subtree while retaining notes and rebuilding the final ranges", () => {
    const network = Ip.parseNetwork("192.0.2.0/24");
    const plan = SubnetPlan.read({ splits: ["", "0"], notes: [["00", "Lab"]], demands: [["00", "10"]] });
    SubnetPlan.join(plan, "0");
    const { leaves } = SubnetPlan.build(network, plan);
    assert.deepEqual(Array.from(leaves, node => node.cidr), ["192.0.2.0/25", "192.0.2.128/25"]);
    assert.equal(plan.notes.get("00"), "Lab");
    assert.equal(plan.demands.has("00"), false);
});

test("round-trips share links with notes opt-in and reads prior saved workspaces", () => {
    const network = Ip.parseNetwork("192.0.2.99/24");
    const plan = SubnetPlan.read({ splits: [""], notes: [["0", "Lab"]] });
    const params = new URLSearchParams();
    NetworkShare.write(params, network, plan, "table", true, false);
    assert.equal(params.has("notas"), false);
    NetworkShare.write(params, network, plan, "table", true, true);
    const restored = NetworkShare.read(params);
    assert.equal(restored.address, "192.0.2.99");
    assert.deepEqual(Array.from(restored.plan.splits), [""]);
    assert.equal(restored.plan.notes.get("0"), "Lab");
    const saved = WorkspaceStorage.load();
    saved.plans.set("IPv4|standard|192.0.2.0/24", restored.plan);
    WorkspaceStorage.save(saved);
    assert.equal(WorkspaceStorage.load().plans.get("IPv4|standard|192.0.2.0/24").notes.get("0"), "Lab");
});
