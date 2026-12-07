/// <reference path="../pb_data/types.d.ts" />
/**
 * Endpoint receptor da Cloud API oficial da Meta (WhatsApp).
 *
 * - GET  /backend/v1/meta/webhook  → handshake: hub.mode=subscribe + hub.verify_token + hub.challenge
 * - POST /backend/v1/meta/webhook  → eventos da Meta: valida X-Hub-Signature-256 (HMAC-SHA256 do corpo bruto)
 *
 * Apenas validação e registro de RECEBIMENTO (receipt com metadados).
 * Nenhum conteúdo de mensagem (text.body, telefone) é gravado em log ou banco.
 * Nenhuma chamada à Graph API, nenhum envio, nenhuma sincronização de histórico.
 *
 * Segredos (definidos no painel, nunca hardcoded):
 *   META_WEBHOOK_VERIFY_TOKEN — token configurado no painel da Meta (definido pelo usuário)
 *   META_APP_SECRET           — App secret usado na assinatura X-Hub-Signature-256
 *
 * v0.0.16: homologação restrita à conta de teste da Meta. Somente eventos
 * vindos da WABA/phone_number_id abaixo são registrados; qualquer outro é
 * respondido com 200 e ignorado (sem persistir), para a Meta não reenviar.
 *
 * v0.0.18: correção da persistência do receipt.
 *   - Causa do bug: dentro do callback de rota da JSVM o banco é acessado via
 *     $app (não existe variável "app" nesse escopo) → "ReferenceError: app is
 *     not defined" e o hook respondia 200 sem gravar.
 *   - Nova semântica de resposta: 200 somente APÓS confirmar a persistência
 *     (ou deduplicar) do evento armazenável; 500 em caso de falha de
 *     persistência, para a Meta reenviar a entrega. Eventos fora do escopo
 *     autorizado continuam recebendo 200 sem gravar.
 *   - Deduplicação por wamid: índice UNIQUE (migração 0065) + checagem prévia;
 *     wamid repetido → 200 sem gravar novamente.
 */

// GET — handshake de verificação da Meta.
routerAdd('GET', '/backend/v1/meta/webhook', (e) => {
  const q = e.request.url.query()

  const mode = q.get('hub.mode') || ''
  const token = q.get('hub.verify_token') || ''
  const challenge = q.get('hub.challenge') || ''

  let expected = ''
  try {
    expected = $secrets.get('META_WEBHOOK_VERIFY_TOKEN') || ''
  } catch (_) {
    expected = ''
  }
  if (expected === '') {
    try {
      expected = $os.getenv('META_WEBHOOK_VERIFY_TOKEN') || ''
    } catch (_) {
      expected = ''
    }
  }

  // Log apenas com metadados — nunca o token informado nem o segredo.
  console.log(
    '[meta/webhook][GET] handshake',
    JSON.stringify({
      mode: mode,
      token_present: token !== '',
      challenge_present: challenge !== '',
      secret_loaded: expected !== '',
    }),
  )

  if (mode !== 'subscribe' || expected === '' || token !== expected) {
    // Log sem o valor do token.
    console.log('[meta/webhook][GET] handshake rejeitado (modo/token inválidos)')
    return e.json(403, { error: 'forbidden' })
  }

  // A Meta espera o challenge como texto puro (text/plain), não JSON.
  return e.string(200, challenge)
})

// POST — eventos assinados pela Meta. Assinatura = "sha256=" + hex(HMAC-SHA256(app_secret, raw_body)).
routerAdd('POST', '/backend/v1/meta/webhook', (e) => {
  // CORPO BRUTO — a assinatura é sempre calculada sobre o raw body, antes de qualquer parse.
  // e.request.body é um ReadCloser (não função) — lê-se com readerToString.
  const rawBody = readerToString(e.request.body)

  const sigHeader = e.request.header.get('X-Hub-Signature-256') || ''

  // Log apenas com metadados.
  console.log(
    '[meta/webhook][POST] recebido',
    JSON.stringify({
      body_bytes: rawBody.length,
      signature_present: sigHeader !== '',
    }),
  )

  // 1) Assinatura ausente → 401 (antes de qualquer outro passo).
  if (sigHeader === '') {
    console.log('[meta/webhook][POST] rejeitado: assinatura ausente')
    return e.json(401, { error: 'missing signature' })
  }

  // 2) Segredo do app — somente no backend, nunca hardcoded.
  let secret = ''
  try {
    secret = $secrets.get('META_APP_SECRET') || ''
  } catch (_) {
    secret = ''
  }
  if (secret === '') {
    try {
      secret = $os.getenv('META_APP_SECRET') || ''
    } catch (_) {
      secret = ''
    }
  }
  if (secret === '') {
    console.error('[meta/webhook][POST] segredo META_APP_SECRET ausente')
    return e.json(500, { error: 'server misconfigured' })
  }

  // 3) HMAC-SHA256 sobre o RAW body, comparação em tempo constante.
  let expected = ''
  try {
    expected = 'sha256=' + $security.hs256(rawBody, secret)
  } catch (err) {
    console.error(
      '[meta/webhook][POST] falha ao calcular HMAC',
      JSON.stringify({ err: String(err) }),
    )
    return e.json(500, { error: 'signature computation failed' })
  }

  if (!$security.equal(sigHeader, expected)) {
    console.log('[meta/webhook][POST] rejeitado: assinatura inválida')
    return e.json(403, { error: 'invalid signature' })
  }

  // v0.0.16 — conta de teste da homologação (IDs públicos da Meta, não são segredos).
  const META_TEST_WABA_ID = '29859593223634148'
  const META_TEST_PHONE_NUMBER_ID = '1497729100099132'

  // 4) Assinatura válida: extrai apenas METADADOS (nunca text.body, nunca telefone em claro)
  // e verifica se o evento pertence à conta de teste da homologação.
  let payload = null
  try {
    payload = JSON.parse(rawBody)
  } catch (_) {
    payload = null
  }

  let object = ''
  let field = ''
  let messages = 0
  let statuses = 0
  let firstWamid = ''
  let firstType = ''
  let firstStatus = ''
  let senderPhoneHash = ''
  let matchedTestAccount = false

  if (payload && typeof payload === 'object') {
    object = String(payload.object || '')
    const entry = Array.isArray(payload.entry) ? payload.entry : []
    for (let ei = 0; ei < entry.length; ei++) {
      const en = entry[ei]
      if (!en || typeof en !== 'object') continue
      // entry[].id = WABA ID (Messaging Account) do evento.
      if (String(en.id || '') === META_TEST_WABA_ID) {
        matchedTestAccount = true
      }
      const changes = Array.isArray(en.changes) ? en.changes : []
      for (let ci = 0; ci < changes.length; ci++) {
        const ch = changes[ci]
        if (!ch || typeof ch !== 'object') continue
        if (field === '' && String(ch.field || '') !== '') {
          field = String(ch.field || '')
        }
        const value = ch.value
        if (value && typeof value === 'object') {
          const meta = value.metadata
          if (meta && typeof meta === 'object') {
            if (String(meta.phone_number_id || '') === META_TEST_PHONE_NUMBER_ID) {
              matchedTestAccount = true
            }
          }
          const msgs = Array.isArray(value.messages) ? value.messages : []
          const stats = Array.isArray(value.statuses) ? value.statuses : []
          if (messages === 0 && msgs.length > 0) messages = msgs.length
          if (statuses === 0 && stats.length > 0) statuses = stats.length
          if (msgs.length > 0 && msgs[0] && typeof msgs[0] === 'object' && firstWamid === '') {
            firstWamid = String(msgs[0].id || '')
            firstType = String(msgs[0].type || '')
            // Hash do remetente: permite deduplicar sem expor o número.
            senderPhoneHash = $security.sha256(String(msgs[0].from || ''))
          }
          if (stats.length > 0 && stats[0] && typeof stats[0] === 'object') {
            if (firstStatus === '') firstStatus = String(stats[0].status || '')
            if (!firstWamid) firstWamid = String(stats[0].id || '')
          }
        }
      }
    }
  }

  // 4b) Homologação restrita: fora da conta de teste → 200 imediato, sem persistir
  // (responder 200 evita que a Meta repasse a entrega indefinidamente).
  if (!matchedTestAccount) {
    console.log(
      '[meta/webhook][POST] evento ignorado (fora da conta de teste)',
      JSON.stringify({
        object: object,
        field: field,
        messages: messages,
        statuses: statuses,
      }),
    )
    return e.json(200, { received: true, ignored: true })
  }

  if (!payload || typeof payload !== 'object') {
    // Payload assinado mas ilegível — nada a extrair; 200 sem registro.
    console.log('[meta/webhook][POST] payload ilegível, 200 sem registro')
    return e.json(200, { received: true, ignored: true })
  }

  // 5) Registro mínimo de recebimento: somente metadados (wamid, tipo, status, contagens).
  // NENHUM conteúdo de mensagem é gravado (processamento real virá em etapa futura).
  //
  // CORREÇÃO v0.0.18: o bug "ReferenceError: app is not defined" vinha daqui —
  // o callback usava `app` (inexistente no escopo do callback da JSVM); a
  // referência correta do banco é `$app`. Toda a lógica permanece inline
  // (regra do projeto: callbacks da JSVM não acessam símbolos de nível superior).
  //
  // Semântica de resposta (v0.0.18):
  //   - 200 só depois de GRAVAR o evento (ou confirmar duplicado por wamid);
  //   - 500 em qualquer falha de persistência → a Meta reenvia a entrega;
  //   - eventos fora do escopo autorizado: 200 sem gravar (bloco 4b acima).
  const eventType = statuses > 0 ? 'status' : messages > 0 ? 'message' : 'other'

  // 5a) Deduplicação por wamid: checagem prévia antes de gravar. Reenvio da
  // mesma mensagem → 200 sem criar segundo registro (o índice UNIQUE da
  // migração 0065 protege contra corrida entre checagem e gravação).
  if (firstWamid !== '') {
    try {
      const dup = $app.findFirstRecordByFilter(
        'meta_webhook_events',
        "wamid = '" + firstWamid.replace(/'/g, "''") + "'",
      )
      if (dup && dup.id) {
        console.log(
          '[meta/webhook][POST] wamid duplicado, 200 sem gravar novamente',
          JSON.stringify({ wamid: firstWamid, event_type: eventType }),
        )
        return e.json(200, { received: true, duplicate: true })
      }
    } catch (_) {
      // "sql: no rows" = não é duplicado; segue para gravar. Outros erros são
      // tolerados aqui — o índice UNIQUE protege a gravação abaixo.
    }
  }

  try {
    const events = $app.findCollectionByNameOrId('meta_webhook_events')
    const rec = new Record(events)
    rec.set('object', object)
    rec.set('field', field)
    rec.set('event_type', eventType)
    rec.set('wamid', firstWamid)
    rec.set('message_type', firstType)
    rec.set('delivery_status', firstStatus)
    rec.set('sender_phone_hash', senderPhoneHash)
    rec.set('sender_display', '***')
    rec.set('messages_count', messages)
    rec.set('statuses_count', statuses)
    rec.set('accepted', true)
    $app.save(rec)

    // Persistência CONFIRMADA — só agora responde 200.
    console.log(
      '[meta/webhook][POST] aceito e gravado',
      JSON.stringify({
        object: object,
        field: field,
        event_type: eventType,
        wamid: firstWamid,
        type: firstType,
        status: firstStatus,
        messages: messages,
        statuses: statuses,
      }),
    )
    return e.json(200, { received: true, stored: true })
  } catch (err) {
    // Falha de persistência → 500 para a Meta reenviar (sem logar conteúdo).
    console.error(
      '[meta/webhook][POST] falha ao registrar receipt (500)',
      JSON.stringify({ err: String(err), event_type: eventType, wamid_present: firstWamid !== '' }),
    )
    return e.json(500, { error: 'persistence failed' })
  }
})
