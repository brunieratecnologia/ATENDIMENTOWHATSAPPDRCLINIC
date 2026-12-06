/// <reference path="../pb_data/types.d.ts" />
/**
 * Integração com o "Maestro" (sistema externo de agendamentos) — homologação.
 * v0.0.13: continuidade de conversa e isolamento entre pacientes.
 *
 * Rotas:
 *   POST /backend/v1/maestro/send     → cria registro pending em maestro_events,
 *                                       faz POST autenticado ao webhook do Maestro
 *                                       (header X-Webhook-Secret) com o contrato
 *                                       {request_id, conversation_id, patient,
 *                                        message{text,received_at}, conversation_state}
 *                                       e atualiza o status.
 *                                       v0.0.13: o corpo pode trazer patient_key e
 *                                       conversation_id. O conversation_id é gerado
 *                                       uma única vez por conversa e REUTILIZADO em
 *                                       todas as mensagens seguintes do mesmo paciente;
 *                                       o conversation_state gravado pela última
 *                                       resposta do Maestro é recuperado e reenviado.
 *                                       v0.0.14: o nome informado pelo paciente é
 *                                       extraído da mensagem e persistido (coluna
 *                                       patient_name) e reenviado em patient.name
 *                                       nas mensagens seguintes.
 *   POST /backend/v1/maestro/callback → recebe a resposta assíncrona do Maestro
 *                                       {request_id, conversation_id, status, reply,
 *                                        conversation_state, actions, needs_human}.
 *                                       Grava, CONFIRMA a gravação no banco e só então
 *                                       responde 200. 401 sem segredo, 400 payload
 *                                       inválido, 404 request_id desconhecido, 409
 *                                       duplicado/conversation_id divergente.
 *                                       v0.0.13: persiste conversation_state no
 *                                       registro (coluna própria) e atualiza o estado
 *                                       da conversa de forma CONDICIONAL (transação
 *                                       com revalidação do último evento — uma
 *                                       resposta atrasada ou concorrente não sobrescreve
 *                                       um estado mais recente da mesma conversa).
 *                                       v0.0.14: quando o Maestro devolve o nome no
 *                                       retorno (payload.patient.name), persiste em
 *                                       patient_name — nunca apaga um nome já gravado.
 *   GET  /backend/v1/maestro/ping     → teste MANUAL do callback (não é cron/job
 *                                       agendado; só roda ao clicar no botão da UI).
 *
 * Segredos (NUNCA em payload, resposta, log ou código):
 *   DRCLINIC_WEBHOOK_URL     — URL do webhook do Maestro (já cadastrado)
 *   DRCLINIC_WEBHOOK_SECRET  — valor do header X-Webhook-Secret (já cadastrado)
 *   DRCLINIC_CALLBACK_SECRET — validado no callback (cadastrado no painel)
 *
 * v0.0.14: nome do paciente no contexto da conversa. O conversation_state do
 * Maestro não traz o nome — ele é extraído da própria mensagem do paciente
 * (padrões "Meu nome é X", "sou o/a X", "chamo-me X", "me chamo X") e
 * persistido na coluna patient_name do registro (mig. 0063). Nas mensagens
 * seguintes, o nome vem do contexto da conversa (último patient_name gravado)
 * e vai em patient.name — nunca um nome fixo. O callback também persiste
 * patient_name quando o Maestro o devolve (payload.patient.name), sem nunca
 * deixar o campo vazio depois de preenchido.
 *
 * Importante: cada handler roda em uma VM JSVM isolada — nenhuma função/variável
 * de nível superior é compartilhada; toda a lógica fica inline em cada handler.
 */

// v0.0.15: CORREÇÃO da extração do nome. Na v0.0.14 o trecho do nome era um
// GRUPO NÃO CAPTURADOR ("(?:...)"), e todas as alternativas dos padrões também
// eram — o regex compilado não tinha nenhum grupo de captura, m[1] era sempre
// undefined e NADA era extraído (evidência: todos os registros com
// patient_name vazio e log has_name:false). Agora o trecho do nome é um grupo
// CAPTURADOR — o grupo 1 de cada padrão é o nome em si. Limite: ~30 chars.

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

  // v0.0.13 — paciente fictício (A/B) e conversa selecionada na tela.
  const patientKey = String(body.patient_key || '').trim()
  if (patientKey !== 'A' && patientKey !== 'B') {
    throw new BadRequestError('Campo "patient_key" inválido — use "A" ou "B" (pacientes fictícios)')
  }
  const requestedConversationId = String(body.conversation_id || '').trim()
  if (requestedConversationId.length > 200) {
    throw new BadRequestError('conversation_id excede 200 caracteres')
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

  // Paciente fictício por chave — nenhum dado real. O NOME nunca é fixo: parte
  // vazio e só é enviado se existir no contexto da conversa (v0.0.14).
  let patientPhone = '+5511900000000'
  if (patientKey === 'B') {
    patientPhone = '+5511900000001'
  }

  // v0.0.14 — nome do paciente extraído da própria mensagem (inline: a VM JSVM
  // não compartilha funções de nível superior entre handlers). Tolerante a
  // acentos, pontuação final e maiúsculas. Só casa a APRESENTAÇÃO do nome —
  // "confirme meu nome" ou "atualize meu cadastro" não extraem nada.
  // Grupo CAPTURADOR (grupo 1 = o nome). Cada alternativa dos prefixos também é
  // não capturadora — só o trecho do nome captura. Limite prático: ~30 chars.
  const NAME_WORD = "([A-Za-zÀ-ÖØ-öø-ÿ]{2,}(?:['’ ][A-Za-zÀ-ÖØ-öø-ÿ]{2,}){0,4})"
  const NAME_PATTERNS = [
    new RegExp('meu nome (?:e|é|eh)\\s+' + NAME_WORD, 'i'),
    new RegExp('(?:^|\\s)(?:sou o|sou a|aqui (?:e|é) o|aqui (?:e|é) a)\\s+' + NAME_WORD, 'i'),
    new RegExp('(?:me|meu) chamo\\s+' + NAME_WORD, 'i'),
    new RegExp('chamo-me\\s+' + NAME_WORD, 'i'),
    new RegExp('pode me chamar de\\s+' + NAME_WORD, 'i'),
  ]
  function extractPatientNameInline(text) {
    if (!text) return ''
    for (let p = 0; p < NAME_PATTERNS.length; p++) {
      const m = text.match(NAME_PATTERNS[p])
      if (m && m[1]) {
        const name = m[1]
          .trim()
          .replace(/[.,!?;:]+$/, '')
          .slice(0, 30)
          .trim()
        if (name.length >= 2 && name.length <= 30) return name
      }
    }
    return ''
  }

  // ── Transação: gera/recupera conversation_id e lê o último estado e o último
  // nome da conversa de forma atômica (duas mensagens simultâneas não corrompem
  // o histórico).
  let requestId = ''
  let conversationId = ''
  let conversationState = null
  let contextName = ''
  let sentAt = ''

  $app.runInTransaction((txApp) => {
    // (1) conversation_id: se a tela mandou um, valida que pertence ao MESMO
    // usuário e paciente (isolamento); se não, gera um novo.
    if (requestedConversationId !== '') {
      let last
      try {
        last = txApp.findFirstRecordByFilter(
          'maestro_events',
          'conversation_id = {:cid} && user_id = {:uid} && patient_key = {:pk}',
          { cid: requestedConversationId, uid: auth.id, pk: patientKey },
        )
        conversationId = last.getString('conversation_id')
      } catch (_) {
        throw new BadRequestError('conversation_id desconhecido para este paciente/usuário')
      }
    } else {
      requestId =
        'req_' + auth.id.slice(0, 8) + '_' + Date.now() + '_' + Math.floor(Math.random() * 100000)
      conversationId = 'conv_' + patientKey.toLowerCase() + '_' + requestId
    }

    // (2) último estado e último nome da conversa (do registro mais recente que
    // os tenha — estado gravado pelo callback, nome por envio/callback).
    // Ordena por created DESC, empate → id DESC.
    try {
      const rows = txApp.findRecordsByFilter(
        'maestro_events',
        'conversation_id = {:cid} && user_id = {:uid} && patient_key = {:pk}',
        '-created,id',
        20,
        0,
        { cid: conversationId, uid: auth.id, pk: patientKey },
      )
      for (let i = 0; i < rows.length; i++) {
        if (conversationState === null) {
          const rawState = rows[i].getString('conversation_state')
          if (rawState !== '') {
            try {
              const parsed = JSON.parse(rawState)
              if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                conversationState = parsed
              }
            } catch (_) {}
          }
        }
        if (contextName === '') {
          const rawName = rows[i].getString('patient_name')
          if (rawName !== '') contextName = rawName
        }
        if (conversationState !== null && contextName !== '') break
      }
    } catch (_) {
      // Primeira mensagem da conversa — sem estado anterior.
      conversationState = null
      contextName = ''
    }

    // (3) nome extraído da PRÓPRIA mensagem sobrepõe o contexto (o paciente
    // acabou de corrigir o nome) — tolerante a acento/pontuação/maiúsculas.
    const extractedName = extractPatientNameInline(message)
    if (extractedName !== '') {
      contextName = extractedName
    }

    // (4) request_id sempre NOVO para cada mensagem (nunca reutilizado).
    if (requestId === '') {
      requestId =
        'req_' + auth.id.slice(0, 8) + '_' + Date.now() + '_' + Math.floor(Math.random() * 100000)
    }
    if (requestId === conversationId || requestId.length === 0) {
      throw new BadRequestError('Falha ao gerar request_id único')
    }

    // (5) registra pending dentro da transação (índice único em request_id,
    // garante unicidade mesmo com envios simultâneos). O nome resolvido para
    // ESTA mensagem é persistido na coluna patient_name (mig. 0063) — é dele
    // que as mensagens seguintes da conversa vão recuperar o nome.
    const col = txApp.findCollectionByNameOrId('maestro_events')
    const rec = new Record(col)
    rec.set('user_id', auth.id)
    if (accountId !== '') rec.set('account_id', accountId)
    rec.set('request_id', requestId)
    rec.set('conversation_id', conversationId)
    rec.set('patient_key', patientKey)
    rec.set('patient_name', contextName)
    rec.set('message', message)
    rec.set('status', 'pending')
    txApp.save(rec)
    sentAt = new Date().toISOString()
  })

  const receivedAt = sentAt !== '' ? sentAt : new Date().toISOString()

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
      // v0.0.14 — patient.name: SOMENTE o nome informado pelo paciente e
      // recuperado do contexto da conversa (extraído nesta mensagem ou de uma
      // anterior). Sem nome no contexto, o campo vai vazio — nunca um nome fixo.
      body: JSON.stringify({
        request_id: requestId,
        conversation_id: conversationId,
        patient: {
          name: contextName,
          phone: patientPhone,
          is_fictitious: true,
        },
        message: {
          text: message,
          received_at: receivedAt,
        },
        // Estado da conversa: o último devolvido pelo Maestro nesta conversa,
        // ou um estado inicial quando é a primeira mensagem.
        conversation_state:
          conversationState !== null
            ? conversationState
            : {
                stage: 'novo_contato',
                modality: 'consulta',
                proposed_slot: null,
              },
      }),
      timeout: 15,
    })
  } catch (err) {
    let rec = null
    try {
      rec = $app.findFirstRecordByFilter('maestro_events', 'request_id = {:rid}', {
        rid: requestId,
      })
      rec.set('status', 'error')
      rec.set('error', String(err).slice(0, 1000))
      $app.save(rec)
    } catch (_) {
      rec = null
    }
    console.error('[maestro/send] falha na chamada HTTP', JSON.stringify({ request_id: requestId }))
    return e.json(502, { error: 'webhook unreachable', request_id: requestId, status: 'error' })
  }

  // 2xx = o Maestro aceitou → aguardando resposta assíncrona (processing).
  const accepted = res.statusCode >= 200 && res.statusCode <= 299
  let rec = null
  try {
    rec = $app.findFirstRecordByFilter('maestro_events', 'request_id = {:rid}', { rid: requestId })
  } catch (_) {
    rec = null
  }
  if (rec !== null) {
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
  }

  console.log(
    '[maestro/send] enviada',
    JSON.stringify({
      request_id: requestId,
      conversation_id: conversationId,
      patient_key: patientKey,
      http_status: res.statusCode,
      has_state: conversationState !== null,
      has_name: contextName !== '',
    }),
  )

  return e.json(200, {
    id: rec !== null ? rec.id : '',
    request_id: requestId,
    conversation_id: conversationId,
    patient_key: patientKey,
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

  // v0.0.14 — nome vindo do Maestro (payload.patient.name), se presente. É
  // usado como fallback: só preenche patient_name se o registro ainda não tem
  // um (o nome extraído da própria mensagem do paciente tem precedência).
  let remoteName = ''
  try {
    if (
      payload.patient &&
      typeof payload.patient === 'object' &&
      !Array.isArray(payload.patient) &&
      typeof payload.patient.name === 'string'
    ) {
      remoteName = payload.patient.name.trim().slice(0, 200)
    }
  } catch (_) {
    remoteName = ''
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

  // v0.0.13 — atualização CONDICIONAL dentro de transação: o estado da conversa
  // só é atualizado se NENHUM evento mais recente da mesma conversa já gravou um
  // estado (uma resposta atrasada/concorrente não sobrescreve o estado atual).
  let stateSaved = false
  let nameSaved = false
  try {
    $app.runInTransaction((txApp) => {
      let fresh = null
      try {
        fresh = txApp.findRecordById('maestro_events', rec.id)
      } catch (_) {
        fresh = null
      }
      if (fresh === null) {
        throw new Error('registro desapareceu durante o callback')
      }

      // Revalida duplicado sob transação (proteção contra respostas concorrentes).
      const freshStatus = fresh.getString('status')
      if (freshStatus === 'completed' || freshStatus === 'error') {
        throw new BadRequestError('duplicate response for request_id')
      }

      if (finalStatus === 'completed' && stored.conversation_state !== null) {
        const stateJson = JSON.stringify(stored.conversation_state)
        // É este o evento mais recente da conversa? (por created; empate → id)
        let latest = null
        try {
          const latestRows = txApp.findRecordsByFilter(
            'maestro_events',
            'conversation_id = {:cid}',
            '-created,id',
            1,
            0,
            { cid: conversationId },
          )
          latest = latestRows.length > 0 ? latestRows[0] : null
        } catch (_) {
          latest = null
        }
        if (latest === null || latest.id === fresh.id) {
          fresh.set('conversation_state', stateJson.slice(0, 4000))
          stateSaved = true
        } else {
          console.log(
            '[maestro/callback] estado ignorado: existe evento mais recente na conversa',
            JSON.stringify({ request_id: requestId, conversation_id: conversationId }),
          )
        }
      }

      // Nome: grava se o registro ainda não tem — o nome extraído da própria
      // mensagem (gravado no send) tem precedência sobre o devolvido pelo
      // Maestro. NUNCA apaga um nome já preenchido.
      if (fresh.getString('patient_name') === '' && remoteName !== '') {
        fresh.set('patient_name', remoteName)
        nameSaved = true
      }

      fresh.set('status', finalStatus)
      fresh.set('response_body', responseBody)
      fresh.set('response_status', 200)
      fresh.set('error', errorText)
      txApp.save(fresh)
    })
  } catch (err) {
    console.error(
      '[maestro/callback] falha ao gravar',
      JSON.stringify({ request_id: requestId, err: String(err).slice(0, 200) }),
    )
    // Duplicado detectado dentro da transação.
    if (String(err).indexOf('duplicate response') !== -1) {
      return e.json(409, { error: 'duplicate response for request_id' })
    }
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
    JSON.stringify({
      request_id: requestId,
      conversation_id: conversationId,
      status: finalStatus,
      state_saved: stateSaved,
      name_saved: nameSaved,
    }),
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
  const conversationId = 'pingconv_' + requestId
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
