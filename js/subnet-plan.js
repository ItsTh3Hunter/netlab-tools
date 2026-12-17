"use strict";

const SubnetPlan = (() => {
    const leafLimit = 4096;
    const noteLimit = 160;
    const { error } = I18n;
    const limitError = () => error("O plano atingiria o limite de {limit} blocos finais. Reúna um ramo ou faça uma divisão menor.", { limit: leafLimit });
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
                if (leaves.length >= leafLimit) throw limitError();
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

    function splitEqual(plan, node, requested, leafCount) {
        if (!Number.isInteger(requested) || requested < 2 || requested > leafLimit) {
            throw error("Informe uma quantidade inteira de 2 a {limit}.", { limit: leafLimit });
        }
        const { step, maximum } = Ip.rules(node.family, node.mode);
        const fanout = 2 ** step;
        let count = 1;
        let levels = 0;
        while (count < requested) {
            count *= fanout;
            levels++;
        }
        if (node.prefix + levels * step > maximum) throw error("Este bloco não comporta {requested} sub-redes iguais com os prefixos do modo atual.", { requested });
        if (leafCount + count - 1 > leafLimit) throw limitError();

        function mark(path, remaining) {
            if (remaining === 0) return;
            plan.splits.add(path);
            plan.demands.delete(path);
            for (let index = 0; index < fanout; index++) mark(path + index.toString(16), remaining - 1);
        }

        mark(node.path, levels);
        return count;
    }

    function allocate(plan, node, input, leafCount, kind = "lan") {
        if (node.family !== 4) throw error("O planejamento por hosts está disponível para IPv4.");
        const parts = input.trim().split(/[\s,;]+/);
        if (parts.some(value => !/^[1-9]\d{0,9}$/.test(value))) {
            throw error("Informe quantidades inteiras positivas de hosts, separadas por vírgula ou espaço.");
        }
        if (parts.length > leafLimit) throw limitError();
        const aws = node.mode === "aws";
        if (aws && kind !== "lan") throw error("No modo AWS VPC, use a opção Rede convencional.");
        if (kind === "point-to-point" && parts.some(value => value !== "2")) {
            throw error("Informe 2 hosts por enlace ponto a ponto.");
        }
        if (kind === "host" && parts.some(value => value !== "1")) {
            throw error("Informe 1 host por endereço individual.");
        }
        const minimumSize = aws ? 16n : 4n;
        const allocations = parts.map(value => {
            if (kind === "point-to-point") return { value, size: 2n };
            if (kind === "host") return { value, size: 1n };
            const demand = BigInt(value);
            const required = demand + (aws ? 5n : 2n);
            let size = minimumSize;
            while (size < required) size *= 2n;
            return { value, size };
        }).sort((a, b) => a.size === b.size ? 0 : a.size > b.size ? -1 : 1);

        const required = allocations.reduce((sum, { size }) => sum + size, 0n);
        if (required > node.total) {
            throw error("As demandas precisam de {required} endereços. O bloco selecionado tem {total}.", { required, total: node.total });
        }

        let offset = 0n;
        const splits = new Set();
        const demands = new Map();
        for (const { value, size } of allocations) {
            let path = node.path;
            let width = node.total;
            let start = 0n;
            while (width > size) {
                splits.add(path);
                if (leafCount + splits.size > leafLimit) throw limitError();
                width /= 2n;
                const right = offset >= start + width;
                path += right ? "1" : "0";
                if (right) start += width;
            }
            demands.set(path, value);
            // Maiores blocos primeiro mantêm o próximo início alinhado ao seu tamanho.
            offset += size;
        }
        for (const path of splits) {
            plan.splits.add(path);
            plan.demands.delete(path);
        }
        for (const [path, demand] of demands) plan.demands.set(path, demand);
        return allocations.length;
    }

    return { leafLimit, noteLimit, read, serialize, canSplit, build, join, splitEqual, allocate };
})();
