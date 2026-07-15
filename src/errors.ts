// Error type for expected, user-facing failures. Domain code throws these;
// only the CLI layer catches them, prints, and sets the exit code.
export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CliError';
  }
}
