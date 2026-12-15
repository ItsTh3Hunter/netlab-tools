"use strict";

const ADDRESS_BITS = { 4: 32, 6: 128 };
const DEFAULT_NETWORKS = { 4: { address: "192.168.1.0", prefix: 24 }, 6: { address: "2001:db8::", prefix: 64 } };
const AWS_PREFIXES = { 4: { minimum: 16, maximum: 28, step: 1 }, 6: { minimum: 44, maximum: 64, step: 4 } };
const DEFAULT_IPV6 = "2001:0db8:0000:0000:0000:ff00:0042:8329";
const NUMBER_FORMAT = new Intl.NumberFormat("pt-BR");
const MAX_NOTE_LENGTH = 160;

function parseIpv4(address) {
    const octets = address.split(".");
    if (octets.length !== 4 || octets.some(octet => !/^(0|[1-9]\d{0,2})$/.test(octet) || Number(octet) > 255)) {
        throw new Error("Informe um IPv4 válido, como 192.168.1.10.");
    }
    return octets.reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
}

function parseIpv6(address) {
    const invalidAddress = () => new Error("Informe um IPv6 válido, como 2001:db8::1.");
    let hexAddress = address;

    if (address.includes(".")) {
        const tailStart = address.lastIndexOf(":");
        if (tailStart === -1) throw invalidAddress();

        let ipv4;
        try {
            ipv4 = parseIpv4(address.slice(tailStart + 1));
        } catch {
            throw invalidAddress();
        }
        hexAddress = `${address.slice(0, tailStart + 1)}${(ipv4 >> 16n).toString(16)}:${(ipv4 & 0xffffn).toString(16)}`;
    }

    const parts = hexAddress.split("::");
    const hasCompression = parts.length === 2;
    const left = hasCompression && parts[0] === "" ? [] : parts[0].split(":");
    const right = hasCompression && parts[1] !== "" ? parts[1].split(":") : [];
    const explicitGroups = [...left, ...right];
    const missingGroups = 8 - explicitGroups.length;

    if (parts.length > 2 || explicitGroups.some(group => !/^[\da-f]{1,4}$/i.test(group)) ||
        (hasCompression ? missingGroups < 1 : missingGroups !== 0)) {
        throw invalidAddress();
    }

    const groups = [...left, ...Array(missingGroups).fill("0"), ...right];
    return groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n);
}

function formatIpv4(address) {
    return [24n, 16n, 8n, 0n].map(shift => String((address >> shift) & 255n)).join(".");
}

function ipv6Groups(address) {
    return address.toString(16).padStart(32, "0").match(/.{4}/g);
}

function longestZeroRun(groups) {
    let start = -1;
    let length = 1;
    let runLength = 0;

    for (const [index, group] of groups.entries()) {
        runLength = group === "0" ? runLength + 1 : 0;
        if (runLength > length) {
            start = index - runLength + 1;
            length = runLength;
        }
    }
    return { start, length: start === -1 ? 0 : length };
}

function ipv6Details(address) {
    const expanded = ipv6Groups(address);
    const trimmed = expanded.map(group => Number.parseInt(group, 16).toString(16));
    const run = longestZeroRun(trimmed);
    const isIpv4Mapped = address >> 32n === 0xffffn;
    const compact = run.length
        ? `${trimmed.slice(0, run.start).join(":")}::${trimmed.slice(run.start + run.length).join(":")}`
        : trimmed.join(":");

    return {
        expanded,
        trimmed,
        run,
        isIpv4Mapped,
        compact: isIpv4Mapped ? `::ffff:${formatIpv4(address & 0xffffffffn)}` : compact,
    };
}

function formatAddress(address, family) {
    return family === 4 ? formatIpv4(address) : ipv6Details(address).compact;
}

function splitCidr(input) {
    const [address, prefix, extraPart] = input.trim().split("/");
    if (extraPart !== undefined || (prefix !== undefined && !/^\d{1,3}$/.test(prefix))) {
        throw new Error("Use um prefixo CIDR numérico depois da barra, como /24.");
    }
    return { address, prefix: prefix === undefined ? null : Number(prefix) };
}

function prefixRules(family, mode) {
    return mode === "aws" ? AWS_PREFIXES[family] : { minimum: 0, maximum: ADDRESS_BITS[family], step: 1 };
}

function validPrefix(prefix, rules) {
    return Number.isInteger(prefix) && prefix >= rules.minimum && prefix <= rules.maximum &&
        (prefix - rules.minimum) % rules.step === 0;
}

function calculateSubnet(address, prefix, family, mode) {
    const total = 1n << BigInt(ADDRESS_BITS[family] - prefix);
    const base = (address / total) * total;
    const last = base + total - 1n;
    const reservesIpv4Endpoints = family === 4 && prefix <= 30;
    const firstUsable = base + (mode === "aws" ? 4n : reservesIpv4Endpoints ? 1n : 0n);
    const lastUsable = last - (mode === "aws" || reservesIpv4Endpoints ? 1n : 0n);
    return {
        prefix, family, mode, total, base, last,
        firstUsable,
        lastUsable,
        usable: lastUsable - firstUsable + 1n,
        broadcast: reservesIpv4Endpoints ? last : null,
        mask: family === 4 ? (1n << BigInt(ADDRESS_BITS[4])) - total : null,
        cidr: `${formatAddress(base, family)}/${prefix}`,
    };
}

const networkForm = document.querySelector("#network-form");
const addressInput = document.querySelector("#network-address");
const prefixSelect = document.querySelector("#network-prefix");
const modeSelect = document.querySelector("#network-mode");
const networkError = document.querySelector("#network-error");
const networkHint = document.querySelector("#network-hint");
const networkSummary = document.querySelector("#network-summary");
const networkVisual = document.querySelector("#network-visual");
const subnetCount = document.querySelector("#subnet-count");
const networkViews = [...document.querySelectorAll("[data-view]")];
const compressionForm = document.querySelector("#compression-form");
const compressionInput = document.querySelector("#ipv6-address");
const compressionError = document.querySelector("#compression-error");
const compactOutput = document.querySelector("#compact-address");
const expandedOutput = document.querySelector("#expanded-address");
const toast = document.querySelector("#toast");

const state = {
    network: calculateSubnet(parseIpv4(DEFAULT_NETWORKS[4].address), 24, 4, "standard"),
    splits: new Set(["", "0"]),
    notes: new Map(),
    view: "graph",
    page: "calculadora",
};

function canSplit(subnet) {
    const rules = prefixRules(subnet.family, subnet.mode);
    return subnet.prefix + rules.step <= rules.maximum;
}

function buildSubnets(subnet, path = "") {
    const children = [];

    if (state.splits.has(path) && canSplit(subnet)) {
        const step = prefixRules(subnet.family, subnet.mode).step;
        const count = 2 ** step;
        const childSize = subnet.total / BigInt(count);
        for (let index = 0; index < count; index += 1) {
            const address = subnet.base + BigInt(index) * childSize;
            const child = calculateSubnet(address, subnet.prefix + step, subnet.family, subnet.mode);
            children.push(buildSubnets(child, `${path}${index.toString(16)}`));
        }
    }

    return { ...subnet, path, children };
}

function collectSubnets(node, subnets = []) {
    subnets.push(node);
    node.children.forEach(child => collectSubnets(child, subnets));
    return subnets;
}

function fillPrefixOptions(family, mode, requested) {
    const rules = prefixRules(family, mode);
    const options = [];
    for (let prefix = rules.minimum; prefix <= rules.maximum; prefix += rules.step) {
        options.push(new Option(`/${prefix}`, prefix));
    }
    const closest = rules.minimum + Math.round((requested - rules.minimum) / rules.step) * rules.step;
    prefixSelect.replaceChildren(...options);
    prefixSelect.value = Math.min(rules.maximum, Math.max(rules.minimum, closest));
}

function setNetworkFields(address, prefix, family, mode) {
    networkForm.elements.family.value = family;
    addressInput.value = address;
    addressInput.placeholder = DEFAULT_NETWORKS[family].address;
    modeSelect.value = mode;
    fillPrefixOptions(family, mode, prefix);
    const example = DEFAULT_NETWORKS[family];
    networkHint.querySelector("code").textContent = `${example.address}/${example.prefix}`;
}

function setFormError(errorElement, fields, field, message = "") {
    for (const input of fields) input.removeAttribute("aria-invalid");
    errorElement.textContent = message;
    errorElement.hidden = !message;
    if (field) {
        field.setAttribute("aria-invalid", "true");
        field.focus();
    }
}

function submitNetwork() {
    setFormError(networkError, [addressInput, prefixSelect]);
    const family = Number(networkForm.elements.family.value);
    const mode = modeSelect.value;
    let parsed;
    let address;

    try {
        parsed = splitCidr(addressInput.value);
        address = family === 4 ? parseIpv4(parsed.address) : parseIpv6(parsed.address);
    } catch (error) {
        setFormError(networkError, [addressInput, prefixSelect], addressInput, error.message);
        return;
    }

    const prefix = parsed.prefix ?? Number(prefixSelect.value);
    const rules = prefixRules(family, mode);
    if (!validPrefix(prefix, rules)) {
        const step = rules.step === 1 ? "" : ` em passos de ${rules.step} bits`;
        const field = parsed.prefix === null ? prefixSelect : addressInput;
        setFormError(networkError, [addressInput, prefixSelect], field,
            `Escolha um prefixo IPv${family} entre /${rules.minimum} e /${rules.maximum}${step}.`);
        return;
    }

    const network = calculateSubnet(address, prefix, family, mode);
    const changed = network.cidr !== state.network.cidr || network.family !== state.network.family || mode !== state.network.mode;
    if (changed) {
        state.splits.clear();
        state.notes.clear();
    }
    state.network = network;
    if (parsed.prefix !== null) {
        addressInput.value = parsed.address;
        prefixSelect.value = String(prefix);
    }
    renderNetwork();
    if (address !== network.base) showToast(`O IP informado pertence à rede ${network.cidr}.`);
}

function renderSummary(network) {
    const items = [{ label: "Total de endereços", value: NUMBER_FORMAT.format(network.total), icon: "layers" }];
    const countLabel = network.mode === "aws" ? "IPs disponíveis" : "Hosts utilizáveis";
    if (network.family === 4 || network.mode === "aws") {
        items.push({ label: countLabel, value: NUMBER_FORMAT.format(network.usable), icon: "host" });
    }
    if (network.family === 4) {
        items.push(
            { label: "Máscara de rede", value: formatIpv4(network.mask), icon: "prefix" },
            { label: network.mode === "aws" ? "Último IP (reservado)" : "Broadcast", value: network.broadcast === null ? "—" : formatIpv4(network.broadcast), icon: "broadcast" },
        );
    } else {
        if (network.mode !== "aws") items.push({ label: "Prefixo CIDR", value: `/${network.prefix}`, icon: "prefix" });
        items.push(
            { label: "Primeiro endereço", value: formatAddress(network.base, 6), icon: "network" },
            { label: "Último endereço", value: formatAddress(network.last, 6), icon: "broadcast" },
        );
    }

    networkSummary.innerHTML = items.map(({ label, value, icon }) => `
        <div class="surface summary-card">
            <span class="metric-icon" aria-hidden="true"><span class="icon icon-${icon}"></span></span>
            <dl><dt>${label}</dt><dd${value.length > 18 ? ' class="long-value"' : ""}>${value}</dd></dl>
        </div>`).join("");
}

function subnetAction(node) {
    if (!canSplit(node)) return "";

    const join = node.children.length > 0;
    const nextPrefix = node.prefix + prefixRules(node.family, node.mode).step;
    const label = join ? "Reunir" : "Dividir";
    const description = join ? `Reunir as sub-redes de ${node.cidr}` : `Dividir ${node.cidr} em blocos /${nextPrefix}`;
    return `<button type="button" class="button subnet-action" data-path="${node.path}" data-action="${join ? "join" : "split"}" aria-label="${description}" title="${description}">${label}</button>`;
}

function subnetNote(node) {
    return `<input type="text" class="subnet-note" data-note="${node.path}" maxlength="${MAX_NOTE_LENGTH}" placeholder="Adicionar nota…" aria-label="Nota para ${node.cidr}">`;
}

function subnetInfo(node) {
    const { family, base, last, firstUsable, lastUsable, mode } = node;
    const format = address => formatAddress(address, family);
    const showUsable = family === 4 || mode === "aws";
    const range = `${format(base)} – ${format(last)}`;
    const usableRange = `${format(firstUsable)} – ${format(lastUsable)}`;
    const amount = NUMBER_FORMAT.format(showUsable ? node.usable : node.total);
    return { format, showUsable, range, usableRange, amount };
}

function subnetCard(node, graphStyle = "") {
    const { family, base, last, firstUsable, lastUsable } = node;
    const { format, showUsable, range, usableRange, amount } = subnetInfo(node);
    const isIpv4 = family === 4;
    const rows = isIpv4 ? [["Faixa", range]] : [["Início", format(base)], ["Fim", format(last)]];

    if (showUsable) {
        if (isIpv4) rows.push(["Utilizável", usableRange]);
        else rows.push(["Útil de", format(firstUsable)], ["Útil até", format(lastUsable)]);
    }
    rows.push([showUsable ? "Hosts" : "Total", amount]);

    return `<article class="subnet-card${node.path === "" ? " subnet-root" : ""}${graphStyle ? " graph-item" : ""}"${graphStyle}>
        <div class="subnet-heading"><h3>${node.cidr}</h3>${subnetAction(node)}</div>
        <dl class="subnet-details">${rows.map(([label, value]) => `<div><dt>${label}</dt><dd${value === amount ? ' class="subnet-amount"' : ""}>${value}</dd></div>`).join("")}</dl>
        ${subnetNote(node)}
    </article>`;
}

function graphCardWidth(family) {
    const preferred = family === 4 ? 318 : 370;
    return Math.min(preferred, Math.max(218, networkVisual.clientWidth - 12));
}

function graphLayout(root) {
    const cardWidth = graphCardWidth(root.family);
    let cardHeight = 122;
    if (root.family === 4 && cardWidth < 295) cardHeight += 30;
    if (root.family === 6) {
        cardHeight = root.mode === "aws" ? 175 : 143;
        if (cardWidth < 334) cardHeight += root.mode === "aws" ? 60 : 30;
    }
    const columnGap = 23;
    const rowGap = 22;
    const padding = 18;
    let leafIndex = 0;
    let maxDepth = 0;

    function placeNode(node, depth) {
        node.depth = depth;
        maxDepth = Math.max(maxDepth, depth);
        if (node.children.length === 0) {
            node.x = leafIndex * (cardWidth + columnGap);
            leafIndex += 1;
            return;
        }
        node.children.forEach(child => placeNode(child, depth + 1));
        node.x = (node.children[0].x + node.children.at(-1).x) / 2;
    }

    placeNode(root, 0);
    const diagramWidth = (leafIndex - 1) * (cardWidth + columnGap) + cardWidth;
    const width = diagramWidth + padding * 2;
    const height = (maxDepth + 1) * (cardHeight + rowGap) - rowGap + padding * 2;
    return { cardWidth, cardHeight, rowGap, padding, diagramWidth, width, height };
}

function renderGraph(root, nodes) {
    const layout = graphLayout(root);
    const { cardWidth, cardHeight, rowGap, padding, diagramWidth, width, height } = layout;
    const centerX = node => node.x - (diagramWidth - cardWidth) / 2;
    const top = node => padding + node.depth * (cardHeight + rowGap);
    const connector = (x, y, lineWidth, lineHeight) => `<span class="graph-item graph-connector" aria-hidden="true" style="--left:${x}px;--top:${y}px;width:${lineWidth}px;height:${lineHeight}px"></span>`;

    const lines = nodes.flatMap(node => {
        if (node.children.length === 0) return [];
        const start = top(node) + cardHeight;
        const midpoint = start + Math.floor(rowGap / 2);
        const left = centerX(node.children[0]);
        const right = centerX(node.children.at(-1));
        return [
            connector(centerX(node), start, 1, midpoint - start),
            connector(left, midpoint, right - left + 1, 1),
            ...node.children.map(child => connector(centerX(child), midpoint, 1, top(child) - midpoint)),
        ];
    }).join("");
    const cards = nodes.map(node => subnetCard(node, ` style="--left:${centerX(node) - cardWidth / 2}px;--top:${top(node)}px"`)).join("");

    return `<div class="graph-canvas" style="--graph-width:${width}px;--graph-height:${height}px;--card-width:${cardWidth}px;--card-height:${cardHeight}px">${lines}${cards}</div>`;
}

function renderTree(root) {
    function renderBranch(node) {
        const children = node.children.length ? `<ul>${node.children.map(renderBranch).join("")}</ul>` : "";
        return `<li>${subnetCard(node)}${children}</li>`;
    }
    return `<ul class="tree-list">${renderBranch(root)}</ul>`;
}

function renderTable(root, nodes) {
    const showUsable = root.family === 4 || root.mode === "aws";
    const rows = nodes.map(node => {
        const { range, usableRange, amount } = subnetInfo(node);
        return `<tr${node.path === "" ? ' class="table-root"' : ""}>
            <th scope="row" class="ip-value">${node.cidr}</th><td class="ip-value">${range}</td>
            ${showUsable ? `<td class="ip-value">${usableRange}</td>` : ""}<td class="ip-value">${amount}</td>
            <td>${subnetNote(node)}</td><td>${subnetAction(node)}</td>
        </tr>`;
    }).join("");
    return `<table class="subnet-table"><thead><tr><th scope="col">Sub-rede</th><th scope="col">Intervalo</th>
        ${showUsable ? '<th scope="col">Intervalo utilizável</th>' : ""}<th scope="col">${showUsable ? "Hosts" : "Total"}</th>
        <th scope="col">Nota</th><th scope="col">Ação</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function renderVisualization(focusPath) {
    const root = buildSubnets(state.network);
    const nodes = collectSubnets(root);
    const leafCount = nodes.filter(node => node.children.length === 0).length;
    const actionSelector = focusPath === undefined ? null : `[data-path="${focusPath}"]`;
    const previousAction = actionSelector ? networkVisual.querySelector(actionSelector) : null;
    const actionLeft = previousAction?.getBoundingClientRect().left;
    const scrollTop = networkVisual.scrollTop;

    for (const button of networkViews) button.setAttribute("aria-pressed", String(button.dataset.view === state.view));
    networkVisual.dataset.view = state.view;
    if (state.view === "graph") networkVisual.innerHTML = renderGraph(root, nodes);
    if (state.view === "tree") networkVisual.innerHTML = renderTree(root);
    if (state.view === "table") networkVisual.innerHTML = renderTable(root, nodes);
    for (const input of networkVisual.querySelectorAll("[data-note]")) input.value = state.notes.get(input.dataset.note) ?? "";

    const action = actionSelector ? networkVisual.querySelector(actionSelector) : null;
    if (state.view === "graph") {
        if (action && actionLeft !== undefined) {
            networkVisual.scrollLeft += action.getBoundingClientRect().left - actionLeft;
        } else {
            const rootCard = networkVisual.querySelector(".subnet-root");
            networkVisual.scrollLeft = rootCard.offsetLeft + (rootCard.offsetWidth - networkVisual.clientWidth) / 2;
        }
    }
    networkVisual.scrollTop = focusPath !== undefined ? scrollTop : 0;
    action?.focus({ preventScroll: true });
    subnetCount.textContent = leafCount === 1 ? "1 bloco final" : `${NUMBER_FORMAT.format(leafCount)} blocos finais`;
}

function renderNetwork() {
    renderSummary(state.network);
    renderVisualization();
}

function renderCompression(input) {
    setFormError(compressionError, [compressionInput]);
    let parsed;
    let details;
    try {
        parsed = splitCidr(input);
        if (parsed.prefix !== null && !validPrefix(parsed.prefix, prefixRules(6, "standard"))) {
            throw new Error("O prefixo IPv6 deve estar entre /0 e /128.");
        }
        details = ipv6Details(parseIpv6(parsed.address));
    } catch (error) {
        setFormError(compressionError, [compressionInput], compressionInput, error.message);
        return false;
    }

    const { expanded, trimmed, run, isIpv4Mapped, compact } = details;
    const suffix = parsed.prefix === null ? "" : `/${parsed.prefix}`;
    compactOutput.value = `${compact}${suffix}`;
    expandedOutput.value = `${expanded.join(":")}${suffix}`;
    document.querySelector("#compression-final").textContent = compactOutput.value;

    function displayGroups(selector, groups, highlight) {
        const container = document.querySelector(selector);
        container.innerHTML = groups.map((group, index) => {
            const included = highlight && index >= run.start && index < run.start + run.length;
            return `<code${included ? ' class="zero-group"' : ""}>${group}</code>`;
        }).join("");
    }

    displayGroups("#expanded-groups", expanded, false);
    displayGroups("#trimmed-groups", trimmed, true);
    let explanation = run.length >= 2
        ? `A sequência destacada tem ${run.length} grupos. Em caso de empate, escolha a primeira ocorrência.`
        : "Sem dois grupos zero consecutivos, mantenha cada grupo na forma abreviada da etapa anterior.";
    if (isIpv4Mapped) explanation += " No IPv6 mapeado, os últimos 32 bits aparecem como um endereço IPv4 decimal.";
    document.querySelector("#compression-explanation").textContent = explanation;
    return true;
}

let toastTimeout;

function showToast(message) {
    clearTimeout(toastTimeout);
    toast.hidden = false;
    toast.textContent = message;
    toastTimeout = setTimeout(() => { toast.hidden = true; }, 3800);
}

async function copyText(text, title, message) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(message);
    } catch {
        const dialog = document.querySelector("#copy-dialog");
        const input = document.querySelector("#copy-value");
        document.querySelector("#copy-title").textContent = title;
        input.value = text;
        dialog.showModal();
        input.select();
    }
}

function shareConfiguration() {
    const params = new URLSearchParams();
    if (state.page === "ipv6") {
        params.set("ip", compactOutput.value);
    } else {
        params.set("rede", state.network.cidr);
        params.set("modo", state.network.mode);
        params.set("vista", state.view);
        params.set("divisoes", JSON.stringify([...state.splits]));
        if (state.notes.size) params.set("notas", JSON.stringify([...state.notes]));
    }
    const url = new URL(window.location.href);
    url.hash = `${state.page}?${params}`;
    copyText(url.href, "Compartilhar configuração", "Link copiado.");
}

function readArrayParam(params, name) {
    try {
        const value = JSON.parse(params.get(name));
        return Array.isArray(value) ? value : [];
    } catch {
        return [];
    }
}

function loadSharedNetwork(params) {
    let network;
    try {
        const { address, prefix } = splitCidr(params.get("rede"));
        const family = address.includes(":") ? 6 : 4;
        const mode = params.get("modo") === "aws" ? "aws" : "standard";
        if (!validPrefix(prefix, prefixRules(family, mode))) return;
        const value = family === 4 ? parseIpv4(address) : parseIpv6(address);
        network = calculateSubnet(value, prefix, family, mode);
    } catch {
        return;
    }

    const isPath = path => typeof path === "string" && /^[\da-f]{0,128}$/.test(path);
    state.network = network;
    state.splits = new Set(readArrayParam(params, "divisoes").filter(isPath));
    state.notes = new Map(readArrayParam(params, "notas")
        .filter(pair => Array.isArray(pair) && isPath(pair[0]) && typeof pair[1] === "string")
        .map(([path, note]) => [path, note.slice(0, MAX_NOTE_LENGTH)]));
    const view = params.get("vista");
    state.view = networkViews.some(button => button.dataset.view === view) ? view : "graph";
    setNetworkFields(formatAddress(network.base, network.family), network.prefix, network.family, network.mode);
}

function routePage() {
    const [route, query] = window.location.hash.slice(1).split("?");
    const previousPage = state.page;
    state.page = route === "ipv6" ? "ipv6" : "calculadora";
    const params = new URLSearchParams(query);

    document.querySelector("#calculator-page").hidden = state.page !== "calculadora";
    document.querySelector("#ipv6-page").hidden = state.page !== "ipv6";
    for (const link of document.querySelectorAll("[data-page]")) {
        if (link.dataset.page === state.page) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
    }

    if (state.page === "ipv6") {
        const input = params.get("ip");
        if (input && renderCompression(input)) compressionInput.value = input;
        if (!compactOutput.value) renderCompression(DEFAULT_IPV6);
    } else {
        if (params.has("rede")) loadSharedNetwork(params);
        renderNetwork();
    }

    if (previousPage !== state.page) window.scrollTo(0, 0);
}

const themeToggle = document.querySelector("#theme-toggle");

function setTheme(theme) {
    const light = theme === "light";
    document.documentElement.dataset.theme = light ? "light" : "dark";
    themeToggle.title = light ? "Ativar tema escuro" : "Ativar tema claro";
    themeToggle.setAttribute("aria-label", themeToggle.title);
    themeToggle.firstElementChild.className = `icon ${light ? "icon-moon" : "icon-sun"}`;
}

try {
    setTheme(localStorage.getItem("subnet-lab-theme"));
} catch {
    setTheme("dark");
}

themeToggle.addEventListener("click", () => {
    const theme = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    setTheme(theme);
    try {
        localStorage.setItem("subnet-lab-theme", theme);
    } catch {
        // O tema continua disponível durante a sessão mesmo com o armazenamento bloqueado.
    }
});

networkForm.addEventListener("submit", event => {
    event.preventDefault();
    submitNetwork();
});

networkForm.addEventListener("change", event => {
    const family = Number(networkForm.elements.family.value);
    if (event.target.name === "family") {
        const example = DEFAULT_NETWORKS[family];
        setNetworkFields(example.address, example.prefix, family, modeSelect.value);
        submitNetwork();
    }
    if (event.target === modeSelect) fillPrefixOptions(family, modeSelect.value, Number(prefixSelect.value));
});

for (const button of networkViews) {
    button.addEventListener("click", () => {
        state.view = button.dataset.view;
        renderVisualization();
    });
}

networkVisual.addEventListener("click", event => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const path = button.dataset.path;

    if (button.dataset.action === "split") {
        state.splits.add(path);
    } else {
        for (const splitPath of state.splits) {
            if (splitPath.startsWith(path)) state.splits.delete(splitPath);
        }
    }
    renderVisualization(path);
});

networkVisual.addEventListener("input", event => {
    const { note } = event.target.dataset;
    if (note === undefined) return;
    if (event.target.value) state.notes.set(note, event.target.value);
    else state.notes.delete(note);
});

compressionForm.addEventListener("submit", event => {
    event.preventDefault();
    renderCompression(compressionInput.value);
});

for (const button of document.querySelectorAll("[data-copy]")) {
    button.addEventListener("click", () => copyText(document.getElementById(button.dataset.copy).value, "Copiar endereço", "Endereço copiado."));
}

document.querySelector("#share-button").addEventListener("click", shareConfiguration);
window.addEventListener("hashchange", routePage);
new ResizeObserver(() => {
    const card = networkVisual.querySelector(".graph-canvas .subnet-root");
    if (state.page === "calculadora" && card && card.offsetWidth !== graphCardWidth(state.network.family)) renderVisualization();
}).observe(networkVisual);
setNetworkFields(DEFAULT_NETWORKS[4].address, DEFAULT_NETWORKS[4].prefix, 4, "standard");
routePage();
