"use strict";

const Calculator = (() => {
    const { find, all } = Ui;
    const storageKey = "subnet-lab-workspace-v1";
    const saved = Ui.readStorage(storageKey);
    const form = find("#network-form");
    const addressInput = find("#network-address");
    const prefixSelect = find("#network-prefix");
    const modeSelect = find("#network-mode");
    const error = find("#network-error");
    const pending = find("#network-pending");
    const results = find("#network-results");
    const visual = find("#network-visual");
    const undoButton = find("#undo-network");
    const planMethod = find("#plan-method");
    const planRequest = find("#plan-request");
    const planTarget = find("#plan-target");
    const planError = find("#plan-error");
    const overlapInput = find("#overlap-address");
    const overlapResult = find("#overlap-result");
    const views = ["graph", "tree", "table"];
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
        .map(([key, plan]) => [key, SubnetPlan.read(plan)]) : []);
    let family = saved?.family === 6 ? 6 : 4;
    let mode = saved?.mode === "aws" ? "aws" : "standard";
    let view = views.includes(saved?.view) ? saved.view : "graph";
    let filtered = saved?.filtered === true;
    let activeKey = typeof saved?.activeKey === "string" ? saved.activeKey : "";
    let committed;
    let currentPlan;
    let ready = false;
    let lastUndo;
    let timer;
    let useSelectedPrefix = false;
    let graphWidth = 0;

    function save() {
        let message = "Salvo neste navegador";
        try {
            const data = {
                drafts, family, mode, view, filtered, activeKey,
                plans: [...plans].map(([key, plan]) => [key, SubnetPlan.serialize(plan)]),
            };
            localStorage.setItem(storageKey, JSON.stringify(data));
        } catch {
            message = "Armazenamento indisponível. As mudanças estão nesta sessão.";
        }
        const status = find("#save-status");
        if (status.textContent !== message) status.textContent = message;
    }

    function setUndo(action) {
        lastUndo = action;
        undoButton.disabled = !action;
    }

    function networkKey(network) {
        return `IPv${network.family}|${network.mode}|${network.cidr}`;
    }

    function inlinePrefix(address) {
        try { return Ip.splitCidr(address).prefix; } catch { return null; }
    }

    function fillPrefixes(requested) {
        const { minimum, maximum, step } = Ip.rules(family, mode);
        const options = [];
        for (let prefix = minimum; prefix <= maximum; prefix += step) {
            const size = Ip.total(family, prefix);
            const total = size < 10000n ? Ip.number.format(size) : `2^${Ip.bits[family] - prefix}`;
            options.push(new Option(`/${prefix} · ${total} ${size === 1n ? "endereço" : "endereços"}`, prefix));
        }
        const closest = minimum + Math.round((requested - minimum) / step) * step;
        prefixSelect.replaceChildren(...options);
        prefixSelect.value = String(Math.min(maximum, Math.max(minimum, closest)));
    }

    function rememberDraft() {
        drafts[family] = { address: addressInput.value, prefix: Number(prefixSelect.value) };
    }

    function setFields(nextFamily, nextMode, address, prefix) {
        family = nextFamily;
        mode = nextMode;
        form.elements.family.value = String(family);
        modeSelect.value = mode;
        addressInput.value = address;
        const example = Ip.examples[family];
        addressInput.placeholder = example.address;
        find("#network-hint code").textContent = `${example.address}/${example.prefix}`;
        fillPrefixes(prefix);
        rememberDraft();
    }

    function notifyResult() {
        document.dispatchEvent(new Event("resultchange"));
    }

    function invalidate(message = "") {
        ready = false;
        results.hidden = true;
        find("#network-hero").replaceChildren();
        find("#network-summary").replaceChildren();
        find("#network-binary").replaceChildren();
        NetworkVisualization.clear();
        pending.textContent = message;
        pending.hidden = !message;
        notifyResult();
    }

    function renderVisual(focusPath) {
        NetworkVisualization.render(currentPlan, plans.get(activeKey).notes, view, filtered, focusPath);
        graphWidth = visual.offsetWidth;
    }

    function updatePlanForm() {
        const hosts = planMethod.value === "hosts";
        planMethod.querySelector('[value="hosts"]').disabled = family !== 4;
        if (hosts && family !== 4) {
            planMethod.value = "quantity";
            planRequest.value = "";
        }
        const vlsm = planMethod.value === "hosts";
        find("#plan-request-label").textContent = vlsm ? "Hosts por sub-rede" : "Quantidade desejada";
        planRequest.placeholder = vlsm ? "60, 30, 12" : "8";
        planRequest.inputMode = vlsm ? "text" : "numeric";
        find("#plan-hint").textContent = vlsm
            ? `Separe as quantidades por vírgula. O menor bloco VLSM neste modo é /${mode === "aws" ? 28 : 30}. A ferramenta aloca os maiores blocos primeiro.`
            : "A ferramenta usa o próximo prefixo que comporta a quantidade pedida em sub-redes iguais.";
    }

    function submit({ focus = false, key, recordUndo = true } = {}) {
        clearTimeout(timer);
        const preferSelect = useSelectedPrefix;
        useSelectedPrefix = false;
        Ui.setError(error, [addressInput, prefixSelect]);
        let parsed;
        let ip;
        try {
            parsed = Ip.splitCidr(addressInput.value);
            ip = Ip.parseAddress(parsed.address, family);
        } catch (exception) {
            invalidate();
            Ui.setError(error, [addressInput, prefixSelect], addressInput, exception.message, focus);
            save();
            return false;
        }
        const inline = !preferSelect && parsed.prefix !== null;
        const prefix = inline ? parsed.prefix : Number(prefixSelect.value);
        if (!Ip.validPrefix(prefix, Ip.rules(family, mode))) {
            invalidate();
            Ui.setError(error, [addressInput, prefixSelect], inline ? addressInput : prefixSelect, Ip.prefixError(family, mode), focus);
            save();
            return false;
        }
        if (parsed.prefix !== null) {
            addressInput.value = parsed.address;
            prefixSelect.value = String(prefix);
        }
        rememberDraft();
        const network = Ip.calculate(ip, prefix, family, mode);
        const baseKey = networkKey(network);
        const previous = committed;
        activeKey = key ?? (activeKey.startsWith(baseKey + "|link|") ? activeKey : baseKey);
        if (!plans.has(activeKey)) plans.set(activeKey, SubnetPlan.read());
        try {
            currentPlan = SubnetPlan.build(network, plans.get(activeKey));
        } catch (exception) {
            // Mantém o plano salvo para que uma importação antiga não descarte anotações.
            invalidate();
            Ui.setError(error, [addressInput, prefixSelect], null, exception.message);
            save();
            return false;
        }
        committed = { network, address: addressInput.value, key: activeKey };
        if (recordUndo && previous && previous.key !== activeKey) {
            setUndo(() => {
                setFields(previous.network.family, previous.network.mode, previous.address, previous.network.prefix);
                submit({ key: previous.key, recordUndo: false });
            });
            const oldPlan = plans.get(previous.key);
            if (oldPlan?.notes.size || oldPlan?.splits.size || oldPlan?.demands.size) {
                Ui.toast("O plano anterior foi mantido. Use Desfazer para voltar.");
            }
        }

        pending.hidden = true;
        results.hidden = false;
        ready = true;
        overlapResult.textContent = "";
        overlapResult.classList.remove("form-error");
        overlapInput.removeAttribute("aria-invalid");
        Ui.setError(planError, [planRequest]);
        NetworkSummary.render(network);
        updatePlanForm();
        renderVisual();
        if (focus && ip !== network.base) Ui.toast(`O IP informado pertence à rede ${network.cidr}.`);
        save();
        notifyResult();
        return true;
    }

    function schedule() {
        clearTimeout(timer);
        useSelectedPrefix = true;
        rememberDraft();
        Ui.setError(error, [addressInput, prefixSelect]);
        invalidate("Atualizando o resultado…");
        save();
        timer = setTimeout(() => submit(), 125);
    }

    function changePlan(update, focusPath) {
        const key = activeKey;
        const before = plans.get(key);
        const next = SubnetPlan.read(SubnetPlan.serialize(before));
        const message = update(next);
        currentPlan = SubnetPlan.build(committed.network, next);
        plans.set(key, next);
        setUndo(() => {
            // Notas digitadas após a divisão permanecem disponíveis se o bloco reaparecer.
            before.notes = plans.get(key).notes;
            plans.set(key, before);
            if (ready && activeKey === key) {
                currentPlan = SubnetPlan.build(committed.network, before);
                renderVisual(focusPath);
            }
            save();
        });
        renderVisual(focusPath);
        save();
        if (message) Ui.toast(message);
    }

    function nextNetwork(offset) {
        if (!ready) return;
        const { base, total, prefix } = committed.network;
        const address = base + BigInt(offset) * total;
        if (address < 0n || address >= Ip.total(family, 0)) return;
        setFields(family, mode, Ip.format(address, family), prefix);
        submit();
    }

    function share(params, includeNotes) {
        if (!ready) return false;
        const { network } = committed;
        const data = SubnetPlan.serialize(plans.get(activeKey), includeNotes);
        params.set("rede", network.cidr);
        params.set("modo", network.mode);
        params.set("vista", view);
        params.set("divisoes", JSON.stringify(data.splits));
        if (network.address !== network.base) params.set("endereco", Ip.format(network.address, network.family));
        if (filtered) params.set("finais", "1");
        if (data.notes.length) params.set("notas", JSON.stringify(data.notes));
        if (data.demands.length) params.set("demandas", JSON.stringify(data.demands));
        return true;
    }

    function restoreLink(params) {
        const linkMode = params.get("modo") === "aws" ? "aws" : "standard";
        let network;
        try {
            network = Ip.parseNetwork(params.get("rede") ?? "", linkMode);
        } catch (exception) {
            clearTimeout(timer);
            invalidate();
            Ui.setError(error, [addressInput, prefixSelect], null, `O link não pôde ser carregado. ${exception.message}`);
            return false;
        }
        const linkPlan = SubnetPlan.read({
            splits: Ui.readParamArray(params, "divisoes"),
            notes: Ui.readParamArray(params, "notas"),
            demands: Ui.readParamArray(params, "demandas"),
        });
        const baseKey = networkKey(network);
        const activePlan = plans.get(activeKey);
        const samePlan = activeKey.startsWith(baseKey + "|link|") && activePlan &&
            JSON.stringify(SubnetPlan.serialize(activePlan)) === JSON.stringify(SubnetPlan.serialize(linkPlan));
        const linkId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const key = samePlan ? activeKey : `${baseKey}|link|${linkId}`;
        try {
            SubnetPlan.build(network, linkPlan);
            plans.set(key, linkPlan);
        } catch (exception) {
            const unexpanded = SubnetPlan.read({ notes: [...linkPlan.notes], demands: [...linkPlan.demands] });
            plans.set(key, unexpanded);
            Ui.toast(exception.message);
        }
        let address = Ip.format(network.base, network.family);
        if (params.has("endereco")) {
            const input = params.get("endereco");
            try {
                const value = Ip.parseAddress(input, network.family);
                if (value >= network.base && value <= network.last) address = input;
            } catch {
                // Links antigos e valores de endereço fora do bloco usam a base.
            }
        }
        view = views.includes(params.get("vista")) ? params.get("vista") : "graph";
        filtered = params.get("finais") === "1";
        useSelectedPrefix = false;
        setFields(network.family, linkMode, address, network.prefix);
        return submit({ key });
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        submit({ focus: true });
    });
    addressInput.addEventListener("input", () => {
        clearTimeout(timer);
        useSelectedPrefix = false;
        Ui.setError(error, [addressInput, prefixSelect]);
        rememberDraft();
        invalidate("Endereço editado. Calcule a rede para atualizar o resultado.");
        save();
    });
    form.addEventListener("change", event => {
        if (event.target.name === "family") {
            rememberDraft();
            const next = Number(form.elements.family.value);
            const draft = drafts[next];
            setFields(next, mode, draft.address, inlinePrefix(draft.address) ?? draft.prefix);
            schedule();
        } else if (event.target === modeSelect) {
            mode = modeSelect.value;
            fillPrefixes(inlinePrefix(addressInput.value) ?? Number(prefixSelect.value));
            schedule();
        } else if (event.target === prefixSelect) schedule();
    });

    undoButton.addEventListener("click", () => {
        const undo = lastUndo;
        if (!undo) return;
        setUndo(null);
        undo();
        Ui.toast("Última ação desfeita.");
    });
    find("#restore-example").addEventListener("click", () => {
        const example = Ip.examples[family];
        const key = networkKey(Ip.parseNetwork(`${example.address}/${example.prefix}`));
        const previousPlan = plans.get(key);
        const previous = { family, mode, address: addressInput.value, prefix: Number(prefixSelect.value), key: activeKey, view, filtered };
        const previousFields = { method: planMethod.value, request: planRequest.value, target: planTarget.value, overlap: overlapInput.value };
        plans.set(key, SubnetPlan.read({ notes: [...(previousPlan?.notes ?? [])] }));
        view = "graph";
        filtered = false;
        find("#plan-form").reset();
        find("#overlap-form").reset();
        setFields(family, "standard", example.address, example.prefix);
        submit({ key, recordUndo: false });
        NetworkVisualization.setZoom("reset");
        setUndo(() => {
            if (previousPlan) {
                previousPlan.notes = plans.get(key).notes;
                plans.set(key, previousPlan);
            }
            view = previous.view;
            filtered = previous.filtered;
            planMethod.value = previousFields.method;
            planRequest.value = previousFields.request;
            overlapInput.value = previousFields.overlap;
            setFields(previous.family, previous.mode, previous.address, previous.prefix);
            if (submit({ key: previous.key || undefined, recordUndo: false }) &&
                currentPlan.leaves.some(node => node.path === previousFields.target)) {
                planTarget.value = previousFields.target;
            }
        });
        Ui.toast("Exemplo restaurado.");
    });
    find("#previous-network").addEventListener("click", () => nextNetwork(-1));
    find("#next-network").addEventListener("click", () => nextNetwork(1));

    for (const button of all("[data-view]")) button.addEventListener("click", () => {
        if (!ready) return;
        view = button.dataset.view;
        renderVisual();
        save();
    });
    for (const button of all("[data-zoom]")) button.addEventListener("click", () => NetworkVisualization.setZoom(button.dataset.zoom));
    find("#final-only").addEventListener("change", event => {
        filtered = event.target.checked;
        if (ready) renderVisual();
        save();
    });
    visual.addEventListener("click", event => {
        const button = event.target.closest("[data-action]");
        if (!button || !ready) return;
        const path = button.dataset.path;
        const node = currentPlan.nodes.find(item => item.path === path);
        try {
            changePlan(plan => {
                if (button.dataset.action === "split") {
                    SubnetPlan.splitEqual(plan, node, 2, currentPlan.nodes.length);
                    return;
                }
                const hasNotes = currentPlan.nodes.some(child => child.path !== path && child.path.startsWith(path) && plan.notes.has(child.path));
                SubnetPlan.join(plan, path);
                if (hasNotes) return "As notas das sub-redes continuam salvas. Use Desfazer para voltar a vê-las.";
            }, path);
        } catch (exception) {
            Ui.toast(exception.message);
        }
    });
    visual.addEventListener("input", event => {
        const path = event.target.dataset.note;
        if (path === undefined || !ready) return;
        const notes = plans.get(activeKey).notes;
        if (event.target.value) notes.set(path, event.target.value);
        else notes.delete(path);
        save();
    });
    planMethod.addEventListener("change", () => {
        planRequest.value = "";
        updatePlanForm();
        Ui.setError(planError, [planRequest]);
    });
    planRequest.addEventListener("input", () => Ui.setError(planError, [planRequest]));
    find("#plan-form").addEventListener("submit", event => {
        event.preventDefault();
        if (!ready) return;
        const node = currentPlan.leaves.find(item => item.path === planTarget.value);
        if (!node) return;
        const text = planRequest.value.trim();
        Ui.setError(planError, [planRequest]);
        try {
            changePlan(plan => {
                if (planMethod.value === "hosts") {
                    const count = SubnetPlan.allocate(plan, node, text, currentPlan.nodes.length);
                    return `${count} ${count === 1 ? "demanda alocada" : "demandas alocadas"} no bloco ${node.cidr}.`;
                }
                const count = Number(text);
                if (!/^\d+$/.test(text) || count < 2 || count > SubnetPlan.nodeLimit) {
                    throw new Error(`Informe uma quantidade inteira de 2 a ${SubnetPlan.nodeLimit}.`);
                }
                const actual = SubnetPlan.splitEqual(plan, node, count, currentPlan.nodes.length);
                return actual === count ? `${actual} sub-redes criadas.` : `Para comportar ${count}, foram criadas ${actual} sub-redes iguais.`;
            });
        } catch (exception) {
            Ui.setError(planError, [planRequest], planRequest, exception.message, true);
        }
    });

    overlapInput.addEventListener("input", () => {
        overlapInput.removeAttribute("aria-invalid");
        overlapResult.textContent = "";
        overlapResult.classList.remove("form-error");
    });
    find("#overlap-form").addEventListener("submit", event => {
        event.preventDefault();
        if (!ready) return;
        const primary = committed.network;
        try {
            const other = Ip.parseNetwork(overlapInput.value);
            overlapInput.removeAttribute("aria-invalid");
            overlapResult.classList.remove("form-error");
            if (primary.family !== other.family) {
                overlapResult.textContent = `${primary.cidr} e ${other.cidr} são de versões diferentes e não se sobrepõem.`;
            } else if (primary.last < other.base || other.last < primary.base) {
                overlapResult.textContent = `${primary.cidr} e ${other.cidr} não se sobrepõem.`;
            } else {
                const first = primary.base > other.base ? primary.base : other.base;
                const last = primary.last < other.last ? primary.last : other.last;
                const size = last - first + 1n;
                overlapResult.textContent = `Sobreposição de ${Ip.number.format(size)} ${size === 1n ? "endereço" : "endereços"}, de ${Ip.format(first, family)} a ${Ip.format(last, family)}.`;
            }
        } catch (exception) {
            overlapInput.setAttribute("aria-invalid", "true");
            overlapResult.classList.add("form-error");
            overlapResult.textContent = exception.message;
            overlapInput.focus();
        }
    });

    results.addEventListener("click", event => {
        const command = event.target.closest("[data-output]")?.dataset.output;
        if (!command || !ready) return;
        const { network } = committed;
        if (command === "cidr") Ui.copy(network.cidr, "Copiar CIDR", "CIDR copiado.");
        else if (command === "summary") Ui.copy(NetworkSummary.summaryText(network), "Copiar resumo", "Resumo copiado.");
        else NetworkSummary.exportLeaves(command, network, currentPlan.leaves, plans.get(activeKey).notes);
    });
    for (const button of all("[data-example]")) button.addEventListener("click", () => {
        const exampleMode = button.dataset.exampleMode ?? "standard";
        const example = Ip.parseNetwork(button.dataset.example, exampleMode);
        const { address } = Ip.splitCidr(button.dataset.example);
        setFields(example.family, exampleMode, address, example.prefix);
        submit();
        addressInput.focus({ preventScroll: true });
        form.scrollIntoView({ block: "start" });
    });

    new ResizeObserver(() => {
        const width = visual.offsetWidth;
        if (ready && view === "graph" && width && width !== graphWidth) renderVisual();
    }).observe(visual, { box: "border-box" });

    function start() {
        const draft = drafts[family];
        setFields(family, mode, draft.address, draft.prefix);
        submit({ recordUndo: false });
    }

    return { start, ready: () => ready, share, restoreLink };
})();
