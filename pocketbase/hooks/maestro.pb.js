/// <reference path="../pb_data/types.d.ts" />
/**
 * Integração com o "Maestro" (sistema externo de agendamentos) — homologação.
 *
 * Rotas:
 *   POST /backend/v1/maestro/send     → cria registro pending em maestro_events,
 *                                       faz POST autenticado ao webhook do Maestro
 *                                       (header X-Webhook-Secret) com o contrato
 *                                       {request_id, conversation_id, patient,
 *                                        message{text,received_at}, conversation_state}
 *                                       e atualiza o status.
 *   POST /backend/v1/maestro/callback → recebe a resposta assíncrona do Maestro
 *                                       {request_id, conversation_id, status, reply,
 *                                        conversation_state, actions, needs_human}.
 *                                       Grava, CONFIRMA a gravação no banco e só então
 *                                       responde 200. 401 sem segredo, 400 payload
 *                                       inválido, 404 request_id desconhecido, 409
 *                                       duplicado/conversation_id divergente.
 *   GET  /backend/v1/maestro/ping     → teste MANUAL do callback (não é cron/job
 *                                       agendado; só roda ao clicar no botão da UI).
 *
 * Segredos (NUNCA em payload, resposta, log ou código):
 *   DRCLINIC_WEBHOOK_URL     — URL do webhook do Maestro (já cadastrado)
 *   DRCLINIC_WEBHOOK_SECRET  — valor do header X-Webhook-Secret (já cadastrado)
 *   DRCLINIC_CALLBACK_SECRET — validado no callback (cadastrar no painel; enquanto
 *                              ausente, callback responde 500 "server misconfigured")
 *
 * Importante: cada handler roda em uma VM JSVM isolada — nenhuma função/variável
 * de nível superior é compartilhada; toda a lógica fica inline em cada handler.
 */

// POST /backend/v1/maestro/send — envia mensagem fictícia ao webhook do Maestro.
routerAdd('POST', '/backend/v1/maestro/send', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) {
    throw new UnauthorizedError('Não autorizado')
  }

  const body = e.requestInfo().body || {}
  const message = String(body.message || '').trim()
  if (message === '') {
    throw new BadRequestError('Campo "message" é obrigatório (mensagem fictícia)')
  }
  if (message.length > 2000) {
    throw new BadRequestError('Mensagem excede 2000 caracteres')
  }

  // Segredos lidos inline — fallback $secrets.get → $os.getenv.
  let webhookUrl = ''
  let webhookSecret = ''
  try {
    webhookUrl = $secrets.get('DRCLINIC_WEBHOOK_URL') || ''
  } catch (_) {}
  if (webhookUrl === '') {
    try {
      webhookUrl = $os.getenv('DRCLINIC_WEBHOOK_URL') || ''
    } catch (_) {}
  }
  try {
    webhookSecret = $secrets.get('DRCLINIC_WEBHOOK_SECRET') || ''
  } catch (_) {}
  if (webhookSecret === '') {
    try {
      webhookSecret = $os.getenv('DRCLINIC_WEBHOOK_SECRET') || ''
    } catch (_) {}
  }

  if (webhookUrl === '' || webhookSecret === '') {
    console.error(
      '[maestro/send] segredos ausentes',
      JSON.stringify({
        webhook_url_loaded: webhookUrl !== '',
        webhook_secret_loaded: webhookSecret !== '',
      }),
    )
    return e.json(500, { error: 'server misconfigured' })
  }

  // account_id a partir do membership do usuário.
  let accountId = ''
  try {
    const member = $app.findFirstRecordByFilter('account_members', 'user_id = {:userId}', {
      userId: auth.id,
    })
    accountId = member.getString('account_id')
  } catch (_) {}

  const requestId =
    'req_' + auth.id.slice(0, 8) + '_' + Date.now() + '_' + Math.floor(Math.random() * 100000)
  // conversation_id sintético de homologação — nenhum paciente/conversa real.
  const conversationId = 'homolog_' + requestId

  // Registra como pending ANTES do envio (índice único em request_id).
  const col = $app.findCollectionByNameOrId('maestro_events')
  const rec = new Record(col)
  rec.set('user_id', auth.id)
  if (accountId !== '') rec.set('account_id', accountId)
  rec.set('request_id', requestId)
  rec.set('conversation_id', conversationId)
  rec.set('message', message)
  rec.set('status', 'pending')
  $app.save(rec)

  const receivedAt = new Date().toISOString()

  // POST autenticado ao webhook do Maestro. Contrato: dados FICTÍCIOS apenas.
  // O header X-Webhook-Secret NUNCA aparece no payload, resposta ou log; a URL
  // de callback também não é enviada no payload.
  let res
  try {
    res = $http.send({
      url: webhookUrl,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Webhook-Secret': webhookSecret,
      },
      body: JSON.stringify({
        request_id: requestId,
        conversation_id: conversationId,
        patient: {
          name: 'Paciente Fictício Homologação',
          phone: '+5511900000000',
          is_fictitious: true,
        },
        message: {
          text: message,
          received_at: receivedAt,
        },
        conversation_state: {
          stage: 'novo_contato',
          modality: 'consulta',
          proposed_slot: null,
        },
      }),
      timeout: 15,
    })
  } catch (err) {
    rec.set('status', 'error')
    rec.set('error', String(err).slice(0, 1000))
    $app.save(rec)
    console.error('[maestro/send] falha na chamada HTTP', JSON.stringify({ request_id: requestId }))
    return e.json(502, { error: 'webhook unreachable', request_id: requestId, status: 'error' })
  }

  // 2xx = o Maestro aceitou → aguardando resposta assíncrona (processing).
  const accepted = res.statusCode >= 200 && res.statusCode <= 299
  rec.set('status', accepted ? 'processing' : 'error')
  rec.set('response_status', res.statusCode)
  if (!accepted) {
    let errBody = ''
    try {
      errBody = res.body ? new TextDecoder().decode(res.body) : ''
    } catch (_) {}
    rec.set('error', ('HTTP ' + res.statusCode + ': ' + errBody).slice(0, 1000))
  }
  $app.save(rec)

  console.log(
    '[maestro/send] enviada',
    JSON.stringify({
      request_id: requestId,
      conversation_id: conversationId,
      http_status: res.statusCode,
    }),
  )

  return e.json(200, {
    id: rec.id,
    request_id: requestId,
    conversation_id: conversationId,
    status: accepted ? 'processing' : 'error',
    webhook_http_status: res.statusCode,
  })
})

// POST /backend/v1/maestro/callback — resposta assíncrona do Maestro.
routerAdd('POST', '/backend/v1/maestro/callback', (e) => {
  // Segredo do callback lido inline ($secrets.get → fallback $os.getenv).
  let expected = ''
  try {
    expected = $secrets.get('DRCLINIC_CALLBACK_SECRET') || ''
  } catch (_) {}
  if (expected === '') {
    try {
      expected = $os.getenv('DRCLINIC_CALLBACK_SECRET') || ''
    } catch (_) {}
  }
  if (expected === '') {
    console.error('[maestro/callback] segredo DRCLINIC_CALLBACK_SECRET ausente')
    return e.json(500, { error: 'server misconfigured' })
  }

  const provided = e.request.header.get('X-Webhook-Secret') || ''
  if (provided === '' || !$security.equal(provided, expected)) {
    console.log('[maestro/callback] rejeitado: segredo ausente ou inválido')
    return e.json(401, { error: 'unauthorized' })
  }

  // Lê o corpo UMA única vez (stream não pode ser relido).
  let rawBody = ''
  let payload = null
  try {
    rawBody = readerToString(e.request.body)
    payload = JSON.parse(rawBody)
  } catch (_) {
    payload = null
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return e.json(400, { error: 'invalid json body' })
  }

  // O segredo do callback nunca deve trafegar no payload.
  if (typeof payload.secret === 'string' && payload.secret !== '') {
    console.log('[maestro/callback] rejeitado: payload contém campo secret')
    return e.json(400, { error: 'secret must not be sent in payload' })
  }

  const requestId = typeof payload.request_id === 'string' ? payload.request_id.trim() : ''
  const conversationId =
    typeof payload.conversation_id === 'string' ? payload.conversation_id.trim() : ''
  if (requestId === '' || conversationId === '') {
    return e.json(400, { error: 'request_id e conversation_id são obrigatórios' })
  }

  // Validação do contrato de retorno (campos opcionais, mas tipados).
  if (
    payload.status !== undefined &&
    payload.status !== null &&
    typeof payload.status !== 'string'
  ) {
    return e.json(400, { error: 'status inválido' })
  }
  const remoteStatus =
    typeof payload.status === 'string' && payload.status.trim() !== ''
      ? payload.status.trim().toLowerCase()
      : 'completed'
  let finalStatus = ''
  if (['completed', 'ok', 'success', 'done'].indexOf(remoteStatus) !== -1) {
    finalStatus = 'completed'
  } else if (['error', 'failed'].indexOf(remoteStatus) !== -1) {
    finalStatus = 'error'
  } else {
    return e.json(400, { error: 'status não reconhecido' })
  }
  if (payload.reply !== undefined && payload.reply !== null && typeof payload.reply !== 'string') {
    return e.json(400, { error: 'reply inválido' })
  }
  if (
    payload.conversation_state !== undefined &&
    payload.conversation_state !== null &&
    (typeof payload.conversation_state !== 'object' || Array.isArray(payload.conversation_state))
  ) {
    return e.json(400, { error: 'conversation_state inválido' })
  }
  if (
    payload.actions !== undefined &&
    payload.actions !== null &&
    !Array.isArray(payload.actions)
  ) {
    return e.json(400, { error: 'actions inválido' })
  }
  if (
    payload.needs_human !== undefined &&
    payload.needs_human !== null &&
    typeof payload.needs_human !== 'boolean'
  ) {
    return e.json(400, { error: 'needs_human inválido' })
  }

  // Correspondência request_id ↔ conversation_id.
  let rec
  try {
    rec = $app.findFirstRecordByFilter('maestro_events', 'request_id = {:rid}', { rid: requestId })
  } catch (_) {
    console.log(
      '[maestro/callback] request_id desconhecido',
      JSON.stringify({ request_id: requestId }),
    )
    return e.json(404, { error: 'unknown request_id' })
  }

  if (rec.getString('conversation_id') !== conversationId) {
    console.log(
      '[maestro/callback] conversation_id não corresponde',
      JSON.stringify({ request_id: requestId }),
    )
    return e.json(409, { error: 'conversation_id mismatch' })
  }

  // Recusa duplicados: qualquer estado terminal já gravado.
  const currentStatus = rec.getString('status')
  if (currentStatus === 'completed' || currentStatus === 'error') {
    console.log(
      '[maestro/callback] resposta duplicada recusada',
      JSON.stringify({ request_id: requestId }),
    )
    return e.json(409, { error: 'duplicate response for request_id' })
  }

  // Conteúdo gravado: campos validados, serializados (máx. 4000 chars).
  const stored = {
    status: finalStatus,
    reply: typeof payload.reply === 'string' ? payload.reply : null,
    conversation_state: payload.conversation_state || null,
    actions: Array.isArray(payload.actions) ? payload.actions : [],
    needs_human: payload.needs_human === true,
  }
  const responseBody = JSON.stringify(stored).slice(0, 4000)
  const errorText =
    finalStatus === 'error' ? String(payload.reply || 'Maestro retornou erro').slice(0, 1000) : ''

  rec.set('status', finalStatus)
  rec.set('response_body', responseBody)
  rec.set('response_status', 200)
  rec.set('error', errorText)
  try {
    $app.save(rec)
  } catch (err) {
    console.error('[maestro/callback] falha ao gravar', JSON.stringify({ request_id: requestId }))
    return e.json(500, { error: 'persist failed' })
  }

  // Confirma a gravação no banco antes de responder 200.
  let confirmed = null
  try {
    confirmed = $app.findRecordById('maestro_events', rec.id)
  } catch (_) {
    confirmed = null
  }
  if (
    !confirmed ||
    confirmed.getString('status') !== finalStatus ||
    confirmed.getString('response_body') !== responseBody
  ) {
    console.error(
      '[maestro/callback] gravação não confirmada',
      JSON.stringify({ request_id: requestId }),
    )
    return e.json(500, { error: 'persist not confirmed' })
  }

  console.log(
    '[maestro/callback] resposta gravada e confirmada',
    JSON.stringify({ request_id: requestId, conversation_id: conversationId, status: finalStatus }),
  )
  return e.json(200, { received: true, request_id: requestId, status: finalStatus })
})

// GET /backend/v1/maestro/ping — TESTE MANUAL do callback (não é cron/job
// agendado; executa apenas quando o botão da UI é acionado). Faz chamadas
// locais ao próprio callback com e sem o header, e repete com o header para
// forçar o caminho duplicado. Retorna apenas status HTTP — nunca valores.
routerAdd('GET', '/backend/v1/maestro/ping', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) {
    throw new UnauthorizedError('Não autorizado')
  }

  let expected = ''
  try {
    expected = $secrets.get('DRCLINIC_CALLBACK_SECRET') || ''
  } catch (_) {}
  if (expected === '') {
    try {
      expected = $os.getenv('DRCLINIC_CALLBACK_SECRET') || ''
    } catch (_) {}
  }
  if (expected === '') {
    return e.json(200, { callback_secret_loaded: false, can_test: false })
  }

  const col = $app.findCollectionByNameOrId('maestro_events')
  const requestId = 'ping_' + auth.id.slice(0, 8) + '_' + Date.now()
  const conversationId = 'homolog_' + requestId
  const rec = new Record(col)
  rec.set('user_id', auth.id)
  rec.set('request_id', requestId)
  rec.set('conversation_id', conversationId)
  rec.set('message', '(ping interno de validação do callback — não enviado ao Maestro)')
  rec.set('status', 'pending')
  $app.save(rec)

  const proto = e.request.header.get('X-Forwarded-Proto') || 'https'
  const base = proto + '://' + e.request.host
  const callbackUrl = base + '/backend/v1/maestro/callback'
  const callbackBody = JSON.stringify({
    request_id: requestId,
    conversation_id: conversationId,
    status: 'completed',
    reply: '(ping interno — resposta fictícia)',
    conversation_state: { stage: 'novo_contato', modality: 'consulta', proposed_slot: null },
    actions: [],
    needs_human: false,
  })

  const results = []

  // (1) com header correto → deve aceitar (200)
  let r1 = { status: 0, err: '' }
  try {
    const r = $http.send({
      url: callbackUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': expected },
      body: callbackBody,
      timeout: 15,
    })
    r1.status = r.statusCode
  } catch (err) {
    r1.err = String(err)
  }
  results.push({ test: 'callback_with_valid_secret', status: r1.status, err: r1.err })

  // (2) sem header → deve ser 401
  let r2 = { status: 0, err: '' }
  try {
    const r = $http.send({
      url: callbackUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: callbackBody,
      timeout: 15,
    })
    r2.status = r.statusCode
  } catch (err) {
    r2.err = String(err)
  }
  results.push({ test: 'callback_without_secret', status: r2.status, err: r2.err })

  // (3) duplicado (mesmo request_id já completed) → deve ser 409
  let r3 = { status: 0, err: '' }
  try {
    const r = $http.send({
      url: callbackUrl,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Webhook-Secret': expected },
      body: callbackBody,
      timeout: 15,
    })
    r3.status = r.statusCode
  } catch (err) {
    r3.err = String(err)
  }
  results.push({ test: 'callback_duplicate', status: r3.status, err: r3.err })

  console.log(
    '[maestro/ping] selftest manual concluído',
    JSON.stringify({ user_id: auth.id, tests: results.map((r) => r.test + ':' + r.status) }),
  )

  return e.json(200, { callback_secret_loaded: true, results: results, request_id: requestId })
})
