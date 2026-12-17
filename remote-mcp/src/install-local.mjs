import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { getDefaultRuntimeDir } from './upstream.mjs';

const LARK_MCP_SPEC = '@larksuiteoapi/lark-mcp@0.5.1';

function runNpmInstall(runtimeDir) {
  const npmArgs = [
    'install',
    '--prefix',
    runtimeDir,
    '--no-audit',
    '--no-fund',
    '--no-save',
    LARK_MCP_SPEC,
  ];

  const npmCli = path.join(
    path.dirname(process.execPath),
    'node_modules',
    'npm',
    'bin',
    'npm-cli.js'
  );

  if (fs.existsSync(npmCli)) {
    return spawn(process.execPath, [npmCli, ...npmArgs], {
      cwd: runtimeDir,
      stdio: 'inherit',
      shell: false,
    });
  }

  return spawn('npm', npmArgs, {
    cwd: runtimeDir,
    stdio: 'inherit',
    shell: false,
  });
}

async function main() {
  const runtimeDir = getDefaultRuntimeDir(process.env);
  fs.mkdirSync(runtimeDir, { recursive: true });

  const pkgJsonPath = path.join(runtimeDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    fs.writeFileSync(
      pkgJsonPath,
      JSON.stringify({ name: 'lark-mcp-runtime', private: true }, null, 2) + '\n',
      'utf8'
    );
  }

  console.log(`Installing ${LARK_MCP_SPEC} into ${runtimeDir} ...`);
  const child = runNpmInstall(runtimeDir);

  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) => resolve(code ?? 1));
  });

  if (exitCode !== 0) {
    process.exit(exitCode);
  }
  console.log(`Done. Runtime installed at ${runtimeDir}`);
}

main().catch((err) => {
  console.error(`install-local failed: ${err.message}`);
  process.exit(1);
});
