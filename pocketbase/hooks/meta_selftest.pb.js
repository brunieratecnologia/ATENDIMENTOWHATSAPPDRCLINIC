/// <reference path="../pb_data/types.d.ts" />
/**
 * TEMPORÁRIO — homologação do webhook Meta (etapa 03.03). REMOVER APÓS A HOMOLOGAÇÃO.
 *
 * Executa, de dentro do próprio backend, os testes pendentes contra
 * /backend/v1/meta/webhook (challenge + assinatura X-Hub-Signature-256) e um
 * ping de sanidade em /backend/v1/whatsapp/*.
 *
 * Disparo:
 *   - GET  /backend/v1/meta/selftest  → rota manual (retorno só status/corpos)
 *   - cron "meta_selftest" (a cada minuto) → grava o resultado em _selftest_meta
 *
 * Segredos são lidos do ambiente ($secrets.get, fallback $os.getenv) e NUNCA
 * aparecem na resposta, em logs ou nos registros gravados — só flags booleanas.
 * Payload POST é sintético e o webhook grava apenas metadados.
 */

routerAdd('GET', '/backend/v1/meta/selftest', (e) => {
  let verifyToken = ''
  let appSecret = ''
  try {
    verifyToken = $secrets.get('META_WEBHOOK_VERIFY_TOKEN') || ''
  } catch (_) {
    verifyToken = ''
  }
  if (verifyToken === '') {
    try {
      verifyToken = $os.getenv('META_WEBHOOK_VERIFY_TOKEN') || ''
    } catch (_) {
      verifyToken = ''
    }
  }
  try {
    appSecret = $secrets.get('META_APP_SECRET') || ''
  } catch (_) {
    appSecret = ''
  }
  if (appSecret === '') {
    try {
      appSecret = $os.getenv('META_APP_SECRET') || ''
    } catch (_) {
      appSecret = ''
    }
  }

  const results = []
  const proto = e.request.header.get('X-Forwarded-Proto') || 'https'
  const base = proto + '://' + e.request.host

  // ---- Teste (a): GET challenge com token correto ----------------------------
  const challenge = '1158201444'
  let resA = { status: 0, body: '', err: '' }
  try {
    const r = $http.send({
      url:
        base +
        '/backend/v1/meta/webhook?hub.mode=subscribe&hub.verify_token=' +
        encodeURIComponent(verifyToken) +
        '&hub.challenge=' +
        challenge,
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      timeout: 15,
    })
    resA.status = r.statusCode
    resA.body = String(r.raw || '')
  } catch (err) {
    resA.err = String(err)
  }
  results.push({
    test: 'a_get_challenge_token_correto',
    status: resA.status,
    body: resA.body,
    err: resA.err,
  })

  // ---- Teste (b): POST com assinatura válida ---------------------------------
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'HOMOLOG',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '0000', phone_number_id: '0000' },
              contacts: [{ profile: { name: 'Homologacao' }, wa_id: '5500000000000' }],
              messages: [
                {
                  from: '5500000000000',
                  id: 'wamid.HOMOLOGTEST01',
                  timestamp: '1700000000',
                  type: 'text',
                  text: { body: 'payload sintetico de homologacao (nao e mensagem real)' },
                },
              ],
            },
          },
        ],
      },
    ],
  }
  const rawBody = JSON.stringify(payload)

  let resB = { status: 0, body: '', err: '' }
  try {
    const validSig = 'sha256=' + $security.hs256(rawBody, appSecret)
    const r = $http.send({
      url: base + '/backend/v1/meta/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': validSig,
      },
      body: rawBody,
      timeout: 15,
    })
    resB.status = r.statusCode
    resB.body = String(r.raw || '')
  } catch (err) {
    resB.err = String(err)
  }
  results.push({
    test: 'b_post_assinatura_valida',
    status: resB.status,
    body: resB.body,
    err: resB.err,
  })

  // ---- Teste (c): POST com assinatura inválida -------------------------------
  let resC = { status: 0, body: '', err: '' }
  try {
    const badSig = 'sha256=' + '0000000000000000000000000000000000000000000000000000000000000000'
    const r = $http.send({
      url: base + '/backend/v1/meta/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': badSig,
      },
      body: rawBody,
      timeout: 15,
    })
    resC.status = r.statusCode
    resC.body = String(r.raw || '')
  } catch (err) {
    resC.err = String(err)
  }
  results.push({
    test: 'c_post_assinatura_invalida',
    status: resC.status,
    body: resC.body,
    err: resC.err,
  })

  // ---- Teste (d): sanidade — rota whatsapp/* segue viva ----------------------
  let resD = { status: 0, body: '', err: '' }
  try {
    const r = $http.send({
      url: base + '/backend/v1/whatsapp/debug-webhook',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      timeout: 15,
    })
    resD.status = r.statusCode
    resD.body = String(r.raw || '')
  } catch (err) {
    resD.err = String(err)
  }
  results.push({
    test: 'd_whatsapp_route_viva',
    status: resD.status,
    body: resD.body,
    err: resD.err,
  })

  // Nenhum segredo na resposta — apenas se estavam carregados.
  return e.json(200, {
    secrets_loaded: {
      verify_token: verifyToken !== '',
      app_secret: appSecret !== '',
    },
    results: results,
  })
})

cronAdd('meta_selftest', '* * * * *', () => {
  let verifyToken = ''
  let appSecret = ''
  try {
    verifyToken = $secrets.get('META_WEBHOOK_VERIFY_TOKEN') || ''
  } catch (_) {
    verifyToken = ''
  }
  if (verifyToken === '') {
    try {
      verifyToken = $os.getenv('META_WEBHOOK_VERIFY_TOKEN') || ''
    } catch (_) {
      verifyToken = ''
    }
  }
  try {
    appSecret = $secrets.get('META_APP_SECRET') || ''
  } catch (_) {
    appSecret = ''
  }
  if (appSecret === '') {
    try {
      appSecret = $os.getenv('META_APP_SECRET') || ''
    } catch (_) {
      appSecret = ''
    }
  }

  const results = []
  const base = 'https://conectado-whatsapp-app-copy-clone-clone-28361.shrd01.internal.goskip.dev'

  // ---- Teste (a): GET challenge com token correto ----------------------------
  const challenge = '1158201444'
  let resA = { status: 0, body: '', err: '' }
  try {
    const r = $http.send({
      url:
        base +
        '/backend/v1/meta/webhook?hub.mode=subscribe&hub.verify_token=' +
        encodeURIComponent(verifyToken) +
        '&hub.challenge=' +
        challenge,
      method: 'GET',
      headers: { 'Content-Type': 'application/json' },
      timeout: 15,
    })
    resA.status = r.statusCode
    resA.body = String(r.raw || '')
  } catch (err) {
    resA.err = String(err)
  }
  results.push({
    test: 'a_get_challenge_token_correto',
    status: resA.status,
    body: resA.body,
    err: resA.err,
  })

  // ---- Teste (b): POST com assinatura válida ---------------------------------
  const payload = {
    object: 'whatsapp_business_account',
    entry: [
      {
        id: 'HOMOLOG',
        changes: [
          {
            field: 'messages',
            value: {
              messaging_product: 'whatsapp',
              metadata: { display_phone_number: '0000', phone_number_id: '0000' },
              contacts: [{ profile: { name: 'Homologacao' }, wa_id: '5500000000000' }],
              messages: [
                {
                  from: '5500000000000',
                  id: 'wamid.HOMOLOGTEST01',
                  timestamp: '1700000000',
                  type: 'text',
                  text: { body: 'payload sintetico de homologacao (nao e mensagem real)' },
                },
              ],
            },
          },
        ],
      },
    ],
  }
  const rawBody = JSON.stringify(payload)

  let resB = { status: 0, body: '', err: '' }
  try {
    const validSig = 'sha256=' + $security.hs256(rawBody, appSecret)
    const r = $http.send({
      url: base + '/backend/v1/meta/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': validSig,
      },
      body: rawBody,
      timeout: 15,
    })
    resB.status = r.statusCode
    resB.body = String(r.raw || '')
  } catch (err) {
    resB.err = String(err)
  }
  results.push({
    test: 'b_post_assinatura_valida',
    status: resB.status,
    body: resB.body,
    err: resB.err,
  })

  // ---- Teste (c): POST com assinatura inválida -------------------------------
  let resC = { status: 0, body: '', err: '' }
  try {
    const badSig = 'sha256=' + '0000000000000000000000000000000000000000000000000000000000000000'
    const r = $http.send({
      url: base + '/backend/v1/meta/webhook',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': badSig,
      },
      body: rawBody,
      timeout: 15,
    })
    resC.status = r.statusCode
    resC.body = String(r.raw || '')
  } catch (err) {
    resC.err = String(err)
  }
  results.push({
    test: 'c_post_assinatura_invalida',
    status: resC.status,
    body: resC.body,
    err: resC.err,
  })

  // ---- Teste (d): sanidade — rota whatsapp/* segue viva ----------------------
  let resD = { status: 0, body: '', err: '' }
  try {
    const r = $http.send({
      url: base + '/backend/v1/whatsapp/debug-webhook',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
      timeout: 15,
    })
    resD.status = r.statusCode
    resD.body = String(r.raw || '')
  } catch (err) {
    resD.err = String(err)
  }
  results.push({
    test: 'd_whatsapp_route_viva',
    status: resD.status,
    body: resD.body,
    err: resD.err,
  })

  // Grava apenas status HTTP + corpos (nunca segredos) em _selftest_meta.
  try {
    const col = $app.findCollectionByNameOrId('selftestmeta_tmp')
    const old = $app.findRecordsByFilter('selftestmeta_tmp', 'id != ""', '-created', 500, 0)
    for (let i = 0; i < old.length; i++) {
      $app.delete(old[i])
    }
    const rec = new Record(col)
    rec.set('secrets_verify', verifyToken !== '')
    rec.set('secrets_secret', appSecret !== '')
    for (let i = 0; i < results.length; i++) {
      const r = results[i]
      const suffix = r.test.charAt(0)
      rec.set('status_' + suffix, r.status)
      rec.set('body_' + suffix, String(r.body || '').slice(0, 400))
      rec.set('err_' + suffix, String(r.err || '').slice(0, 400))
    }
    $app.save(rec)
  } catch (err) {
    console.error('[meta/selftest] falha ao gravar resultado', String(err))
  }
})
