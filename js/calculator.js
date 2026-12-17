"use strict";

const Calculator = (() => {
    const { find, all } = Ui;
    const { text, write } = I18n;
    const saved = WorkspaceStorage.load();
    const form = find("#network-form");
    const addressInput = find("#network-address");
    const prefixSelect = find("#network-prefix");
    const modeSelect = find("#network-mode");
    const error = find("#network-error");
    const pending = find("#network-pending");
    const results = find("#network-results");
    const planningResults = find("#planning-results");
    const visual = find("#network-visual");
    const undoButton = find("#undo-network");
    const planMethod = find("#plan-method");
    const planKind = find("#plan-kind");
    const planRequest = find("#plan-request");
    const planTarget = find("#plan-target");
    const planError = find("#plan-error");
    const { drafts, plans } = saved;
    let { family, mode, view, filtered, activeKey } = saved;
    let committed;
    let currentPlan;
    let ready = false;
    let lastUndo;
    let timer;
    let useSelectedPrefix = false;
    let graphWidth = 0;
    const overlap = NetworkComparison.connect(() => ready ? committed.network : null);

    function save() {
        const message = WorkspaceStorage.save({ drafts, plans, family, mode, view, filtered, activeKey });
        const status = find("#save-status");
        if (status.textContent !== text(message)) write(status, message);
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
            options.push(new Option(`/${prefix} · ${total} ${text(size === 1n ? "endereço" : "endereços")}`, prefix));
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
        planningResults.hidden = true;
        find("#planning-empty").hidden = false;
        find("#network-hero").replaceChildren();
        find("#network-summary").replaceChildren();
        find("#network-binary").replaceChildren();
        NetworkVisualization.clear();
        write(pending, message);
        pending.hidden = !message;
        notifyResult();
    }

    function renderVisual(focusPath) {
        if (!visual.offsetWidth) return;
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
        const choice = vlsm && mode !== "aws";
        find("#plan-kind-field").hidden = !choice;
        if (!choice && planKind.value !== "lan") {
            planKind.value = "lan";
            planRequest.value = "";
        }
        const type = {
            lan: { label: "Hosts por sub-rede", example: "60, 30, 12", help: text("O menor bloco convencional é /{prefix}.", { prefix: mode === "aws" ? 28 : 30 }) },
            "point-to-point": { label: "Hosts por enlace", example: "2, 2, 2", help: "Informe 2 para cada enlace /31." },
            host: { label: "Endereços individuais", example: "1, 1, 1", help: "Informe 1 para cada endereço /32." },
        }[planKind.value];
        find("#plan-request-label").textContent = text(vlsm ? type.label : "Quantidade desejada");
        planRequest.placeholder = vlsm ? type.example : "8";
        planRequest.inputMode = vlsm ? "text" : "numeric";
        find("#plan-hint").textContent = vlsm
            ? text("Separe as quantidades por vírgula. {help}", { help: type.help })
            : text("O próximo prefixo divide o bloco em sub-redes iguais. Cada plano admite até {limit} blocos finais.", { limit: SubnetPlan.leafLimit });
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
            Ui.setError(error, [addressInput, prefixSelect], addressInput, exception, focus);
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
            Ui.setError(error, [addressInput, prefixSelect], null, exception);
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
        planningResults.hidden = false;
        find("#planning-empty").hidden = true;
        ready = true;
        overlap.clear();
        Ui.setError(planError, [planRequest]);
        NetworkSummary.render(network);
        find("#planning-network").innerHTML = Ui.addressMarkup(network.cidr);
        updatePlanForm();
        renderVisual();
        if (focus && ip !== network.base) Ui.toast(text("O IP informado pertence à rede {cidr}.", { cidr: network.cidr }));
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
        NetworkShare.write(params, committed.network, plans.get(activeKey), view, filtered, includeNotes);
        return true;
    }

    function restoreLink(params) {
        let link;
        try {
            link = NetworkShare.read(params);
        } catch (exception) {
            clearTimeout(timer);
            invalidate();
            Ui.setError(error, [addressInput, prefixSelect], null, I18n.error("O link não pôde ser carregado. {reason}", { reason: exception }));
            return false;
        }
        const { network, plan: linkPlan, address } = link;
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
            Ui.toast(exception);
        }
        view = link.view;
        filtered = link.filtered;
        useSelectedPrefix = false;
        setFields(network.family, network.mode, address, network.prefix);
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
        const previousFields = { method: planMethod.value, kind: planKind.value, request: planRequest.value, target: planTarget.value, overlap: overlap.input.value };
        plans.set(key, SubnetPlan.read({ notes: [...(previousPlan?.notes ?? [])] }));
        view = "graph";
        filtered = false;
        find("#plan-form").reset();
        overlap.reset();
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
            planKind.value = previousFields.kind;
            planRequest.value = previousFields.request;
            overlap.input.value = previousFields.overlap;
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
                    SubnetPlan.splitEqual(plan, node, 2, currentPlan.leaves.length);
                    return;
                }
                const hasNotes = currentPlan.nodes.some(child => child.path !== path && child.path.startsWith(path) && plan.notes.has(child.path));
                SubnetPlan.join(plan, path);
                if (hasNotes) return "As notas das sub-redes continuam salvas. Use Desfazer para voltar a vê-las.";
            }, path);
        } catch (exception) {
            Ui.toast(exception);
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
    function updatePlanMethod() {
        planRequest.value = "";
        updatePlanForm();
        Ui.setError(planError, [planRequest]);
    }
    planMethod.addEventListener("change", updatePlanMethod);
    planKind.addEventListener("change", updatePlanMethod);
    planRequest.addEventListener("input", () => Ui.setError(planError, [planRequest]));
    find("#plan-form").addEventListener("submit", event => {
        event.preventDefault();
        if (!ready) return;
        const node = currentPlan.leaves.find(item => item.path === planTarget.value);
        if (!node) return;
        const request = planRequest.value.trim();
        Ui.setError(planError, [planRequest]);
        try {
            changePlan(plan => {
                if (planMethod.value === "hosts") {
                    const count = SubnetPlan.allocate(plan, node, request, currentPlan.leaves.length, planKind.value);
                    return text(count === 1 ? "{count} demanda alocada no bloco {cidr}." : "{count} demandas alocadas no bloco {cidr}.", { count, cidr: node.cidr });
                }
                const count = /^\d+$/.test(request) ? Number(request) : NaN;
                const actual = SubnetPlan.splitEqual(plan, node, count, currentPlan.leaves.length);
                return text(actual === count ? "{actual} sub-redes criadas." : "Para comportar {count}, foram criadas {actual} sub-redes iguais.", { actual, count });
            });
        } catch (exception) {
            Ui.setError(planError, [planRequest], planRequest, exception, true);
        }
    });

    function output(event) {
        const command = event.target.closest("[data-output]")?.dataset.output;
        if (!command || !ready) return;
        const { network } = committed;
        if (command === "cidr") Ui.copy(network.cidr, "Copiar CIDR", "CIDR copiado.");
        else if (command === "summary") Ui.copy(NetworkSummary.summaryText(network), "Copiar resumo", "Resumo copiado.");
        else NetworkSummary.exportLeaves(command, network, currentPlan.leaves, plans.get(activeKey).notes);
    }
    results.addEventListener("click", output);
    find("#plan-export").addEventListener("click", output);
    for (const button of all("[data-example]")) button.addEventListener("click", () => {
        const exampleMode = button.dataset.exampleMode ?? "standard";
        const example = Ip.parseNetwork(button.dataset.example, exampleMode);
        const { address } = Ip.splitCidr(button.dataset.example);
        setFields(example.family, exampleMode, address, example.prefix);
        submit();
        window.location.hash = "calculadora";
    });

    new ResizeObserver(() => {
        const width = visual.offsetWidth;
        if (ready && visual.dataset.view === "graph" && width && width !== graphWidth) renderVisual();
    }).observe(visual, { box: "border-box" });

    function start() {
        const draft = drafts[family];
        setFields(family, mode, draft.address, draft.prefix);
        submit({ recordUndo: false });
    }

    function localize() {
        fillPrefixes(Number(prefixSelect.value));
        const example = Ip.examples[family];
        find("#network-hint code").textContent = `${example.address}/${example.prefix}`;
        updatePlanForm();
        if (ready) {
            NetworkSummary.render(committed.network);
            const { scrollLeft, scrollTop } = visual;
            renderVisual();
            visual.scrollTo(scrollLeft, scrollTop);
        }
    }

    return { start, ready: () => ready, share, restoreLink, localize, showPlanning: () => { if (ready) renderVisual(); } };
})();
