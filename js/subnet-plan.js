"use strict";

const SubnetPlan = (() => {
    const nodeLimit = 384;
    const noteLimit = 160;
    const limitMessage = `O plano atingiria o limite de ${nodeLimit} blocos visíveis. Reúna um ramo ou faça uma divisão menor.`;
    const validPath = path => typeof path === "string" && /^[0-9a-f]{0,128}$/.test(path);

    function entries(value, validate) {
        return Array.isArray(value) ? value.filter(pair => Array.isArray(pair) && validPath(pair[0]) && validate(pair[1])) : [];
    }

    function read(data = {}) {
        const splits = Array.isArray(data?.splits) ? data.splits.filter(validPath) : [];
        const notes = entries(data?.notes, note => typeof note === "string");
        const demands = entries(data?.demands, demand => typeof demand === "string" && /^[1-9]\d{0,9}$/.test(demand));
        return {
            splits: new Set(splits),
            notes: new Map(notes.map(([path, note]) => [path, note.slice(0, noteLimit)])),
            demands: new Map(demands),
        };
    }

    function serialize(plan, includeNotes = true) {
        return { splits: [...plan.splits], notes: includeNotes ? [...plan.notes] : [], demands: [...plan.demands] };
    }

    function canSplit(node) {
        const { maximum, step } = Ip.rules(node.family, node.mode);
        return node.prefix + step <= maximum;
    }

    function build(network, plan) {
        const nodes = [];
        const leaves = [];
        const { step } = Ip.rules(network.family, network.mode);
        const fanout = 2 ** step;

        function walk(subnet, path) {
            if (nodes.length >= nodeLimit) throw new Error(limitMessage);
            const node = { ...subnet, path, children: [], demand: plan.demands.get(path) };
            nodes.push(node);
            if (plan.splits.has(path) && canSplit(node)) {
                const childSize = node.total / BigInt(fanout);
                for (let index = 0; index < fanout; index++) {
                    const address = node.base + BigInt(index) * childSize;
                    const child = Ip.calculate(address, node.prefix + step, node.family, node.mode);
                    node.children.push(walk(child, path + index.toString(16)));
                }
            } else {
                leaves.push(node);
            }
            return node;
        }

        const root = walk(network, "");
        return { root, nodes, leaves };
    }

    function join(plan, path) {
        for (const split of plan.splits) if (split.startsWith(path)) plan.splits.delete(split);
        for (const demand of plan.demands.keys()) if (demand.startsWith(path)) plan.demands.delete(demand);
    }

    function splitEqual(plan, node, requested, nodeCount) {
        const { step, maximum } = Ip.rules(node.family, node.mode);
        const fanout = 2 ** step;
        let count = 1;
        let added = 0;
        let levels = 0;
        while (count < requested) {
            count *= fanout;
            added += count;
            levels++;
        }
        if (node.prefix + levels * step > maximum) throw new Error(`Este bloco não comporta ${requested} sub-redes iguais com os prefixos do modo atual.`);
        if (nodeCount + added > nodeLimit) throw new Error(limitMessage);

        function mark(path, remaining) {
            if (remaining === 0) return;
            plan.splits.add(path);
            plan.demands.delete(path);
            for (let index = 0; index < fanout; index++) mark(path + index.toString(16), remaining - 1);
        }

        mark(node.path, levels);
        return count;
    }

    function allocate(plan, node, input, nodeCount) {
        if (node.family !== 4) throw new Error("O planejamento por hosts está disponível para IPv4.");
        const parts = input.trim().split(/[\s,;]+/);
        if (parts.length > nodeLimit || parts.some(value => !/^[1-9]\d{0,9}$/.test(value))) {
            throw new Error("Informe quantidades inteiras positivas de hosts, separadas por vírgula ou espaço.");
        }
        const aws = node.mode === "aws";
        const minimumSize = aws ? 16n : 4n;
        const allocations = parts.map(value => {
            const demand = BigInt(value);
            const required = demand + (aws ? 5n : 2n);
            let size = minimumSize;
            while (size < required) size *= 2n;
            return { value, size };
        }).sort((a, b) => a.size === b.size ? 0 : a.size > b.size ? -1 : 1);

        const required = allocations.reduce((sum, { size }) => sum + size, 0n);
        if (required > node.total) {
            throw new Error(`As demandas precisam de ${Ip.number.format(required)} endereços. O bloco selecionado tem ${Ip.number.format(node.total)}.`);
        }

        let offset = 0n;
        let added = 0;
        for (const { value, size } of allocations) {
            let path = node.path;
            let width = node.total;
            let start = 0n;
            while (width > size) {
                if (!plan.splits.has(path)) added += 2;
                if (nodeCount + added > nodeLimit) throw new Error(limitMessage);
                plan.splits.add(path);
                plan.demands.delete(path);
                width /= 2n;
                const right = offset >= start + width;
                path += right ? "1" : "0";
                if (right) start += width;
            }
            plan.demands.set(path, value);
            // Maiores blocos primeiro mantêm o próximo início alinhado ao seu tamanho.
            offset += size;
        }
        return allocations.length;
    }

    return { nodeLimit, noteLimit, read, serialize, canSplit, build, join, splitEqual, allocate };
})();
