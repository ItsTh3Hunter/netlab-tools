"use strict";

const Ui = (() => {
    const find = selector => document.querySelector(selector);
    const all = selector => [...document.querySelectorAll(selector)];
    const escape = value => String(value).replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
    const icon = name => `<svg class="icon" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
    const addressMarkup = value => escape(value).replace(/:+/g, colons => `${colons}<wbr>`);
    const addressRange = (first, last, family) => `${Ip.format(first, family)} – ${Ip.format(last, family)}`;
    let toastTimer;

    function setError(element, fields, field, message = "", focus = false) {
        for (const input of fields) input.removeAttribute("aria-invalid");
        element.textContent = message;
        element.hidden = !message;
        if (field) field.setAttribute("aria-invalid", "true");
        if (focus) field?.focus();
    }

    function toast(message) {
        const element = find("#toast");
        clearTimeout(toastTimer);
        element.textContent = message;
        element.hidden = false;
        toastTimer = setTimeout(() => { element.hidden = true; }, 4000);
    }

    async function copy(text, title, message = "Copiado.") {
        try {
            await navigator.clipboard.writeText(text);
            toast(message);
        } catch {
            const dialog = find("#copy-dialog");
            const input = find("#copy-value");
            find("#copy-title").textContent = title;
            input.value = text;
            if (!dialog.open) dialog.showModal();
            input.select();
        }
    }

    function download(name, text, type) {
        const url = URL.createObjectURL(new Blob([text], { type }));
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function readStorage(key) {
        try {
            return JSON.parse(localStorage.getItem(key));
        } catch {
            return null;
        }
    }

    function readParamArray(params, key) {
        try {
            const data = JSON.parse(params.get(key));
            return Array.isArray(data) ? data : [];
        } catch {
            return [];
        }
    }

    return { find, all, escape, icon, addressMarkup, addressRange, setError, toast, copy, download, readStorage, readParamArray };
})();
