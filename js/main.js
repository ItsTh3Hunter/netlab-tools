"use strict";

(() => {
    const { find, all } = Ui;
    const shareButton = find("#share-button");
    const shareDialog = find("#share-dialog");
    const themeToggle = find("#theme-toggle");
    let page = "calculadora";

    function updateShareButton() {
        const ready = page === "ipv6" ? Compression.ready() : Calculator.ready();
        shareButton.disabled = !ready;
        shareButton.title = ready ? "Compartilhar configuração" : "Calcule um resultado válido para compartilhar.";
    }

    function shareLink(includeNotes = false) {
        const params = new URLSearchParams();
        if (page === "ipv6") {
            if (!Compression.ready()) return;
            params.set("ip", Compression.value());
        } else if (!Calculator.share(params, includeNotes)) return;

        const url = new URL(window.location.href);
        url.hash = `${page}?${params}`;
        Ui.copy(url.href, "Compartilhar configuração", "Link copiado.");
    }

    function route() {
        const [path, query] = window.location.hash.slice(1).split("?");
        const next = path === "ipv6" ? "ipv6" : "calculadora";
        const changed = next !== page;
        page = next;
        const params = new URLSearchParams(query);
        find("#calculator-page").hidden = page !== "calculadora";
        find("#ipv6-page").hidden = page !== "ipv6";
        for (const link of all("[data-page]")) {
            if (link.dataset.page === page) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        }
        if (page === "ipv6" && params.has("ip")) Compression.restoreLink(params.get("ip"));
        if (page === "calculadora" && params.has("rede") && Calculator.restoreLink(params)) {
            // O plano importado passa a ser salvo como a configuração local.
            history.replaceState(history.state, "", "#calculadora");
        }
        if (changed) window.scrollTo(0, 0);
        updateShareButton();
    }

    function theme(value) {
        const light = value === "light";
        document.documentElement.dataset.theme = light ? "light" : "dark";
        themeToggle.title = light ? "Ativar tema escuro" : "Ativar tema claro";
        themeToggle.setAttribute("aria-label", themeToggle.title);
        themeToggle.innerHTML = Ui.icon(light ? "moon" : "sun");
    }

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
    shareButton.addEventListener("click", () => {
        if (page === "ipv6") {
            shareLink();
        } else if (Calculator.ready()) {
            find("#share-notes").checked = false;
            shareDialog.showModal();
        }
    });
    find("#copy-share-link").addEventListener("click", event => {
        event.preventDefault();
        shareDialog.close();
        shareLink(find("#share-notes").checked);
    });
    document.addEventListener("resultchange", updateShareButton);
    window.addEventListener("hashchange", route);
    Calculator.start();
    Compression.start();
    route();
})();
