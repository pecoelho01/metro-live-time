// Leitura das opções de check-contrast.mjs. Fica num módulo próprio, sem efeitos ao importar,
// para poder ser testada sem abrir o browser.

export const DEFAULT_BASE_URL = "http://localhost:3000";
export const DEFAULT_PAGES = [
  "/",
  "/lisboa",
  "/lisboa/estacoes/marques-de-pombal",
  "/lisboa/viagem",
  "/lisboa/linhas",
  "/lisboa/mapa",
  "/lisboa/sobre",
  "/lisboa/definicoes",
  "/status",
  "/porto/linhas",
  "/porto/estacoes/trindade",
  "/lisboa#favoritos",
  "/porto#favoritos",
];
// Viewports obrigatórios de .agents/policies/responsive-ui.md.
export const DEFAULT_VIEWPORTS = ["320x568", "390x844", "1280x800"];
export const THEMES = ["light", "dark"];

export const HELP = `Uso: pnpm check:contrast [opções]

Precisa do servidor de desenvolvimento ligado (pnpm dev) e do Chromium do Playwright
(pnpm exec playwright install chromium, uma vez por máquina).

Opções:
  --base-url <url>        Endereço da aplicação (por defeito ${DEFAULT_BASE_URL})
  --pages <a,b,...>       Caminhos a medir (por defeito, as páginas principais das duas redes)
  --viewports <LxA,...>   Tamanhos de ecrã (por defeito ${DEFAULT_VIEWPORTS.join(",")})
  --themes <light,dark>   Temas (por defeito light,dark)
  --help                  Mostra esta ajuda

O fragmento #favoritos (/lisboa#favoritos, /porto#favoritos) mede a página com favoritos guardados,
hora fixa e tempos simulados, sem usar a API real.

Termina com código 1 se algum texto ficar abaixo de 4.5:1 (ou 3:1 em texto grande), ou se uma página
#favoritos não mostrar os tempos previstos.`;

function requireValue(value, optionName) {
  if (!value || value.startsWith("--")) throw new Error(`${optionName} precisa de um valor.`);
  return value;
}

function parseList(value, optionName) {
  return requireValue(value, optionName).split(",").map((item) => item.trim()).filter(Boolean);
}

function parseViewport(value) {
  const match = value.match(/^(\d+)x(\d+)$/);
  if (!match) throw new Error(`Viewport inválido: "${value}". Usar o formato 390x844.`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parseBaseUrl(value) {
  const url = requireValue(value, "--base-url");
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new Error(`--base-url inválido: "${url}". Usar um endereço http(s), por exemplo ${DEFAULT_BASE_URL}.`);
  }
  return url;
}

const VALUE_PARSERS = {
  "--base-url": (options, value) => ({ ...options, baseUrl: parseBaseUrl(value) }),
  "--pages": (options, value) => ({ ...options, pages: parseList(value, "--pages") }),
  "--viewports": (options, value) => ({ ...options, viewports: parseList(value, "--viewports") }),
  "--themes": (options, value) => ({ ...options, themes: parseList(value, "--themes") }),
};

/** Lê os argumentos da linha de comandos. Lança um Error com uma mensagem para o utilizador. */
export function parseCheckContrastOptions(argumentsList) {
  let options = { help: false, baseUrl: DEFAULT_BASE_URL, pages: DEFAULT_PAGES, viewports: DEFAULT_VIEWPORTS, themes: THEMES };

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];
    if (argument === "--help") return { ...options, help: true };

    const parseValue = VALUE_PARSERS[argument];
    if (!parseValue) throw new Error(`Opção desconhecida: ${argument}. Ver --help.`);
    options = parseValue(options, argumentsList[index + 1]);
    index += 1;
  }

  const unknownTheme = options.themes.find((theme) => !THEMES.includes(theme));
  if (unknownTheme) throw new Error(`Tema desconhecido: "${unknownTheme}". Usar light ou dark.`);
  return { ...options, viewports: options.viewports.map(parseViewport) };
}
