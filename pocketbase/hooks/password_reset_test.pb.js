// Endpoint de homologação: dispara o fluxo NATIVO de redefinição de senha do
// PocketBase para um e-mail informado, para validar a entrega de e-mails.
//
// POST /backend/v1/auth/password-reset-test  { "email": "..." }
// Exige o header X-Test-Key igual ao segredo DRCLINIC_PWRESET_TEST_KEY
// (cadastrado via painel). Sem a chave, responde 401.
//
// Usa apenas a rota nativa /api/collections/users/request-password-reset,
// chamada internamente — nenhum segredo é exposto na resposta.

routerAdd(
  'POST',
  '/backend/v1/auth/password-reset-test',
  (e) => {
    const expected = $os.getenv('DRCLINIC_PWRESET_TEST_KEY') || ''
    if (!expected || e.request.header.get('X-Test-Key') !== expected) {
      return e.json(401, { error: 'chave inválida' })
    }

    let body
    try {
      body = e.requestInfo().body || {}
    } catch (err) {
      body = {}
    }
    const email = String(body.email || '')
      .trim()
      .toLowerCase()
    if (!email) {
      return e.json(400, { error: 'informe o e-mail' })
    }

    const base =
      $os.getenv('PB_INSTANCE_URL') ||
      'http://' + (e.request && e.request.host ? e.request.host : '127.0.0.1:8090')

    const res = $http.send({
      url: base + '/api/collections/users/request-password-reset',
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: email }),
    })

    // 204 = fluxo aceito (com ou sem o e-mail cadastrado, por design nativo)
    console.log(
      '[password-reset-test] status=' + res.status + ' email_set=' + (email ? 'yes' : 'no'),
    )
    return e.json(200, { ok: res.status >= 200 && res.status < 300, upstream_status: res.status })
  },
  null,
)
