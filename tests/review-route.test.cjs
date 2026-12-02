const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { transform, loadBindings } = require('next/dist/build/swc');
const bindings = loadBindings();
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const root = path.resolve(__dirname, '..');
const requestId = '00000000-0000-4000-8000-000000000001';
const actionKey = '00000000-0000-4000-8000-000000000002';
const actorId = '00000000-0000-4000-8000-000000000003';

// Compile the actual component/handler with Next's compiler. Only auth/storage are
// stubbed; fixtures never send student data or credentials to an external service.
async function load(file, mocks = {}) {
  await bindings;
  const filename = path.join(root, file);
  const { code } = await transform(fs.readFileSync(filename, 'utf8'), {
    filename,
    jsc: { target: 'es2022', parser: { syntax: 'typescript', tsx: file.endsWith('.tsx') },
      transform: { react: { runtime: 'automatic' } } },
    module: { type: 'commonjs' },
  });
  const mod = { exports: {} };
  new Function('require', 'module', 'exports', code)(name => name in mocks ? mocks[name] : require(name), mod, mod.exports);
  return mod.exports;
}
const requests = load('lib/requests.ts');

async function fixture(options = {}) {
  const calls = [];
  const client = {
    auth: { getUser: async () => ({ data: { user: options.signedOut ? null : { id: actorId } } }) },
    from(table) { return {
      select() { return this; }, eq() { return this; },
      async maybeSingle() { return { data: table === 'memberships' ? { role: options.role || 'gm' } : { student_id: actorId } }; },
    }; },
    rpc: async () => ({ error: options.rpcError || null }),
  };
  const route = await load('app/api/requests/[id]/review/route.ts', {
    '@/lib/supabase': {
      isSameOrigin: req => req.headers.get('origin') === 'http://localhost:3000',
      sessionClient: async () => client,
      storageAdmin: () => ({ rpc: async (name, args) => { calls.push({ name, args }); return { error: options.rpcError || null }; } }),
    },
    '@/lib/ai/assessment': { configuredDangerGroups: () => [], detectsReportedDanger: () => false },
    '@/lib/requests': await requests,
  });
  return { calls, async submit({ native = true, origin = 'http://localhost:3000', kind = 'confirm' } = {}) {
    const body = new FormData();
    for (const [name, value] of Object.entries({ key: actionKey, kind, body: 'Synthetic reviewer confirmed visible flames.', priority: 'Emergency', flag: 'yes', safety: 'on' })) body.set(name, value);
    return route.POST(new Request(`http://localhost:3000/api/requests/${requestId}/review`, {
      method: 'POST', headers: { origin, 'sec-fetch-mode': native ? 'navigate' : 'cors' }, body,
    }), { params: Promise.resolve({ id: requestId }) });
  } };
}

test('server-rendered confirmation has a native POST target and complete hidden fields', async () => {
  const { ReviewAction } = await load('components/review-action.tsx', {
    'next/navigation': { useRouter: () => ({ refresh() {} }) },
    '@/lib/action-key': await load('lib/action-key.ts'),
    '@/components/ui': { Button: props => React.createElement('button', props) },
    '@/lib/requests': await requests,
  });
  const html = renderToStaticMarkup(React.createElement(ReviewAction, {
    id: requestId, actionKey, kind: 'confirm', label: 'Confirm AI Priority', ai: { priority: 'Emergency', emergency_flag: true },
  }));
  assert.match(html, /<details/);
  assert.match(html, /method="post"/);
  assert.ok(html.includes(`action="/api/requests/${requestId}/review"`));
  assert.match(html, /encType="multipart\/form-data"/);
  for (const [name, value] of Object.entries({ kind: 'confirm', key: actionKey, priority: 'Emergency', flag: 'yes' })) {
    assert.ok(html.includes(`name="${name}" value="${value}"`), `${name} must be present without hydration`);
  }
});

test('native confirmation calls the existing workflow before redirecting to the GM request', async () => {
  const f = await fixture(); const result = await f.submit();
  assert.equal(result.status, 303);
  assert.equal(result.headers.get('location'), `/gm/${requestId}#request-review`);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].name, 'submit_review_action');
  assert.equal(f.calls[0].args.p_actor, actorId);
  assert.equal(f.calls[0].args.p_key, actionKey);
  assert.equal(f.calls[0].args.p_kind, 'confirm');
  assert.equal(f.calls[0].args.p_priority, 'Emergency');
  assert.equal(f.calls[0].args.p_flag, true);
});

test('JavaScript fetch keeps its 204 response contract', async () => {
  const f = await fixture(); assert.equal((await f.submit({ native: false })).status, 204);
});

test('a failed confirmation returns the error rather than a success redirect', async () => {
  const f = await fixture({ rpcError: { code: '55000', message: 'Confirmation must match the latest AI result' } });
  const result = await f.submit(); assert.equal(result.status, 409);
  assert.equal(result.headers.get('location'), null);
  assert.match(await result.text(), /latest AI result/);
});

test('native posting preserves sign-in, GM role and same-origin checks', async () => {
  const signedOut = await fixture({ signedOut: true });
  assert.equal((await signedOut.submit()).status, 401); assert.equal(signedOut.calls.length, 0);
  const student = await fixture({ role: 'student' });
  assert.equal((await student.submit()).status, 403); assert.equal(student.calls.length, 0);
  const crossOrigin = await fixture();
  assert.equal((await crossOrigin.submit({ origin: 'https://other.example' })).status, 403); assert.equal(crossOrigin.calls.length, 0);
});

test('student native review returns to the student request', async () => {
  const f = await fixture({ role: 'student' });
  const result = await f.submit({ kind: 'student_report' });
  assert.equal(result.status, 303);
  assert.equal(result.headers.get('location'), `/requests/${requestId}/review#request-review`);
});
