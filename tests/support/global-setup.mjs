import { startServer } from './postgres.mjs';

export default async function setup({ provide }) {
  const server = await startServer();
  provide('pgPort', server.port);
  return () => server.stop();
}
