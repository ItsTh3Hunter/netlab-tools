"use strict";

const NetworkShare = (() => {
    function write(params, network, plan, view, filtered, includeNotes) {
        const data = SubnetPlan.serialize(plan, includeNotes);
        params.set("rede", network.cidr);
        params.set("modo", network.mode);
        params.set("vista", view);
        params.set("divisoes", JSON.stringify(data.splits));
        if (network.address !== network.base) params.set("endereco", Ip.format(network.address, network.family));
        if (filtered) params.set("finais", "1");
        if (data.notes.length) params.set("notas", JSON.stringify(data.notes));
        if (data.demands.length) params.set("demandas", JSON.stringify(data.demands));
    }

    function read(params) {
        const mode = params.get("modo") === "aws" ? "aws" : "standard";
        const network = Ip.parseNetwork(params.get("rede") ?? "", mode);
        const plan = SubnetPlan.read({
            splits: Ui.readParamArray(params, "divisoes"),
            notes: Ui.readParamArray(params, "notas"),
            demands: Ui.readParamArray(params, "demandas"),
        });
        let address = Ip.format(network.base, network.family);
        const supplied = params.get("endereco");
        if (supplied) {
            try {
                const value = Ip.parseAddress(supplied, network.family);
                if (value >= network.base && value <= network.last) address = supplied;
            } catch {
                // A base do bloco é suficiente para abrir o plano.
            }
        }
        const view = params.get("vista");
        return { network, plan, address, view: ["graph", "tree", "table"].includes(view) ? view : "graph", filtered: params.get("finais") === "1" };
    }

    return { write, read };
})();
