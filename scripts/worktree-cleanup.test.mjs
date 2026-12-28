import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";

const cleanupScript = new URL("./worktree-cleanup.mjs", import.meta.url).pathname;

function git(workingDirectory, ...argumentsList) {
  return execFileSync("git", argumentsList, {
    cwd: workingDirectory,
    encoding: "utf8",
  });
}

function runCleanup(workingDirectory, worktreeRoot, ...argumentsList) {
  return execFileSync(
    process.execPath,
    [
      cleanupScript,
      "--worktree-root",
      worktreeRoot,
      "--max-age-days",
      "0",
      ...argumentsList,
    ],
    { cwd: workingDirectory, encoding: "utf8" },
  );
}

function createRepository() {
  const testDirectory = mkdtempSync(join(tmpdir(), "worktree-cleanup-"));
  const repositoryPath = join(testDirectory, "repository");
  const worktreeRoot = join(testDirectory, "worktrees");

  git(testDirectory, "init", "-b", "main", repositoryPath);
  git(repositoryPath, "config", "user.name", "Worktree Cleanup Test");
  git(repositoryPath, "config", "user.email", "worktree-cleanup@example.invalid");
  writeFileSync(join(repositoryPath, "README.md"), "test\n");
  git(repositoryPath, "add", "README.md");
  git(repositoryPath, "commit", "-m", "test: criar repositório temporário");

  return { repositoryPath, testDirectory, worktreeRoot };
}

function createWorktreeWithIgnoredFiles(testContext, ignorePatterns, filePaths) {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  writeFileSync(join(repositoryPath, ".gitignore"), `${ignorePatterns.join("\n")}\n`);
  git(repositoryPath, "add", ".gitignore");
  git(repositoryPath, "commit", "-m", "test: ignorar ficheiros");

  const worktreePath = join(worktreeRoot, "ignored");
  git(repositoryPath, "worktree", "add", "-b", "ignored", worktreePath, "main");
  for (const filePath of filePaths) {
    const absolutePath = join(worktreePath, filePath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    writeFileSync(absolutePath, "conteudo-privado\n");
  }

  return { repositoryPath, testDirectory, worktreePath, worktreeRoot };
}

test("a simulação identifica uma worktree segura sem a remover", (testContext) => {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  const candidatePath = join(worktreeRoot, "candidate");
  git(repositoryPath, "worktree", "add", "-b", "candidate", candidatePath, "main");
  const canonicalCandidatePath = realpathSync(candidatePath);

  const output = runCleanup(repositoryPath, worktreeRoot);

  assert.match(output, /Modo: simulação/);
  assert.match(output, /CANDIDATA\s+candidate/);
  assert.match(git(repositoryPath, "worktree", "list"), new RegExp(canonicalCandidatePath));
});

test("o modo apply remove uma worktree limpa e integrada", (testContext) => {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  const candidatePath = join(worktreeRoot, "candidate");
  git(repositoryPath, "worktree", "add", "-b", "candidate", candidatePath, "main");
  const canonicalCandidatePath = realpathSync(candidatePath);

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, new RegExp(`REMOVIDA  ${canonicalCandidatePath}`));
  assert.doesNotMatch(git(repositoryPath, "worktree", "list"), new RegExp(canonicalCandidatePath));
});

test("o modo apply preserva worktrees com alterações locais", (testContext) => {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  const dirtyPath = join(worktreeRoot, "dirty");
  git(repositoryPath, "worktree", "add", "-b", "dirty", dirtyPath, "main");
  const canonicalDirtyPath = realpathSync(dirtyPath);
  writeFileSync(join(dirtyPath, "local.txt"), "não remover\n");

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /IGNORADA\s+dirty/);
  assert.match(output, /alterações locais/);
  assert.match(git(repositoryPath, "worktree", "list"), new RegExp(canonicalDirtyPath));
});

test("o modo apply preserva commits que ainda não pertencem a main", (testContext) => {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  const unmergedPath = join(worktreeRoot, "unmerged");
  git(repositoryPath, "worktree", "add", "-b", "unmerged", unmergedPath, "main");
  const canonicalUnmergedPath = realpathSync(unmergedPath);
  writeFileSync(join(unmergedPath, "feature.txt"), "trabalho por integrar\n");
  git(unmergedPath, "add", "feature.txt");
  git(unmergedPath, "commit", "-m", "test: criar alteração não integrada");

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /IGNORADA\s+unmerged/);
  assert.match(output, /não integrada em main/);
  assert.match(git(repositoryPath, "worktree", "list"), new RegExp(canonicalUnmergedPath));
});

test("o modo apply preserva worktrees bloqueadas", (testContext) => {
  const { repositoryPath, testDirectory, worktreeRoot } = createRepository();
  testContext.after(() => rmSync(testDirectory, { force: true, recursive: true }));
  const lockedPath = join(worktreeRoot, "locked");
  git(repositoryPath, "worktree", "add", "-b", "locked", lockedPath, "main");
  const canonicalLockedPath = realpathSync(lockedPath);
  git(repositoryPath, "worktree", "lock", lockedPath);

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /IGNORADA\s+locked/);
  assert.match(output, /worktree bloqueada/);
  assert.match(git(repositoryPath, "worktree", "list"), new RegExp(canonicalLockedPath));
});

test("o modo apply preserva worktrees com ficheiros ignorados e indica só os nomes", (testContext) => {
  const { repositoryPath, worktreePath, worktreeRoot } = createWorktreeWithIgnoredFiles(
    testContext,
    [".env*", "node_modules/", "notas/"],
    ["apps/web/.env.local", "node_modules/pacote/index.js", "notas/configuração.txt"],
  );

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /IGNORADA\s+ignored/);
  assert.match(output, /ficheiros ignorados pelo Git: apps\/web\/\.env\.local, notas\/\n/);
  assert.doesNotMatch(output, /conteudo-privado/);
  assert.ok(existsSync(join(worktreePath, "apps/web/.env.local")));
});

test("o modo apply remove worktrees só com ficheiros que se voltam a gerar", (testContext) => {
  const { repositoryPath, worktreePath, worktreeRoot } = createWorktreeWithIgnoredFiles(
    testContext,
    ["**/.next/", "node_modules/", "**/test-results/", "*.tsbuildinfo", "next-env.d.ts"],
    [
      "node_modules/pacote/index.js",
      "apps/web/node_modules/pacote/index.js",
      "apps/web/.next/server/app.js",
      "apps/web/test-results/resultado.json",
      "apps/web/tsconfig.tsbuildinfo",
      "apps/web/next-env.d.ts",
    ],
  );

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /REMOVIDA/);
  assert.ok(!existsSync(worktreePath));
});

test("um link simbólico ignorado para node_modules não impede a limpeza nem perde o destino", (testContext) => {
  const { repositoryPath, testDirectory, worktreePath, worktreeRoot } =
    createWorktreeWithIgnoredFiles(testContext, ["node_modules"], []);
  const sharedModulesPath = join(testDirectory, "shared-modules");
  mkdirSync(sharedModulesPath);
  writeFileSync(join(sharedModulesPath, "index.js"), "");
  symlinkSync(sharedModulesPath, join(worktreePath, "node_modules"));

  const output = runCleanup(repositoryPath, worktreeRoot, "--apply");

  assert.match(output, /REMOVIDA/);
  assert.ok(!existsSync(worktreePath));
  assert.ok(existsSync(join(sharedModulesPath, "index.js")));
});
