// The public API of the core. Front-ends (cli, gui) import from here; the
// gateways keep their file-shape knowledge internal to this package.

export * from './service.js';
export * from './types.js';
export type { LoginSession } from './oauth.js';
export { CliError } from './errors.js';
export { BACKUP_DIR } from './config.js';
export { credentialsLocation } from './backend.js';
