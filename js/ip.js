"use strict";

const Ip = (() => {
    const bits = { 4: 32, 6: 128 };
    const examples = { 4: { address: "192.168.1.0", prefix: 24 }, 6: { address: "2001:db8::", prefix: 64 } };
    const awsRules = { 4: { minimum: 16, maximum: 28, step: 1 }, 6: { minimum: 44, maximum: 64, step: 4 } };
    const { number, text, error } = I18n;

    function parseIpv4(address) {
        const octets = address.split(".");
        if (octets.length !== 4 || octets.some(octet => octet === "")) {
            throw error("O IPv4 precisa de quatro octetos preenchidos, separados por pontos.");
        }
        for (const [index, octet] of octets.entries()) {
            const position = index + 1;
            if (!/^\d+$/.test(octet)) throw error("O octeto {position} precisa conter apenas dígitos decimais.", { position });
            if (octet.length > 1 && octet.startsWith("0")) throw error("O octeto {position} tem zeros à esquerda. Use {value}.", { position, value: octet.replace(/^0+(?=\d)/, "") });
            if (Number(octet) > 255) throw error("O octeto {position} está fora do intervalo de 0 a 255.", { position });
        }
        return octets.reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
    }

    function parseIpv6(address) {
        if (address.includes("%")) throw error("Identificadores de zona IPv6, como %eth0, não são suportados. Remova a zona para calcular o endereço.");
        let hexAddress = address;
        if (address.includes(".")) {
            const tailStart = address.lastIndexOf(":");
            if (tailStart < 0) throw error("Para usar um IPv4 neste campo, selecione IPv4 ou informe a forma IPv6 mapeada, como ::ffff:192.0.2.1.");
            let ipv4;
            try {
                ipv4 = parseIpv4(address.slice(tailStart + 1));
            } catch (reason) {
                throw error("A parte IPv4 do endereço IPv6 é inválida. {reason}", { reason });
            }
            hexAddress = `${address.slice(0, tailStart + 1)}${(ipv4 >> 16n).toString(16)}:${(ipv4 & 0xffffn).toString(16)}`;
        }

        const parts = hexAddress.split("::");
        if (parts.length > 2 || hexAddress.includes(":::")) throw error("Use :: uma única vez para abreviar os grupos zero.");
        const compressed = parts.length === 2;
        const left = parts[0] ? parts[0].split(":") : [];
        const right = parts[1] ? parts[1].split(":") : [];
        if ([...left, ...right].some(group => !/^[\da-f]{1,4}$/i.test(group))) {
            throw error("Cada grupo IPv6 precisa de 1 a 4 dígitos hexadecimais, de 0 a 9 ou de A a F.");
        }
        const missing = 8 - left.length - right.length;
        if (compressed ? missing < 1 : missing !== 0) {
            throw error(compressed ? "O :: precisa substituir pelo menos um dos oito grupos IPv6." : "Sem ::, informe os oito grupos do endereço IPv6.");
        }
        return [...left, ...Array(missing).fill("0"), ...right].reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n);
    }

    function formatIpv4(address) {
        return [24n, 16n, 8n, 0n].map(shift => String((address >> shift) & 255n)).join(".");
    }

    function ipv6Details(address) {
        const expanded = address.toString(16).padStart(32, "0").match(/.{4}/g);
        const trimmed = expanded.map(group => Number.parseInt(group, 16).toString(16));
        let start = -1;
        let length = 1;
        let runLength = 0;
        for (const [index, group] of trimmed.entries()) {
            runLength = group === "0" ? runLength + 1 : 0;
            if (runLength > length) {
                start = index - runLength + 1;
                length = runLength;
            }
        }
        const run = { start, length: start === -1 ? 0 : length };
        const isIpv4Mapped = address >> 32n === 0xffffn;
        const compact = run.length
            ? `${trimmed.slice(0, start).join(":")}::${trimmed.slice(start + length).join(":")}`
            : trimmed.join(":");
        return { expanded, trimmed, run, isIpv4Mapped, compact: isIpv4Mapped ? `::ffff:${formatIpv4(address & 0xffffffffn)}` : compact };
    }

    function format(address, family) {
        return family === 4 ? formatIpv4(address) : ipv6Details(address).compact;
    }

    function splitCidr(input) {
        const [address, prefix, extra] = input.trim().split("/").map(part => part.trim());
        if (!address) throw error("Informe um endereço IP.");
        if (extra !== undefined) throw error("Use uma única barra para separar o endereço do prefixo CIDR.");
        if (prefix !== undefined && !/^\d{1,3}$/.test(prefix)) throw error("Escreva um prefixo CIDR numérico depois da barra, como /24.");
        return { address, prefix: prefix === undefined ? null : Number(prefix) };
    }

    function rules(family, mode) {
        return mode === "aws" ? awsRules[family] : { minimum: 0, maximum: bits[family], step: 1 };
    }

    function validPrefix(prefix, { minimum, maximum, step }) {
        return Number.isInteger(prefix) && prefix >= minimum && prefix <= maximum && (prefix - minimum) % step === 0;
    }

    function prefixError(family, mode) {
        const { minimum, maximum, step } = rules(family, mode);
        const source = step > 1
            ? "No modo {mode}, o prefixo IPv{family} vai de /{minimum} a /{maximum}, em passos de {step} bits."
            : "No modo {mode}, o prefixo IPv{family} vai de /{minimum} a /{maximum}.";
        return error(source, { family, minimum, maximum, step, mode: mode === "aws" ? "AWS VPC" : "Padrão" });
    }

    function total(family, prefix) {
        return 1n << BigInt(bits[family] - prefix);
    }

    function calculate(address, prefix, family, mode = "standard") {
        const size = total(family, prefix);
        const base = (address / size) * size;
        const last = base + size - 1n;
        const aws = mode === "aws";
        const reservesIpv4Endpoints = family === 4 && prefix <= 30;
        const firstUsable = base + (aws ? 4n : reservesIpv4Endpoints ? 1n : 0n);
        const lastUsable = last - (aws || reservesIpv4Endpoints ? 1n : 0n);
        return {
            address, prefix, family, mode, total: size, base, last, firstUsable, lastUsable,
            usable: lastUsable - firstUsable + 1n,
            broadcast: reservesIpv4Endpoints && !aws ? last : null,
            mask: total(family, 0) - size, wildcard: size - 1n,
            cidr: `${format(base, family)}/${prefix}`,
        };
    }

    function parseAddress(address, family) {
        return family === 4 ? parseIpv4(address) : parseIpv6(address);
    }

    function parseNetwork(input, mode = "standard") {
        const { address, prefix } = splitCidr(input);
        const family = address.includes(":") ? 6 : 4;
        const value = parseAddress(address, family);
        if (prefix === null) throw error("Informe o prefixo CIDR junto do IP, como /24 ou /64.");
        if (!validPrefix(prefix, rules(family, mode))) throw prefixError(family, mode);
        return calculate(value, prefix, family, mode);
    }

    const ranges = {
        4: [
            ["0.0.0.0/32", "Não especificado"], ["255.255.255.255/32", "Broadcast limitado"],
            ["10.0.0.0/8", "Privado"], ["172.16.0.0/12", "Privado"], ["192.168.0.0/16", "Privado"],
            ["127.0.0.0/8", "Loopback"], ["169.254.0.0/16", "Link-local"], ["100.64.0.0/10", "Compartilhado (CGNAT)"],
            ["192.0.2.0/24", "Documentação"], ["198.51.100.0/24", "Documentação"], ["203.0.113.0/24", "Documentação"],
            ["224.0.0.0/4", "Multicast"], ["240.0.0.0/4", "Reservado"], ["0.0.0.0/8", "Esta rede"],
        ],
        6: [
            ["::/128", "Não especificado"], ["::1/128", "Loopback"], ["::ffff:0:0/96", "IPv4 mapeado"],
            ["fc00::/7", "Local único (ULA)"], ["fe80::/10", "Link-local"], ["2001:db8::/32", "Documentação"],
            ["3fff::/20", "Documentação"], ["ff00::/8", "Multicast"], ["2000::/3", "Unicast global"],
        ],
    };
    const classifications = Object.fromEntries(Object.entries(ranges).map(([family, entries]) => [
        family, entries.map(([cidr, label]) => ({ ...parseNetwork(cidr), label })),
    ]));

    function addressType(value, family) {
        return text(classifications[family].find(({ base, last }) => value >= base && value <= last)?.label ?? "Outro");
    }

    function reservations(network) {
        const { base, last, family } = network;
        return [
            [base, family === 4 ? "Endereço da rede" : "Primeiro endereço do bloco"],
            [base + 1n, "Roteador da VPC"],
            [base + 2n, family === 4 ? "Reserva de DNS da AWS" : "Reserva da AWS"],
            [base + 3n, family === 4 ? "Uso futuro da AWS" : "Reserva da AWS"],
            [last, "Último endereço reservado pela AWS"],
        ].map(([address, label]) => [address, text(label)]);
    }

    return { bits, examples, number, parseAddress, parseNetwork, splitCidr, ipv6Details, format, rules, validPrefix, prefixError, total, calculate, addressType, reservations };
})();
