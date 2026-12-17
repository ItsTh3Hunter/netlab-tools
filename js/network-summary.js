"use strict";

const NetworkSummary = (() => {
    const { find, icon, addressMarkup, addressRange } = Ui;
    const { text } = I18n;
    const count = value => Ip.number.format(value);

    function facts(network) {
        const { family, prefix, mode, base, last, total, usable, mask, wildcard, broadcast, address } = network;
        const items = [["Total de endereços", count(total), "layers"]];
        if (family === 4 || mode === "aws") {
            items.push([mode === "aws" ? "IPs disponíveis" : "Hosts utilizáveis", count(usable), "host"]);
        }
        if (family === 4) {
            items.push(
                ["Máscara de rede", Ip.format(mask, family), "prefix", true],
                ["Wildcard", Ip.format(wildcard, family), "prefix", true],
                [mode === "aws" ? "Último IP (reservado)" : "Broadcast",
                    mode === "aws" ? Ip.format(last, family) : broadcast === null ? "—" : Ip.format(broadcast, family), "broadcast", true],
            );
        } else {
            items.push(
                ["Prefixo CIDR", `/${prefix}`, "prefix"],
                ["Primeiro endereço", Ip.format(base, family), "network", true],
                ["Último endereço", Ip.format(last, family), "broadcast", true],
            );
        }
        items.push(["Tipo do IP informado", Ip.addressType(address, family), "host"]);
        return items.map(([label, value, symbol, address]) => [text(label), value, symbol, address]);
    }

    function range(network) {
        const usable = network.family === 4 || network.mode === "aws";
        return {
            label: text(usable ? "Faixa utilizável" : "Intervalo do bloco"),
            value: addressRange(usable ? network.firstUsable : network.base, usable ? network.lastUsable : network.last, network.family),
        };
    }

    function binary(value, network) {
        const width = Ip.bits[network.family];
        const groupSize = network.family === 4 ? 8 : 16;
        const bits = value.toString(2).padStart(width, "0");
        const groups = [];
        for (let index = 0; index < width; index += groupSize) {
            const group = bits.slice(index, index + groupSize);
            const boundary = Math.max(0, Math.min(groupSize, network.prefix - index));
            groups.push(`<span class="binary-group"><span class="network-bits">${group.slice(0, boundary)}</span><span class="host-bits">${group.slice(boundary)}</span></span>`);
        }
        return groups.join("");
    }

    function render(network) {
        const primary = range(network);
        find("#network-hero").innerHTML = `
            <div class="hero-main">
                <div><h2>${text("Rede calculada")}</h2><p class="hero-cidr ip-address">${addressMarkup(network.cidr)}</p></div>
                <button type="button" class="button button-outline" data-output="cidr">${icon("copy")} ${text("Copiar CIDR")}</button>
            </div>
            <div class="hero-range"><span>${primary.label}</span><code class="ip-address">${addressMarkup(primary.value)}</code></div>`;
        find("#network-summary").innerHTML = facts(network).map(([label, value, symbol, address]) => `
            <div class="surface summary-card${address && network.family === 6 ? " summary-address" : ""}">
                <span class="metric-icon" aria-hidden="true">${icon(symbol)}</span>
                <dl><dt>${label}</dt><dd class="${address ? "ip-address " : ""}${value.length > 18 ? "long-value" : ""}">${address ? addressMarkup(value) : value}</dd></dl>
            </div>`).join("");

        find("#network-binary-label").textContent = text(network.mode === "aws" ? "Binário e endereços reservados na AWS" : "Binário e detalhes da rede");
        find("#network-binary").innerHTML = `
            <p><span class="network-bits">${text("Bits de rede")}</span> · <span class="host-bits">${text("Bits variáveis")}</span></p>
            <dl>
                <div><dt>${text("IP informado")}</dt><dd><code class="binary-groups">${binary(network.address, network)}</code></dd></div>
                <div><dt>${text("Máscara do prefixo")}</dt><dd><code class="binary-groups">${binary(network.mask, network)}</code></dd></div>
            </dl>
            ${network.mode === "aws" ? `<h3>${text("Endereços reservados na AWS")}</h3>
                <dl class="reservation-list">${Ip.reservations(network).map(([address, label]) => `
                    <div><dt><code class="ip-address">${addressMarkup(Ip.format(address, network.family))}</code></dt><dd>${label}</dd></div>
                `).join("")}</dl>` : ""}`;

        find("#previous-network").disabled = network.base === 0n;
        find("#next-network").disabled = network.last === Ip.total(network.family, 0) - 1n;
    }

    function summaryText(network) {
        const { label, value } = range(network);
        const lines = [
            `${text("Rede")} ${network.cidr}`,
            `IPv${network.family} · ${text(network.mode === "aws" ? "AWS VPC" : "Padrão")}`,
            `${text("IP informado")} — ${Ip.format(network.address, network.family)}`,
            `${label} — ${value}`,
            ...facts(network).map(([name, fact]) => `${name} — ${fact}`),
        ];
        if (network.mode === "aws") {
            lines.push(text("Endereços reservados na AWS"));
            for (const [address, role] of Ip.reservations(network)) lines.push(`${Ip.format(address, network.family)} — ${role}`);
        }
        return lines.join("\n");
    }

    function exportLeaves(format, network, leaves, notes) {
        const usable = network.family === 4 || network.mode === "aws";
        const columns = ["Bloco final", "Primeiro IP", "Último IP", "Total"];
        if (usable) columns.push("Primeiro utilizável", "Último utilizável", "IPs disponíveis");
        columns.push("Demanda de hosts", "Nota");
        const headers = columns.map(label => text(label));
        const rows = leaves.map(node => {
            const ip = value => Ip.format(value, node.family);
            const values = [node.cidr, ip(node.base), ip(node.last), String(node.total)];
            if (usable) values.push(ip(node.firstUsable), ip(node.lastUsable), String(node.usable));
            values.push(node.demand ?? "", notes.get(node.path) ?? "");
            return values;
        });
        const name = `subnet-lab-${network.cidr.replace(/[^\da-z.-]/gi, "-")}`;
        if (format === "csv") {
            const csvCell = value => {
                const safe = /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
                return `"${safe.replaceAll('"', '""')}"`;
            };
            const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
            Ui.download(`${name}.csv`, "\uFEFF" + csv + "\r\n", "text/csv;charset=utf-8");
        } else {
            const markdownCell = value => Ui.escape(value).replace(/[\\`*_~|\[\]]/g, "\\$&").replace(/\r?\n/g, " ");
            const row = cells => `| ${cells.map(markdownCell).join(" | ")} |`;
            const markdown = [row(headers), row(headers.map(() => "---")), ...rows.map(row)].join("\n");
            Ui.download(`${name}.md`, markdown + "\n", "text/markdown;charset=utf-8");
        }
    }

    return { render, summaryText, exportLeaves };
})();
