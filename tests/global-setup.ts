import { execFileSync } from 'node:child_process';
import { testEnv } from './env.js';

export default function setup() {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    env: { ...process.env, ...testEnv },
    stdio: 'pipe',
  });
}
