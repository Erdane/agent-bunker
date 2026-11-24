// Access gate: only shown when the server runs in token mode and this browser has no
// session yet. The access code is the server's BUNKER_TOKEN; the server answers with an
// HttpOnly cookie, so the code is never kept by the page itself.
//
// Shortcut for sharing: https://host:3030/#key=<token> logs in and removes the key from
// the address bar (a #fragment never reaches the server or its logs).

type Auth = 'none' | 'ok' | 'required';

export async function sessionState(): Promise<Auth> {
  try {
    const r = await fetch('/api/session', { cache: 'no-store' });
    if (!r.ok) return 'none';
    return ((await r.json()) as { auth: Auth }).auth;
  } catch { return 'none'; } // server down: the reconnect loop takes it from there
}

async function login(token: string): Promise<boolean> {
  const r = await fetch('/api/login', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token }),
  });
  return r.ok;
}

/** Log in from a #key=… link, if there is one. */
export async function loginFromLink(): Promise<void> {
  const m = /(?:^#|&)key=([^&]+)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try { await login(decodeURIComponent(m[1])); } catch { /* the gate will ask */ }
}

/** Show the access-code prompt until a login succeeds. */
export function askAccess(): Promise<void> {
  return new Promise((done) => {
    const box = document.createElement('div');
    box.className = 'gate';
    box.innerHTML = `<form class="gate-card" autocomplete="off">
      <h2>RESTRICTED AREA</h2>
      <p>This bunker asks for an access code: the <code>BUNKER_TOKEN</code> it was started with.</p>
      <input type="password" name="code" placeholder="ACCESS CODE" aria-label="Access code" required>
      <button type="submit">ENTER</button>
      <p class="gate-err" role="alert" hidden></p>
    </form>`;
    document.body.append(box);
    const form = box.querySelector('form')!;
    const input = form.querySelector('input')!;
    const err = form.querySelector<HTMLElement>('.gate-err')!;
    input.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      err.hidden = true;
      form.classList.add('busy');
      let ok = false;
      try { ok = await login(input.value.trim()); } catch { /* network */ }
      form.classList.remove('busy');
      if (ok) { box.remove(); done(); return; }
      err.textContent = 'ACCESS DENIED';
      err.hidden = false;
      input.select();
    };
  });
}
