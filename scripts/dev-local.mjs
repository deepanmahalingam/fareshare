// Runs the whole app on this machine without a Supabase project or Docker.
// The database is temporary and is deleted on exit.
import { createServer } from 'vite';
import { startBackend } from '../tests/support/backend.mjs';
import { createDatabase, startServer } from '../tests/support/postgres.mjs';

const server = await startServer();
const db = await createDatabase(server.port, 'fareshare');
const backend = await startBackend(db, 0);
process.env.VITE_SUPABASE_URL = backend.url;
process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'local-development';
const vite = await createServer({ server: { port: Number(process.env.PORT) || 5173, strictPort: true, host: 'localhost' } });
await vite.listen();
vite.printUrls();
console.log('  Local test backend. Data is deleted when this stops.');

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  await vite.close();
  await backend.close();
  await db.close();
  await server.stop();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
