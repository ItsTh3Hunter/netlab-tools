"use strict";

const NetworkVisualization = (() => {
    const { find, all, addressMarkup, addressRange } = Ui;
    const { text } = I18n;
    const container = find("#network-visual");
    const tabs = all("[data-view]");
    const zoomTools = find("#graph-tools");
    const finalOnly = find("#final-only");
    const minimumZoom = 0.25;
    const maximumZoom = 2;
    const diagramLimit = 384;
    const pageSize = 50;
    const pagination = find("#table-pagination");
    const previousPage = find("#previous-table-page");
    const nextPage = find("#next-table-page");
    const planTarget = find("#plan-target");
    let graph;
    let zoom = 1;
    let fitting = false;
    let tablePage = 0;
    let tableState;
    let targetPlan;

    function action(node) {
        const join = node.children.length > 0;
        if (!join && !SubnetPlan.canSplit(node)) return "";
        const description = text(join ? "Reunir sub-redes de {cidr}" : "Dividir {cidr}", { cidr: node.cidr });
        return `<button type="button" class="button subnet-action" data-path="${node.path}" data-action="${join ? "join" : "split"}" aria-label="${description}">${text(join ? "Reunir" : "Dividir")}</button>`;
    }

    function note(node) {
        return `<input type="text" class="subnet-note" data-note="${node.path}" maxlength="${SubnetPlan.noteLimit}" placeholder="${text("Adicionar nota…")}" aria-label="${text("Nota para {cidr}", { cidr: node.cidr })}">`;
    }

    function card(node, style = "") {
        const { family, base, last, firstUsable, lastUsable, mode } = node;
        const address = value => Ip.format(value, family);
        const range = (first, end) => addressRange(first, end, family);
        const usable = family === 4 || mode === "aws";
        const rows = family === 4 ? [["Faixa", range(base, last)]] : [["Início", address(base)], ["Fim", address(last)]];
        if (usable) {
            if (family === 4) rows.push(["Utilizável", range(firstUsable, lastUsable)]);
            else rows.push(["Útil de", address(firstUsable)], ["Útil até", address(lastUsable)]);
        }
        const amount = Ip.number.format(usable ? node.usable : node.total);
        const amountLabel = mode === "aws" ? "IPs úteis" : usable ? "Hosts" : "Total";
        return `<article class="subnet-card${node.path ? "" : " subnet-root"}${style ? " graph-item" : ""}"${style}>
            <div class="subnet-heading"><h3 class="ip-address">${addressMarkup(node.cidr)}</h3>${action(node)}</div>
            <dl class="subnet-details">
                ${rows.map(([label, value]) => `<div><dt>${text(label)}</dt><dd class="ip-address">${addressMarkup(value)}</dd></div>`).join("")}
                <div><dt>${text(amountLabel)}</dt><dd class="subnet-amount">${amount}</dd></div>
                ${node.demand ? `<div><dt>${text("Demanda")}</dt><dd>${Ip.number.format(BigInt(node.demand))} hosts</dd></div>` : ""}
            </dl>
            ${note(node)}
        </article>`;
    }

    function drawGraph({ root, nodes }) {
        const preferred = root.family === 4 ? 330 : 400;
        const cardWidth = Math.min(preferred, Math.max(246, container.clientWidth - 24));
        const rowGap = 22;
        const columnGap = 24;
        const padding = 12;
        let leafIndex = 0;
        let maxDepth = 0;

        function place(node) {
            maxDepth = Math.max(maxDepth, node.path.length);
            if (!node.children.length) {
                node.x = leafIndex * (cardWidth + columnGap);
                leafIndex++;
                return;
            }
            node.children.forEach(place);
            node.x = (node.children[0].x + node.children.at(-1).x) / 2;
        }
        place(root);
        const span = (leafIndex - 1) * (cardWidth + columnGap);
        const width = span + cardWidth + padding * 2;
        const center = node => node.x - span / 2;
        const cards = nodes.map(node => card(node, ` style="--left:${center(node) - cardWidth / 2}px"`)).join("");
        container.innerHTML = `<div class="graph-stage"><div class="graph-canvas" style="--graph-width:${width}px;--card-width:${cardWidth}px"><div class="graph-lines"></div>${cards}</div></div>`;
        const cardElements = [...container.querySelectorAll(".subnet-card")];
        const heights = Array(maxDepth + 1).fill(0);
        cardElements.forEach((element, index) => {
            const depth = nodes[index].path.length;
            heights[depth] = Math.max(heights[depth], element.offsetHeight);
        });
        const tops = [padding];
        for (let index = 1; index <= maxDepth; index++) tops.push(tops[index - 1] + heights[index - 1] + rowGap);
        const height = tops.at(-1) + heights.at(-1) + padding;
        cardElements.forEach((element, index) => {
            const depth = nodes[index].path.length;
            element.style.setProperty("--top", `${tops[depth]}px`);
            element.style.minHeight = `${heights[depth]}px`;
        });

        const connector = (x, y, w, h) => `<span class="graph-item graph-connector" aria-hidden="true" style="--left:${x}px;--top:${y}px;width:${w}px;height:${h}px"></span>`;
        container.querySelector(".graph-lines").innerHTML = nodes.flatMap(node => {
            if (!node.children.length) return [];
            const depth = node.path.length;
            const bottom = tops[depth] + heights[depth];
            const midpoint = bottom + rowGap / 2;
            const left = center(node.children[0]);
            const right = center(node.children.at(-1));
            return [
                connector(center(node), bottom, 1, rowGap / 2),
                connector(left, midpoint, right - left + 1, 1),
                ...node.children.map(child => connector(center(child), midpoint, 1, rowGap / 2)),
            ];
        }).join("");
        const stage = container.firstElementChild;
        graph = { width, height, rootOffset: center(root), stage, canvas: stage.firstElementChild, scale: 1 };
        applyZoom();
    }

    function applyZoom(anchor) {
        if (!graph) return;
        const before = anchor && graph.canvas.getBoundingClientRect();
        const previousScale = graph.scale;
        const scale = fitting ? Math.min(1, container.clientWidth / graph.width, 600 / graph.height) : zoom;
        graph.scale = scale;
        graph.stage.style.setProperty("--zoom", scale);
        graph.stage.style.setProperty("--stage-width", `${Math.ceil(graph.width * scale)}px`);
        graph.stage.style.height = `${Math.ceil(graph.height * scale)}px`;
        if (before) {
            const after = graph.canvas.getBoundingClientRect();
            const ratio = scale / previousScale;
            const { clientX, clientY } = anchor;
            container.scrollBy(
                after.left + (clientX - before.left) * ratio - clientX,
                after.top + (clientY - before.top) * ratio - clientY,
            );
        } else {
            container.scrollLeft = graph.stage.clientWidth / 2 + graph.rootOffset * scale - container.clientWidth / 2;
            container.scrollTop = 0;
        }
        find("#zoom-value").textContent = `${Math.max(1, Math.round(scale * 100))}%`;
        find('[data-zoom="out"]').disabled = scale <= minimumZoom;
        find('[data-zoom="in"]').disabled = scale >= maximumZoom;
        find('[data-zoom="fit"]').setAttribute("aria-pressed", String(fitting));
    }

    function changeZoom(requested, anchor) {
        const current = graph.scale;
        if ((requested <= current && current <= minimumZoom) || (requested >= current && current >= maximumZoom)) return;
        fitting = false;
        zoom = Math.min(maximumZoom, Math.max(minimumZoom, requested));
        applyZoom(anchor);
    }

    function setZoom(command) {
        if (command === "reset") {
            fitting = false;
            zoom = 1;
        } else if (!graph) {
            return;
        } else if (command === "fit") {
            fitting = true;
        } else {
            changeZoom(graph.scale + (command === "in" ? 0.15 : -0.15));
            return;
        }
        applyZoom();
    }

    container.addEventListener("wheel", event => {
        if (!graph || !event.ctrlKey) return;
        const mode = event.deltaMode;
        const unit = mode === WheelEvent.DOM_DELTA_LINE ? 16 : mode === WheelEvent.DOM_DELTA_PAGE ? container.clientHeight : 1;
        if (!event.deltaY) return;
        event.preventDefault();
        changeZoom(graph.scale * Math.exp(-event.deltaY * unit * 0.0015), event);
    }, { passive: false });

    function tree(root) {
        function branch(node) {
            return `<li>${card(node)}${node.children.length ? `<ul>${node.children.map(branch).join("")}</ul>` : ""}</li>`;
        }
        return `<ul class="tree-list">${branch(root)}</ul>`;
    }

    function table(root, nodes, filtered) {
        const showUsable = root.family === 4 || root.mode === "aws";
        const rows = nodes.map(node => {
            const { family, children, path } = node;
            const role = text(children.length ? "Pai" : "Final");
            const depth = filtered ? 0 : Math.min(path.length, 8);
            const count = Ip.number.format(showUsable ? node.usable : node.total);
            return `<tr class="${path ? "" : "table-root"}${children.length ? " table-parent" : ""}">
                <th scope="row" style="--depth:${depth}"><div class="table-label"><span class="ip-value ip-address">${addressMarkup(node.cidr)}</span><span class="block-role">${role}</span></div></th>
                <td class="ip-value ip-address">${addressMarkup(addressRange(node.base, node.last, family))}</td>
                ${showUsable ? `<td class="ip-value ip-address">${addressMarkup(addressRange(node.firstUsable, node.lastUsable, family))}</td>` : ""}
                <td class="ip-value">${count}</td><td>${node.demand ?? "—"}</td><td>${note(node)}</td><td>${action(node)}</td>
            </tr>`;
        }).join("");
        const countLabel = root.mode === "aws" ? "IPs disponíveis" : showUsable ? "Hosts" : "Total";
        return `<table class="subnet-table"><thead><tr><th scope="col">${text("Bloco")}</th><th scope="col">${text("Intervalo")}</th>
            ${showUsable ? `<th scope="col">${text("Faixa utilizável")}</th>` : ""}<th scope="col">${text(countLabel)}</th>
            <th scope="col">${text("Demanda")}</th><th scope="col">${text("Nota")}</th><th scope="col">${text("Ação")}</th></tr></thead><tbody>${rows}</tbody></table>`;
    }

    function restoreVisibleNotes(notes) {
        for (const input of container.querySelectorAll("[data-note]")) input.value = notes.get(input.dataset.note) ?? "";
    }

    function renderTablePage() {
        const { root, rows, filtered, notes } = tableState;
        const pageCount = Math.ceil(rows.length / pageSize);
        tablePage = Math.min(tablePage, pageCount - 1);
        const start = tablePage * pageSize;
        container.innerHTML = table(root, rows.slice(start, start + pageSize), filtered);
        restoreVisibleNotes(notes);
        previousPage.disabled = tablePage === 0;
        nextPage.disabled = tablePage === pageCount - 1;
        pagination.hidden = pageCount <= 1;
        find("#table-page-status").textContent = text("Página {page} de {total}", { page: tablePage + 1, total: pageCount });
    }

    for (const [button, offset] of [[previousPage, -1], [nextPage, 1]]) {
        button.addEventListener("click", () => {
            tablePage += offset;
            renderTablePage();
            container.scrollTop = 0;
        });
    }

    function render(plan, notes, requestedView, filtered, focusPath) {
        const large = plan.nodes.length > diagramLimit;
        const view = large ? "table" : requestedView;
        const previousAction = focusPath === undefined ? null : container.querySelector(`[data-path="${focusPath}"]`);
        const previousLeft = container.hasAttribute("data-single") ? undefined : previousAction?.getBoundingClientRect().left;
        const previousTop = container.scrollTop;
        for (const tab of tabs) {
            tab.disabled = large && tab.dataset.view !== "table";
            tab.setAttribute("aria-pressed", String(tab.dataset.view === view));
        }
        const limitMessage = find("#diagram-limit");
        limitMessage.hidden = !large;
        if (large) limitMessage.textContent = text("A tabela paginada mostra o plano completo. Gráfico e árvore estão disponíveis para planos com até {limit} blocos, incluindo os pais.", { limit: diagramLimit });
        container.dataset.view = view;
        const single = view === "graph" && plan.nodes.length === 1;
        container.toggleAttribute("data-single", single);
        zoomTools.hidden = view !== "graph" || single;
        find("#visual-help").textContent = text(zoomTools.hidden
            ? "Divida um bloco para explorar suas sub-redes."
            : "Use Ctrl + rolagem sobre o gráfico para ajustar o zoom.");
        finalOnly.closest("label").hidden = view !== "table";
        finalOnly.checked = filtered;

        graph = null;
        if (single) {
            setZoom("reset");
            container.innerHTML = card(plan.root);
        } else if (view === "graph") drawGraph(plan);
        if (view === "tree") container.innerHTML = tree(plan.root);
        if (view === "table") {
            if (tableState?.root.cidr !== plan.root.cidr || tableState?.root.mode !== plan.root.mode || tableState?.filtered !== filtered) tablePage = 0;
            const rows = filtered ? plan.leaves : plan.nodes;
            if (focusPath !== undefined) {
                const index = rows.findIndex(node => node.path.startsWith(focusPath));
                if (index >= 0) tablePage = Math.floor(index / pageSize);
            }
            tableState = { root: plan.root, rows, filtered, notes };
            renderTablePage();
        } else {
            pagination.hidden = true;
            restoreVisibleNotes(notes);
        }
        if (targetPlan !== plan) {
            const selection = planTarget.value;
            planTarget.replaceChildren(...plan.leaves.map(node => new Option(node.cidr, node.path)));
            if (plan.leaves.some(node => node.path === selection)) planTarget.value = selection;
            targetPlan = plan;
        }

        if (focusPath === undefined) container.scrollTop = 0;
        else {
            container.scrollTop = previousTop;
            const button = container.querySelector(`[data-path="${focusPath}"]`);
            if (view === "graph" && button && previousLeft !== undefined) {
                container.scrollLeft += button.getBoundingClientRect().left - previousLeft;
            }
            const fallback = container.querySelector(`[data-note^="${focusPath}"]`);
            (button ?? fallback ?? container).focus({ preventScroll: true });
        }
        const count = plan.leaves.length;
        find("#subnet-count").textContent = text(count === 1 ? "1 bloco final" : "{count} blocos finais", { count });
        find("#table-help").hidden = view !== "table" || filtered;
    }

    function clear() {
        graph = null;
        tableState = null;
        targetPlan = null;
        pagination.hidden = true;
        container.replaceChildren();
        find("#subnet-count").textContent = "";
        planTarget.replaceChildren();
    }

    return { render, clear, setZoom };
})();
