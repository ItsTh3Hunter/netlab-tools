"use strict";

const NetworkComparison = (() => {
    function intersection(first, second) {
        if (first.family !== second.family || first.last < second.base || second.last < first.base) return null;
        const base = first.base > second.base ? first.base : second.base;
        const last = first.last < second.last ? first.last : second.last;
        return { base, last, size: last - base + 1n };
    }

    function connect(getNetwork) {
        const form = Ui.find("#overlap-form");
        const input = Ui.find("#overlap-address");
        const result = Ui.find("#overlap-result");

        function clear() {
            input.removeAttribute("aria-invalid");
            result.classList.remove("form-error");
            I18n.write(result);
        }

        input.addEventListener("input", clear);
        form.addEventListener("submit", event => {
            event.preventDefault();
            const primary = getNetwork();
            if (!primary) return;
            clear();
            try {
                const other = Ip.parseNetwork(input.value);
                const overlap = intersection(primary, other);
                if (overlap) {
                    const { base, last, size } = overlap;
                    I18n.write(result, "Sobreposição de {size} {unit}, de {first} a {last}.", {
                        size, unit: size === 1n ? "endereço" : "endereços",
                        first: Ip.format(base, primary.family), last: Ip.format(last, primary.family),
                    });
                } else {
                    I18n.write(result, "{first} e {second} não se sobrepõem.", { first: primary.cidr, second: other.cidr });
                }
            } catch (error) {
                input.setAttribute("aria-invalid", "true");
                result.classList.add("form-error");
                I18n.write(result, error);
                input.focus();
            }
        });
        return { input, clear, reset: () => form.reset() };
    }

    return { intersection, connect };
})();
