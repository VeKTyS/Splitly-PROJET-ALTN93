#!/usr/bin/env node
// Commandes portables pour le travail local sur Splitly.
// Adaptation de scripts/course.py du dépôt de cours Rental : mêmes commandes, mêmes codes de sortie.
// Usage : node scripts/course.mjs <commande>
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const GROUP_SERVICE = join(ROOT, 'backend', 'group-service');
const EXPENSE_SERVICE = join(ROOT, 'backend', 'expense-service');
const FRONTEND = join(ROOT, 'frontend');
const WORKFLOWS = join(ROOT, '.github', 'workflows');
const COMPOSE_FILE = join(ROOT, 'docker-compose.yml');
const INTEGRATION_TESTS = join(ROOT, 'tests', 'integration', 'inter-service.test.mjs');
// 127.0.0.1 et non localhost : Compose ne publie les ports que sur cette adresse (pas sur ::1).
const GROUP_URL = process.env.GROUP_URL ?? 'http://127.0.0.1:8080';
const EXPENSE_URL = process.env.EXPENSE_URL ?? 'http://127.0.0.1:8081';

const ACTION_SHA = /^[0-9a-f]{40}$/;
const IMAGE_DIGEST = /@sha256:[0-9a-f]{64}(?:\s|$)/;

/** Équivalent de RuntimeError / CalledProcessError : un contrôle a échoué, sortie en code 1. */
class CourseError extends Error {}

function run(command, { cwd = ROOT } = {}) {
  console.log(`+ ${command.join(' ')}`);
  const [file, ...args] = command;
  const result = spawnSync(file, args, { cwd, stdio: 'inherit' });
  if (result.error) throw new CourseError(`${file} : ${result.error.message}`);
  if (result.status !== 0) {
    throw new CourseError(`Command '${command.join(' ')}' returned non-zero exit status ${result.status}`);
  }
}

// Sous Windows, npm est un script npm.cmd : on passe par cmd /c, comme gradlew.bat dans course.py.
function npmCommand() {
  return process.platform === 'win32' ? ['cmd', '/c', 'npm'] : ['npm'];
}

function testGroup() {
  run([...npmCommand(), 'test'], { cwd: GROUP_SERVICE });
}

function testExpense() {
  run([...npmCommand(), 'test'], { cwd: EXPENSE_SERVICE });
}

function testFront() {
  run([...npmCommand(), 'test'], { cwd: FRONTEND });
}

function test() {
  testGroup();
  testExpense();
  testFront();
}

// Lint (oxlint), formatage (Prettier) et types (tsc) : les scripts npm de chaque application
// sont la source de vérité, la CI appellera les mêmes.
function lintApp(cwd) {
  for (const script of ['lint', 'format:check', 'typecheck']) {
    run([...npmCommand(), 'run', script], { cwd });
  }
}

function lintGroup() {
  lintApp(GROUP_SERVICE);
}

function lintExpense() {
  lintApp(EXPENSE_SERVICE);
}

function lintFront() {
  lintApp(FRONTEND);
}

function lint() {
  lintGroup();
  lintExpense();
  lintFront();
}

function listFiles(dir, predicate) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(predicate)
    .sort()
    .map((name) => join(dir, name));
}

function supplyChainPolicy() {
  const errors = [];
  const workflows = listFiles(WORKFLOWS, (name) => name.endsWith('.yml') || name.endsWith('.yaml'));

  for (const workflow of workflows) {
    readFileSync(workflow, 'utf8')
      .split(/\r?\n/)
      .forEach((line, index) => {
        // Une étape s'écrit « uses: … » ou « - uses: … » : le tiret de liste YAML est optionnel.
        const stripped = line.trim().replace(/^-\s*/, '');
        if (!stripped.startsWith('uses:')) return;
        const reference = stripped.slice('uses:'.length).split('#')[0].trim();
        if (reference.startsWith('./')) return;
        const at = reference.lastIndexOf('@');
        if (at === -1 || !ACTION_SHA.test(reference.slice(at + 1))) {
          errors.push(`${relative(ROOT, workflow)}:${index + 1}: action not pinned to a SHA`);
        }
      });
  }

  const dockerfiles = [GROUP_SERVICE, EXPENSE_SERVICE, FRONTEND]
    .map((app) => join(app, 'Dockerfile'))
    .filter(existsSync);
  for (const dockerfile of dockerfiles) {
    readFileSync(dockerfile, 'utf8')
      .split(/\r?\n/)
      .forEach((line, index) => {
        if (line.trim().toUpperCase().startsWith('FROM ') && !IMAGE_DIGEST.test(line)) {
          errors.push(`${relative(ROOT, dockerfile)}:${index + 1}: base image not pinned to a digest`);
        }
      });
  }

  if (errors.length > 0) {
    throw new CourseError(`Supply-chain policy failed:\n${errors.join('\n')}`);
  }
  console.log('OK supply-chain policy');
}

function verify() {
  test();
  lint();
}

function composeUp() {
  requireCommand('docker');
  if (!existsSync(COMPOSE_FILE)) throw new CourseError(`Compose file not found: ${relative(ROOT, COMPOSE_FILE)}`);
  run(['docker', 'compose', 'up', '--build', '--detach']);
}

function composeDown() {
  requireCommand('docker');
  if (!existsSync(COMPOSE_FILE)) throw new CourseError(`Compose file not found: ${relative(ROOT, COMPOSE_FILE)}`);
  run(['docker', 'compose', 'down']);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(url, { timeoutSeconds = 45 } = {}) {
  const deadline = performance.now() + timeoutSeconds * 1000;
  let lastError = null;

  while (performance.now() < deadline) {
    try {
      // timeout par requête : un serveur qui accepte la connexion sans répondre ne bloque pas la boucle
      const response = await fetch(url, { signal: AbortSignal.timeout(3000) });
      if (response.ok) {
        console.log(`OK ${url}`);
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error.cause?.code ?? error.message; // ECONNREFUSED tant que le service démarre
    }
    await sleep(1000);
  }

  throw new CourseError(`Service unavailable at ${url}: ${lastError}`);
}

async function smoke() {
  await waitFor(`${GROUP_URL}/health`);
  let group;
  let status;
  try {
    const response = await fetch(`${GROUP_URL}/api/groups`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Smoke', currency: 'EUR' }),
      signal: AbortSignal.timeout(3000),
    });
    status = response.status;
    group = await response.json();
  } catch (error) {
    throw new CourseError(`Group creation failed: ${error.cause?.code ?? error.message}`);
  }
  // Réponse métier attendue : 201, la devise demandée et un code d'invitation généré.
  if (status !== 201 || group.currency !== 'EUR' || typeof group.inviteCode !== 'string') {
    throw new CourseError(`Unexpected group response: HTTP ${status} ${JSON.stringify(group)}`);
  }
  console.log('OK group creation');
}

// Scénario nominal : les deux services répondent, puis les tests boîte noire passent par HTTP.
async function integration() {
  await waitFor(`${GROUP_URL}/health`);
  await waitFor(`${EXPENSE_URL}/health`);
  run([process.execPath, '--test', INTEGRATION_TESTS]);
}

// Scénario dégradé : group-service est arrêté, expense-service doit répondre 503 et rester debout.
async function degraded() {
  await waitFor(`${EXPENSE_URL}/health`);
  // Condition du scénario : sans elle, un 503 dû à une mauvaise adresse passerait pour le bon.
  if (await answers(`${GROUP_URL}/health`)) {
    throw new CourseError(`group-service still answers at ${GROUP_URL}: stop it before running degraded`);
  }
  let status;
  let problem;
  try {
    const response = await fetch(`${EXPENSE_URL}/api/expenses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // Dépense valide : sans cela expense-service répondrait 400 avant même d'appeler group-service.
      body: JSON.stringify({
        groupId: 1,
        label: 'Degraded',
        amountCents: 9000,
        payerId: 1,
        beneficiaryIds: [1],
        date: '2026-12-09',
      }),
      signal: AbortSignal.timeout(15000), // au-dessus des délais du client (2 s + 3 s)
    });
    status = response.status;
    problem = await response.json();
  } catch (error) {
    throw new CourseError(`Expense creation failed: ${error.cause?.code ?? error.message}`);
  }
  if (status !== 503) {
    throw new CourseError(`Expected HTTP 503 while group-service is stopped, got HTTP ${status}`);
  }
  // expense-service a deux 503 possibles (groupes, événements) : on veut celui de group-service.
  if (problem.detail !== 'Impossible de verifier le groupe pour le moment') {
    throw new CourseError(`HTTP 503 for another reason: ${JSON.stringify(problem)}`);
  }
  console.log('OK degraded: HTTP 503');
  // La panne de group-service ne doit pas faire tomber expense-service.
  await waitFor(`${EXPENSE_URL}/health`, { timeoutSeconds: 5 });
}

/** Vrai si l'URL répond, quel que soit le code HTTP. */
async function answers(url) {
  try {
    await fetch(url, { signal: AbortSignal.timeout(3000) });
    return true;
  } catch {
    return false;
  }
}

// Les deux scénarios à la suite. finally : les conteneurs sont arrêtés même si un contrôle échoue.
async function composeTest() {
  requireCommand('docker');
  try {
    run(['docker', 'compose', 'up', '--build', '--detach', '--wait']);
    await integration();
    run(['docker', 'compose', 'stop', 'group-service']);
    await degraded();
  } finally {
    // Un échec du nettoyage est signalé sans remplacer l'erreur d'origine : c'est elle qu'il faut lire.
    try {
      run(['docker', 'compose', 'down']);
    } catch (error) {
      console.error(`WARNING: cleanup failed: ${error.message}`);
    }
  }
}

/** Équivalent de shutil.which : chemin de l'exécutable, ou null s'il est absent du PATH. */
function which(command) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const result = spawnSync(finder, [command], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.split(/\r?\n/)[0].trim() : null;
}

function requireCommand(command) {
  if (which(command) === null) throw new CourseError(`Required command not found: ${command}`);
}

function prerequisites() {
  const checks = {
    Node: process.execPath,
    npm: which('npm'),
    Docker: which('docker'),
  };
  let missing = false;

  for (const [name, location] of Object.entries(checks)) {
    if (location) {
      console.log(`OK ${name}: ${location}`);
    } else {
      console.log(`MISSING ${name}`);
      missing = true;
    }
  }

  if (missing) throw new CourseError('One or more prerequisites are missing');
}

const COMMANDS = {
  prerequisites,
  test,
  'test-group': testGroup,
  'test-expense': testExpense,
  'test-front': testFront,
  lint,
  'lint-group': lintGroup,
  'lint-expense': lintExpense,
  'lint-front': lintFront,
  'supply-chain-policy': supplyChainPolicy,
  verify,
  'compose-up': composeUp,
  'compose-down': composeDown,
  smoke,
  integration,
  degraded,
  'compose-test': composeTest,
};

async function main() {
  const usage = `usage: node scripts/course.mjs {${Object.keys(COMMANDS).join(',')}}`;
  const args = process.argv.slice(2);
  if (args[0] === '-h' || args[0] === '--help') {
    console.log(usage);
    return 0;
  }
  if (args.length !== 1 || !(args[0] in COMMANDS)) {
    // même convention qu'argparse : 2 = mauvaise utilisation, distincte d'un contrôle en échec
    console.error(`${usage}\ncourse.mjs: error: invalid command: ${args.join(' ') || '(none)'}`);
    return 2;
  }

  try {
    await COMMANDS[args[0]]();
  } catch (error) {
    if (!(error instanceof CourseError)) throw error;
    console.error(`ERROR: ${error.message}`);
    return 1;
  }
  return 0;
}

process.exitCode = await main();
