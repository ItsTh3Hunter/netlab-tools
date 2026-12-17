"use strict";

const Compression = (() => {
    const { find, all } = Ui;
    const form = find("#compression-form");
    const input = find("#ipv6-address");
    const error = find("#compression-error");
    const pending = find("#compression-pending");
    const results = find("#compression-results");
    const guide = find("#compression-guide");
    const compactOutput = find("#compact-address");
    const expandedOutput = find("#expanded-address");
    const copyButtons = all("[data-copy]");
    let ready = false;

    function setReady(value) {
        ready = value;
        results.hidden = !value;
        guide.hidden = !value;
        for (const button of copyButtons) button.disabled = !value;
        if (!value) {
            compactOutput.value = "";
            expandedOutput.value = "";
            find("#expanded-groups").replaceChildren();
            find("#trimmed-groups").replaceChildren();
            find("#compression-final").textContent = "";
            find("#compression-explanation").textContent = "";
        }
        document.dispatchEvent(new Event("resultchange"));
    }

    function render(focus = false) {
        pending.hidden = true;
        Ui.setError(error, [input]);
        let parsed;
        let details;
        try {
            parsed = Ip.splitCidr(input.value);
            if (parsed.prefix !== null && !Ip.validPrefix(parsed.prefix, Ip.rules(6, "standard"))) {
                throw I18n.error("O prefixo IPv6 deve estar entre /0 e /128.");
            }
            details = Ip.ipv6Details(Ip.parseAddress(parsed.address, 6));
        } catch (exception) {
            setReady(false);
            Ui.setError(error, [input], input, exception, focus);
            return;
        }

        const { expanded, trimmed, run, isIpv4Mapped, compact } = details;
        const suffix = parsed.prefix === null ? "" : `/${parsed.prefix}`;
        compactOutput.value = compact + suffix;
        compactOutput.innerHTML = Ui.addressMarkup(compactOutput.value);
        expandedOutput.value = expanded.join(":") + suffix;
        expandedOutput.innerHTML = Ui.addressMarkup(expandedOutput.value);
        find("#compression-final").innerHTML = Ui.addressMarkup(compactOutput.value);

        function displayGroups(selector, groups, highlight) {
            find(selector).innerHTML = groups.map((group, index) => {
                const included = highlight && index >= run.start && index < run.start + run.length;
                return `<code${included ? ' class="zero-group"' : ""}>${group}</code>`;
            }).join("");
        }

        displayGroups("#expanded-groups", expanded, false);
        displayGroups("#trimmed-groups", trimmed, true);
        const explanation = run.length >= 2
            ? I18n.text("A sequência destacada tem {length} grupos. Em caso de empate, escolha a primeira ocorrência.", { length: run.length })
            : I18n.text("Sem dois grupos zero consecutivos, mantenha cada grupo na forma abreviada da etapa anterior.");
        const extra = isIpv4Mapped ? " " + I18n.text("No IPv6 mapeado, os últimos 32 bits aparecem como um endereço IPv4 decimal.") : "";
        find("#compression-explanation").textContent = explanation + extra;
        setReady(true);
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        render(true);
    });
    input.addEventListener("input", () => {
        Ui.setError(error, [input]);
        setReady(false);
        pending.hidden = false;
    });
    for (const button of copyButtons) button.addEventListener("click", () => {
        if (ready) Ui.copy(document.getElementById(button.dataset.copy).value, "Copiar endereço", "Endereço copiado.");
    });

    function restoreLink(value) {
        input.value = value;
        render();
    }

    return { start: render, ready: () => ready, value: () => ready ? compactOutput.value : "", restoreLink, localize: () => { if (ready) render(); } };
})();
