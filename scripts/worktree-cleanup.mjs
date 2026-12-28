#!/usr/bin/env node

import { homedir } from "node:os";
import { basename, isAbsolute, relative, resolve, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";

const DEFAULT_MAX_AGE_DAYS = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

// Só entram aqui ficheiros e pastas que se voltam a gerar. Qualquer outro ficheiro ignorado
// pelo Git, como `.env.local`, protege a worktree.
const DISPOSABLE_IGNORED_NAMES = new Set([
  "node_modules",
  ".next",
  "coverage",
  "playwright-report",
  "test-results",
  "perf-results.json",
  "next-env.d.ts",
  ".DS_Store",
]);
const DISPOSABLE_IGNORED_EXTENSION = ".tsbuildinfo";
const IGNORED_STATUS_PREFIX = "!! ";

function run(command, argumentsList, options = {}) {
  const commandResult = spawnSync(command, argumentsList, {
    encoding: "utf8",
    ...options,
  });

  return {
    status: commandResult.status,
    stdout: commandResult.stdout?.trimEnd() ?? "",
    stderr: commandResult.stderr?.trimEnd() ?? "",
  };
}

function exitWithError(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function parseArguments(argumentsList) {
  const options = {
    apply: false,
    mainRef: "main",
    maxAgeDays: DEFAULT_MAX_AGE_DAYS,
    worktreeRoot: undefined,
  };

  for (let index = 0; index < argumentsList.length; index += 1) {
    const argument = argumentsList[index];

    if (argument === "--apply") {
      options.apply = true;
      continue;
    }

    if (argument === "--main-ref") {
      options.mainRef = argumentsList[index + 1];
      index += 1;
      continue;
    }

    if (argument === "--max-age-days") {
      options.maxAgeDays = Number(argumentsList[index + 1]);
      index += 1;
      continue;
    }

    if (argument === "--worktree-root") {
      options.worktreeRoot = argumentsList[index + 1];
      index += 1;
      continue;
    }

    if (argument === "--help") {
      console.log(`Utilização: node scripts/worktree-cleanup.mjs [opções]

Opções:
  --apply                 Remove as worktrees consideradas seguras
  --main-ref <ref>        Referência de integração (predefinição: main)
  --max-age-days <dias>   Idade mínima do último commit (predefinição: 30)
  --worktree-root <path>  Raiz das worktrees T3 a analisar
  --help                  Mostra esta ajuda

Sem --apply, o comando limita-se a gerar um relatório.`);
      process.exit(0);
    }

    exitWithError(`opção desconhecida: ${argument}`);
  }

  if (!options.mainRef) {
    exitWithError("--main-ref requer um valor");
  }

  if (!Number.isInteger(options.maxAgeDays) || options.maxAgeDays < 0) {
    exitWithError("--max-age-days deve ser um número inteiro igual ou superior a zero");
  }

  if (options.worktreeRoot && !isAbsolute(options.worktreeRoot)) {
    exitWithError("--worktree-root deve ser um caminho absoluto");
  }

  return options;
}

function parseWorktrees(porcelainOutput) {
  const worktrees = [];
  let currentWorktree;

  for (const field of porcelainOutput.split("\0")) {
    if (!field) {
      currentWorktree = undefined;
      continue;
    }

    if (field.startsWith("worktree ")) {
      currentWorktree = { path: field.slice("worktree ".length) };
      worktrees.push(currentWorktree);
      continue;
    }

    if (!currentWorktree) {
      continue;
    }

    if (field.startsWith("HEAD ")) {
      currentWorktree.head = field.slice("HEAD ".length);
    } else if (field.startsWith("branch ")) {
      currentWorktree.branch = field.slice("branch ".length);
    } else if (field === "detached") {
      currentWorktree.detached = true;
    } else if (field === "locked" || field.startsWith("locked ")) {
      currentWorktree.locked = true;
    } else if (field === "prunable" || field.startsWith("prunable ")) {
      currentWorktree.prunable = true;
    }
  }

  return worktrees;
}

function isWithinRoot(candidatePath, rootPath) {
  const relativePath = relative(rootPath, candidatePath);
  return relativePath !== "" && relativePath !== ".." && !relativePath.startsWith(`..${sep}`);
}

function canonicalizePath(path) {
  return realpathSync(resolve(path));
}

function formatSize(sizeInKibibytes) {
  if (sizeInKibibytes >= 1024 * 1024) {
    return `${(sizeInKibibytes / (1024 * 1024)).toFixed(1)} GiB`;
  }

  if (sizeInKibibytes >= 1024) {
    return `${Math.round(sizeInKibibytes / 1024)} MiB`;
  }

  return `${sizeInKibibytes} KiB`;
}

function getWorktreeSize(worktreePath) {
  const sizeResult = run("du", ["-sk", worktreePath]);
  if (sizeResult.status !== 0) {
    return undefined;
  }

  return Number(sizeResult.stdout.split(/\s+/, 1)[0]);
}

function getCommitAgeDays(worktreePath) {
  const timestampResult = run("git", ["-C", worktreePath, "show", "-s", "--format=%ct", "HEAD"]);
  if (timestampResult.status !== 0) {
    return undefined;
  }

  const commitTime = Number(timestampResult.stdout) * 1000;
  return Math.floor((Date.now() - commitTime) / MILLISECONDS_PER_DAY);
}

function isDisposable(ignoredPath) {
  // O Git termina as pastas com "/", mas não os links simbólicos para pastas.
  const name = basename(ignoredPath);
  return DISPOSABLE_IGNORED_NAMES.has(name) || name.endsWith(DISPOSABLE_IGNORED_EXTENSION);
}

function getLocalFilesReason(worktreePath) {
  const statusResult = run("git", [
    "-C",
    worktreePath,
    "status",
    "--porcelain=v1",
    "-z",
    "--untracked-files=all",
    "--ignored=matching",
  ]);

  if (statusResult.status !== 0) {
    return "não foi possível verificar os ficheiros locais";
  }

  const entries = statusResult.stdout.split("\0").filter((entry) => entry !== "");
  if (entries.some((entry) => !entry.startsWith(IGNORED_STATUS_PREFIX))) {
    return "alterações locais";
  }

  const protectedPaths = entries
    .map((entry) => entry.slice(IGNORED_STATUS_PREFIX.length))
    .filter((ignoredPath) => !isDisposable(ignoredPath));

  return protectedPaths.length > 0
    ? `ficheiros ignorados pelo Git: ${protectedPaths.join(", ")}`
    : undefined;
}

function isMerged(mainWorktreePath, head, mainRef) {
  const mergeResult = run("git", [
    "-C",
    mainWorktreePath,
    "merge-base",
    "--is-ancestor",
    head,
    mainRef,
  ]);

  return mergeResult.status === 0;
}

function classifyWorktree(worktree, context) {
  const resolvedWorktreePath = resolve(worktree.path);
  if (worktree.prunable) {
    const state = isWithinRoot(resolvedWorktreePath, context.worktreeRoot) ? "IGNORADA" : "EXCLUÍDA";
    return {
      ...worktree,
      path: resolvedWorktreePath,
      state,
      reason: "registo prunable; requer revisão manual",
    };
  }

  let worktreePath;
  try {
    worktreePath = canonicalizePath(resolvedWorktreePath);
  } catch {
    return {
      ...worktree,
      path: resolvedWorktreePath,
      state: "IGNORADA",
      reason: "diretório inacessível; requer revisão manual",
    };
  }

  const sizeInKibibytes = getWorktreeSize(worktreePath);
  const reportBase = {
    ...worktree,
    path: worktreePath,
    sizeInKibibytes,
  };

  if (!isWithinRoot(worktreePath, context.worktreeRoot)) {
    return { ...reportBase, state: "EXCLUÍDA", reason: "fora da raiz autorizada" };
  }

  if (worktreePath === context.currentWorktreePath) {
    return { ...reportBase, state: "IGNORADA", reason: "worktree atual" };
  }

  if (worktree.locked) {
    return { ...reportBase, state: "IGNORADA", reason: "worktree bloqueada" };
  }

  if (worktree.detached || !worktree.branch) {
    return { ...reportBase, state: "IGNORADA", reason: "HEAD detached" };
  }

  const localFilesReason = getLocalFilesReason(worktreePath);
  if (localFilesReason) {
    return { ...reportBase, state: "IGNORADA", reason: localFilesReason };
  }

  if (!isMerged(context.mainWorktreePath, worktree.head, context.mainRef)) {
    return { ...reportBase, state: "IGNORADA", reason: `não integrada em ${context.mainRef}` };
  }

  const commitAgeDays = getCommitAgeDays(worktreePath);
  if (commitAgeDays === undefined) {
    return { ...reportBase, state: "IGNORADA", reason: "não foi possível determinar a idade" };
  }

  if (commitAgeDays < context.maxAgeDays) {
    return {
      ...reportBase,
      commitAgeDays,
      state: "IGNORADA",
      reason: `último commit há ${commitAgeDays} dias`,
    };
  }

  return {
    ...reportBase,
    commitAgeDays,
    state: "CANDIDATA",
    reason: `limpa, integrada e com último commit há ${commitAgeDays} dias`,
  };
}

function removeCandidate(candidate, context) {
  const localFilesReason = getLocalFilesReason(candidate.path);
  if (localFilesReason) {
    return { removed: false, reason: `detetado antes da remoção: ${localFilesReason}` };
  }

  if (!isMerged(context.mainWorktreePath, candidate.head, context.mainRef)) {
    return { removed: false, reason: `deixou de estar integrada em ${context.mainRef}` };
  }

  const removalResult = run("git", [
    "-C",
    context.mainWorktreePath,
    "worktree",
    "remove",
    candidate.path,
  ]);

  if (removalResult.status !== 0) {
    return {
      removed: false,
      reason: removalResult.stderr || "git worktree remove falhou",
    };
  }

  return { removed: true };
}

function printReport(reports, apply) {
  const relevantReports = reports.filter((report) => report.state !== "EXCLUÍDA");
  const candidates = relevantReports.filter((report) => report.state === "CANDIDATA");
  const reclaimableSize = candidates.reduce(
    (total, report) => total + (report.sizeInKibibytes ?? 0),
    0,
  );

  console.log(apply ? "Modo: aplicação" : "Modo: simulação (nenhum ficheiro será removido)");
  console.log("");

  for (const report of relevantReports) {
    const size = report.sizeInKibibytes === undefined ? "desconhecido" : formatSize(report.sizeInKibibytes);
    const branch = report.branch?.replace("refs/heads/", "") ?? "sem branch";
    console.log(`${report.state.padEnd(9)} ${basename(report.path).padEnd(20)} ${size.padStart(9)}  ${branch}`);
    console.log(`           ${report.reason}`);
  }

  console.log("");
  console.log(`Candidatas: ${candidates.length}`);
  console.log(`Espaço potencialmente recuperável: ${formatSize(reclaimableSize)}`);

  return candidates;
}

function main() {
  const options = parseArguments(process.argv.slice(2));
  const worktreeListResult = run("git", ["worktree", "list", "--porcelain", "-z"]);

  if (worktreeListResult.status !== 0) {
    exitWithError(worktreeListResult.stderr || "não foi possível listar as worktrees");
  }

  const worktrees = parseWorktrees(worktreeListResult.stdout);
  const mainWorktree = worktrees[0];
  if (!mainWorktree) {
    exitWithError("o repositório não possui uma worktree principal");
  }

  const currentWorktreeResult = run("git", ["rev-parse", "--show-toplevel"]);
  if (currentWorktreeResult.status !== 0) {
    exitWithError("o comando deve ser executado dentro do repositório");
  }

  const mainWorktreePath = canonicalizePath(mainWorktree.path);
  const worktreeRoot = canonicalizePath(
    options.worktreeRoot ?? `${homedir()}/.t3/worktrees/${basename(mainWorktreePath)}`,
  );
  const context = {
    currentWorktreePath: canonicalizePath(currentWorktreeResult.stdout),
    mainRef: options.mainRef,
    mainWorktreePath,
    maxAgeDays: options.maxAgeDays,
    worktreeRoot,
  };

  console.log(`Raiz autorizada: ${worktreeRoot}`);
  console.log(`Referência principal: ${options.mainRef}`);
  console.log(`Retenção mínima: ${options.maxAgeDays} dias`);
  console.log("");

  const reports = worktrees.map((worktree) => classifyWorktree(worktree, context));
  const candidates = printReport(reports, options.apply);

  if (!options.apply || candidates.length === 0) {
    return;
  }

  console.log("");
  for (const candidate of candidates) {
    const removal = removeCandidate(candidate, context);
    if (removal.removed) {
      console.log(`REMOVIDA  ${candidate.path}`);
    } else {
      console.error(`MANTIDA   ${candidate.path}: ${removal.reason}`);
    }
  }
}

main();
