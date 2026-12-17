"use strict";

const WorkspaceStorage = (() => {
    const key = "subnet-lab-workspace-v1";

    function load() {
        const saved = Ui.readStorage(key);
        const drafts = Object.fromEntries([4, 6].map(family => {
            const entry = saved?.drafts?.[family];
            const example = Ip.examples[family];
            return [family, {
                address: typeof entry?.address === "string" ? entry.address : example.address,
                prefix: Ip.validPrefix(entry?.prefix, Ip.rules(family, "standard")) ? entry.prefix : example.prefix,
            }];
        }));
        const plans = new Map(Array.isArray(saved?.plans) ? saved.plans
            .filter(entry => Array.isArray(entry) && typeof entry[0] === "string")
            .map(([id, plan]) => [id, SubnetPlan.read(plan)]) : []);
        return {
            drafts, plans,
            family: saved?.family === 6 ? 6 : 4,
            mode: saved?.mode === "aws" ? "aws" : "standard",
            view: ["graph", "tree", "table"].includes(saved?.view) ? saved.view : "graph",
            filtered: saved?.filtered === true,
            activeKey: typeof saved?.activeKey === "string" ? saved.activeKey : "",
        };
    }

    function save({ plans, ...configuration }) {
        try {
            const data = { ...configuration, plans: [...plans].map(([id, plan]) => [id, SubnetPlan.serialize(plan)]) };
            localStorage.setItem(key, JSON.stringify(data));
            return "Salvo neste navegador";
        } catch {
            return "Armazenamento indisponível. As mudanças estão nesta sessão.";
        }
    }

    return { load, save };
})();
