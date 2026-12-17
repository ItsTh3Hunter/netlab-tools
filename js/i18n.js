"use strict";

const I18n = (() => {
    const storageKey = "subnet-lab-language";
    const formats = Object.fromEntries(["pt-BR", "en-US"].map(locale => [locale, new Intl.NumberFormat(locale)]));
    const staticText = [];
    const liveText = new Map();
    let locale = "pt-BR";

    function text(source, values) {
        if (typeof source === "function") return source();
        if (source instanceof Error) return source.localized?.() ?? source.message;
        const template = locale === "en-US" && Object.hasOwn(English, source) ? English[source] : source;
        return values ? template.replace(/\{(\w+)\}/g, (token, key) => {
            if (!Object.hasOwn(values, key)) return token;
            const value = values[key];
            return typeof value === "number" || typeof value === "bigint" ? formats[locale].format(value) : text(value);
        }) : template;
    }

    function error(source, values) {
        const localized = () => text(source, values);
        return Object.assign(new Error(localized()), { localized });
    }

    function write(element, source = "", values) {
        if (source) liveText.set(element, () => text(source, values));
        else liveText.delete(element);
        element.textContent = text(source, values);
    }

    function collect() {
        // Capture the original page before widgets render or user data enters the DOM.
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            const element = node;
            const value = node.nodeValue;
            const label = value.trim();
            if (Object.hasOwn(English, label) && !node.parentElement.closest("[data-i18n-html]")) {
                staticText.push(() => { element.nodeValue = value.replace(label, text(label)); });
            }
        }
        for (const element of document.querySelectorAll("[aria-label], [title], meta[name=description]")) {
            for (const attribute of ["aria-label", "title", "content"]) {
                const source = element.getAttribute(attribute);
                if (source && Object.hasOwn(English, source)) {
                    staticText.push(() => element.setAttribute(attribute, text(source)));
                }
            }
        }
        for (const element of document.querySelectorAll("[data-i18n-html]")) {
            const portuguese = element.innerHTML;
            const english = EnglishMarkup[element.dataset.i18nHtml];
            staticText.push(() => { element.innerHTML = locale === "en-US" ? english ?? portuguese : portuguese; });
        }
    }

    function apply() {
        document.documentElement.lang = locale;
        document.title = text("Subnet Lab · Calculadora de sub-redes");
        for (const update of staticText) update();
        for (const [element, update] of liveText) {
            if (element.isConnected) element.textContent = update();
            else liveText.delete(element);
        }
        for (const button of document.querySelectorAll("[data-language]")) {
            button.setAttribute("aria-pressed", String(button.dataset.language === locale));
        }
    }

    function start() {
        collect();
        try {
            const stored = localStorage.getItem(storageKey);
            if (Object.hasOwn(formats, stored)) locale = stored;
        } catch { /* Language selection works for the session. */ }
        apply();
    }

    function select(next) {
        if (!Object.hasOwn(formats, next) || locale === next) return false;
        locale = next;
        try { localStorage.setItem(storageKey, next); } catch { /* Language selection works for the session. */ }
        apply();
        return true;
    }

    return { text, error, write, start, select, number: { format: value => formats[locale].format(value) } };
})();
