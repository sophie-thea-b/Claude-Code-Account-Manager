// The preload bridge, typed via global.d.ts. Its methods already unwrap the main
// process { ok, data | error } envelope into a resolved value or a thrown Error.

export const api = window.claudeToken;
