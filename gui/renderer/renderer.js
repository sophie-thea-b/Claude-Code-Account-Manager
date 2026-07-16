// Throwaway Phase 3 renderer: no dashboard yet, just proof that the bridge works.
// Pulls list + current + usage through window.claudeToken and dumps the JSON, and
// offers a dev button that switches the active login to exercise a mutation.

const out = document.getElementById('out');
const status = document.getElementById('status');

function show(value) {
  out.textContent = JSON.stringify(value, null, 2);
}

function setStatus(text) {
  status.textContent = text;
}

async function load() {
  setStatus('loading…');
  try {
    const [current, tokens, usage] = await Promise.all([
      window.claudeToken.current(),
      window.claudeToken.listTokens(),
      window.claudeToken.usageAll(),
    ]);
    show({ current, tokens, usage });
    setStatus('loaded');
  } catch (err) {
    setStatus('error: ' + err.message);
  }
}

document.getElementById('reload').addEventListener('click', load);

document.getElementById('refresh').addEventListener('click', async () => {
  setStatus('refreshing usage…');
  try {
    show(await window.claudeToken.refreshUsage());
    setStatus('usage refreshed');
  } catch (err) {
    setStatus('error: ' + err.message);
  }
});

document.getElementById('swap0').addEventListener('click', async () => {
  setStatus('switching to token 0…');
  try {
    const result = await window.claudeToken.swap('0');
    setStatus('swap ok: ' + JSON.stringify(result));
    await load();
  } catch (err) {
    setStatus('swap error: ' + err.message);
  }
});

load();
