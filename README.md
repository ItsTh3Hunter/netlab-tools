# Subnet Lab

Aplicação web didática para calcular endereços IPv4 e IPv6, visualizar blocos e aprender a compactar endereços IPv6.

## Como abrir

Abra `index.html` em um navegador atual. A aplicação usa HTML, CSS e JavaScript e funciona localmente, sem instalar dependências. Para compartilhar um link que outras pessoas possam abrir, hospede a pasta em um servidor estático e use **Compartilhar** nessa versão.

## Calculadora

1. Escolha **IPv4** ou **IPv6**.
2. Digite um endereço e selecione o prefixo. Você também pode colar um bloco CIDR, como `192.168.1.23/24`.
3. Selecione **Padrão** ou **AWS VPC** e clique em **Calcular rede**.
4. Explore o resultado em **Gráfico**, **Árvore** ou **Tabela**. Use **Dividir** para criar blocos menores e **Reunir** para voltar ao bloco pai. As notas acompanham o bloco entre as visualizações.

O bloco IPv4 `192.168.1.0/24` contém 256 endereços, dos quais 254 são utilizáveis no modo padrão. No modo AWS VPC, o mesmo bloco tem 251 IPs disponíveis considerando a reserva padrão. O modo AWS IPv6 divide um bloco em 16 ao avançar quatro bits de prefixo. [Documentação de sub-redes do Amazon VPC](https://docs.aws.amazon.com/vpc/latest/userguide/subnet-sizing.html)

O cálculo padrão aceita qualquer prefixo entre `/0` e `/32` no IPv4 e entre `/0` e `/128` no IPv6, incluindo os dois endereços de um IPv4 `/31` em enlaces ponto a ponto. [RFC 3021](https://www.rfc-editor.org/rfc/rfc3021.html)

## Compactação IPv6

Abra **Compactar IPv6** e informe um endereço. A ferramenta mostra as formas expandida e compacta e destaca a maior sequência de grupos zero. Por exemplo, `2001:0db8:0000:0000:0000:ff00:0042:8329` se torna `2001:db8::ff00:42:8329`. Se houver prefixo, ele aparece nos dois resultados. [RFC 5952](https://www.rfc-editor.org/rfc/rfc5952.html)

## Estrutura

```text
subnet-calculator/
├── assets/
│   ├── fonts/
│   ├── icons/
│   └── images/
├── css/
│   └── style.css
├── js/
│   └── main.js
├── index.html
├── README.md
├── .gitignore
└── LICENSE
```

Os nomes de pastas, arquivos de código e classes CSS seguem `kebab-case`. Em JavaScript, variáveis e funções usam `camelCase`, classes usam `PascalCase` e constantes fixas usam `UPPER_SNAKE_CASE`.
