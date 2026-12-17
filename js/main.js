"use strict";

(() => {
    const { find, all } = Ui;
    const { text, write } = I18n;
    const shareButton = find("#share-button");
    const shareDialog = find("#share-dialog");
    const shareNotes = find("#share-notes");
    const shareUrl = find("#share-url");
    const shareStatus = find("#share-status");
    const themeToggle = find("#theme-toggle");
    const pages = {
        calculadora: "#calculator-page",
        planejamento: "#planning-page",
        ipv6: "#ipv6-page",
        aprendizado: "#learning-page",
    };
    let page = "calculadora";

    function updateShareButton() {
        const ready = page === "ipv6" ? Compression.ready() : page !== "aprendizado" && Calculator.ready();
        shareButton.hidden = page === "aprendizado";
        shareButton.disabled = !ready;
        shareButton.title = text(ready ? "Compartilhar configuração" : "Calcule um resultado válido para compartilhar.");
        if (shareDialog.open) {
            if (ready) updateShareDialog();
            else shareDialog.close();
        }
    }

    function shareLink(includeNotes = false) {
        const params = new URLSearchParams();
        if (page === "ipv6") {
            if (!Compression.ready()) return "";
            params.set("ip", Compression.value());
        } else if (!Calculator.share(params, includeNotes)) return "";

        const url = new URL(window.location.href);
        url.hash = `${page}?${params}`;
        return url.href;
    }

    function updateShareDialog() {
        const network = page !== "ipv6";
        shareNotes.closest("label").hidden = !network;
        find("#share-help").textContent = text(network
            ? "O link contém a configuração calculada e as subdivisões. Quem abrir o link vê as notas se você as incluir."
            : "O link abre o endereço IPv6 que você compactou.");
        shareUrl.value = shareLink(shareNotes.checked);
        write(shareStatus);
    }

    function route() {
        const [path, query] = window.location.hash.slice(1).split("?");
        const next = Object.hasOwn(pages, path) ? path : "calculadora";
        const changed = next !== page;
        page = next;
        const params = new URLSearchParams(query);
        for (const [name, selector] of Object.entries(pages)) find(selector).hidden = page !== name;
        const planner = page === "planejamento";
        const workspace = find("#workspace-toolbar");
        if (planner || page === "calculadora") {
            find(planner ? "#planning-results" : "#network-results").before(workspace);
        }
        for (const link of all("[data-page]")) {
            if (link.dataset.page === page) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        }
        if (page === "ipv6" && params.has("ip")) Compression.restoreLink(params.get("ip"));
        const imported = (planner || page === "calculadora") && params.has("rede") && Calculator.restoreLink(params);
        if (imported) {
            // O plano importado passa a ser salvo como a configuração local.
            history.replaceState(history.state, "", `#${page}`);
        }
        if (planner && !imported) Calculator.showPlanning();
        if (changed) window.scrollTo(0, 0);
        updateShareButton();
    }

    function theme(value) {
        const light = value === "light";
        document.documentElement.dataset.theme = light ? "light" : "dark";
        themeToggle.title = text(light ? "Ativar tema escuro" : "Ativar tema claro");
        themeToggle.setAttribute("aria-label", themeToggle.title);
        themeToggle.innerHTML = Ui.icon(light ? "moon" : "sun");
    }

    I18n.start();
    try {
        theme(localStorage.getItem("subnet-lab-theme"));
    } catch {
        theme("dark");
    }
    themeToggle.addEventListener("click", () => {
        const value = document.documentElement.dataset.theme === "light" ? "dark" : "light";
        theme(value);
        try { localStorage.setItem("subnet-lab-theme", value); } catch { /* O tema funciona na sessão. */ }
    });
    for (const button of all("[data-language]")) {
        button.addEventListener("click", () => {
            if (!I18n.select(button.dataset.language)) return;
            find("#toast").hidden = true;
            theme(document.documentElement.dataset.theme);
            Calculator.localize();
            Compression.localize();
            updateShareButton();
        });
    }
    shareButton.addEventListener("click", () => {
        shareNotes.checked = false;
        updateShareDialog();
        if (shareUrl.value) shareDialog.showModal();
    });
    shareNotes.addEventListener("change", updateShareDialog);
    shareUrl.addEventListener("focus", () => shareUrl.select());
    find("#copy-share-link").addEventListener("click", async () => {
        const url = shareUrl.value;
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            if (shareDialog.open && shareUrl.value === url) write(shareStatus, "Link copiado.");
        } catch {
            if (shareDialog.open && shareUrl.value === url) {
                write(shareStatus, "O link está selecionado para cópia manual.");
                shareUrl.focus();
                shareUrl.select();
            }
        }
    });
    document.addEventListener("resultchange", updateShareButton);
    window.addEventListener("hashchange", route);
    Calculator.start();
    Compression.start();
    route();
})();
