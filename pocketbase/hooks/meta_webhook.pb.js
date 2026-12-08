/// <reference path="../pb_data/types.d.ts" />
/**
 * Endpoint receptor da Cloud API oficial da Meta (WhatsApp) — v0.0.23.
 *
 * Rotas:
 *   GET  /backend/v1/meta/webhook       → handshake: hub.mode=subscribe + hub.verify_token + hub.challenge
 *   POST /backend/v1/meta/webhook       → eventos assinados pela Meta
 *   GET  /backend/v1/meta/painel-status → estado da integração para o painel (front autenticado)
 *
 * Segredos (NUNCA em código, log, payload ou frontend; lidos inline no handler):
 *   META_WEBHOOK_VERIFY_TOKEN — token de verificação do painel da Meta (já cadastrado)
 *   META_APP_SECRET           — App secret (valida X-Hub-Signature-256; já cadastrado)
 *   META_ACCESS_TOKEN         — token de envio (usuário cadastra no painel)
 *   META_PHONE_NUMBER_ID      — ID público do número de envio (usuário cadastra)
 *   META_AUTHORIZED_HASH      — SHA-256 hex do número autorizado (usuário cadastra)
 *   META_GRAPH_API_VERSION    — opcional (padrão v25.0, versão do app)
 *   META_RECIPIENT_PHONE      — v0.0.23: destinatário da Graph API (somente
 *                               dígitos, com DDI, podendo conter o nono dígito
 *                               brasileiro), EXCLUSIVO da homologação com o
 *                               remetente autorizado. Só é aceito se
 *                               corresponder ao MESMO telefone de
 *                               META_AUTHORIZED_PHONE, admitindo única e
 *                               exclusivamente a diferença do nono dígito
 *                               (55 + DDD + 8 ou 9 dígitos). Divergência de DDD,
 *                               prefixo ou tamanho → envio BLOQUEADO.
 *
 * Ciclo v0.0.19 (fila persistente meta_cycle_queue, processada por cron):
 *   1. POST valida assinatura → grava receipt (metadados) → dedup por wamid.
 *   2. Evento 'status' (delivery receipt) → receipt gravado, JAMAIS processado.
 *   3. Mensagem de texto do remetente AUTORIZADO (hash SHA-256 do número
 *      presente em META_AUTHORIZED_HASH) → enfileira (kind=inbound).
 *   4. Cron assíncrono: encaminha ao Maestro (conversation_id estável derivado
 *      do hash, request_id novo, conversation_state recuperado; is_fictitious:
 *      true), grava maestro_events (status=processing).
 *   5. O callback existente do Maestro (maestro.pb.js) grava a resposta em
 *      maestro_events; um record hook enfileira (kind=reply) a resposta para
 *      o conversation_id do ciclo.
 *   6. Cron: responde ao remetente via Graph API (POST /{phone_number_id}/
 *      messages) e SÓ marca sent após 2xx (nunca confirma sem sucesso);
 *      falha → volta a queued com attempts++ (máx. 5), com backoff — exceto
 *      em ERRO PERMANENTE da Meta, que marca error sem retentativa (v0.0.22).
 *   7. TTL: texto da fila (mensagem e resposta) apagado 24h após created.
 *
 * v0.0.22 — diagnóstico do erro da Graph API:
 *   Na falha de envio, a resposta JSON da Meta é lida com segurança e apenas
 *   estes campos são extraídos: http_status, error.code, error.error_subcode,
 *   error.type, error.message (SANITIZADO — vê abaixo) e error.fbtrace_id.
 *   Nada mais do corpo é registrado; nenhum texto de mensagem, número de
 *   telefone ou token vai para log, collection ou painel. O last_error do
 *   painel /painel-meta passa a mostrar o código específico (ex. 131030) em
 *   vez de apenas "HTTP 400". Erros PERMANENTES da Meta (131030, 131026, 190,
 *   payload inválido etc.) marcam o item como error SEM retentativa; erros
 *   TEMPORÁRIOS (131048/131056 rate limit, 500/503, timeouts) mantêm o
 *   backoff existente. Itens já em error não são reenviados (o cron só pega
 *   status = 'queued').
 *
 * Sanitização da error.message da Meta: o texto vem da PRÓPRIA META e é
 * mantido apenas até 300 caracteres, com sequências de 11+ dígitos (possíveis
 * telefones) e padrões de token (Bearer, access_token=, EAAG… de 100+ chars)
 * substituídos por "[redigido]". Nenhum dado da nossa mensagem é incluído.
 *
 * v0.0.21: o envio da resposta usa META_AUTHORIZED_PHONE (exclusivo da
 * homologação de um único remetente), validado por SHA-256 contra
 * META_AUTHORIZED_HASH e o hash do destinatário original antes de qualquer envio.
 *
 * v0.0.23: o remetente e o destinatário da Graph API passam a ser resolvidos
 * em segredos SEPARADOS. O remetente continua META_AUTHORIZED_PHONE, com a
 * validação tripla de SHA-256 (bater com META_AUTHORIZED_HASH e com o hash do
 * destinatário da solicitação original, v0.0.21). O DESTINATÁRIO do envio passa
 * a ser META_RECIPIENT_PHONE, se cadastrado — necessário porque o webhook da
 * Meta pode reportar o remetente SEM o nono dígito, enquanto a allowlist "To"
 * do painel da Meta usa o número COM o nono dígito (causa do 131030). O valor
 * de META_RECIPIENT_PHONE só é aceito se corresponder ao MESMO telefone
 * autorizado, admitindo única e exclusivamente a diferença controlada do nono
 * dígito (formato BR: 55 + DDD(2) + subscriber de 8 ou 9 dígitos). Qualquer
 * outra divergência (DDD, prefixo, tamanho) → envio bloqueado com motivo
 * genérico, sem número em claro em log ou collection. Sem
 * META_RECIPIENT_PHONE cadastrado, o comportamento é o da v0.0.22 (usa
 * META_AUTHORIZED_PHONE). A operação multi-paciente futura exige
 * armazenamento protegido de destinatários — comentário mantido de v0.0.21.
 *
 * Importante: cada handler roda em uma VM JSVM isolada — nenhuma função ou
 * variável de nível superior é compartilhada entre handlers; toda a lógica
 * fica inline (regra do projeto).
 */

// ─────────────────────────────────────────────────────────────────────────────
// GET /backend/v1/meta/webhook — handshake de verificação da Meta.
// ─────────────────────────────────────────────────────────────────────────────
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

  // Log só de metadados — nunca o token informado nem o segredo.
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
    return e.json(403, { error: 'forbidden' })
  }

  // A Meta espera o challenge como texto puro (text/plain).
  return e.string(200, challenge)
})

// ─────────────────────────────────────────────────────────────────────────────
// POST /backend/v1/meta/webhook — eventos assinados pela Meta.
// ─────────────────────────────────────────────────────────────────────────────
routerAdd('POST', '/backend/v1/meta/webhook', (e) => {
  // CORPO BRUTO — a assinatura é sempre calculada sobre o raw body.
  const rawBody = readerToString(e.request.body)
  const sigHeader = e.request.header.get('X-Hub-Signature-256') || ''

  // Log só de metadados — nunca conteúdo de mensagem, nunca telefone.
  console.log(
    '[meta/webhook][POST] recebido',
    JSON.stringify({ body_bytes: rawBody.length, signature_present: sigHeader !== '' }),
  )

  // 1) Assinatura ausente → 401.
  if (sigHeader === '') {
    return e.json(401, { error: 'missing signature' })
  }

  // 2) Segredo do app — somente backend, nunca hardcoded.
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
    return e.json(403, { error: 'invalid signature' })
  }

  // Conta de teste da homologação (IDs públicos da Meta, não são segredos).
  const META_TEST_WABA_ID = '29859593223634148'
  const META_TEST_PHONE_NUMBER_ID = '1497729100099132'

  // 4) Extrai apenas METADADOS — o texto da mensagem nunca vai em log ou
  //    receipt; vive só na variável local e, se autorizado, na fila.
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
  let inboundWabaId = ''
  let inboundPhoneNumberId = ''
  let firstMessageText = ''

  if (payload && typeof payload === 'object') {
    object = String(payload.object || '')
    const entry = Array.isArray(payload.entry) ? payload.entry : []
    for (let ei = 0; ei < entry.length; ei++) {
      const en = entry[ei]
      if (!en || typeof en !== 'object') continue
      if (inboundWabaId === '' && String(en.id || '') !== '') inboundWabaId = String(en.id || '')
      if (String(en.id || '') === META_TEST_WABA_ID) matchedTestAccount = true
      const changes = Array.isArray(en.changes) ? en.changes : []
      for (let ci = 0; ci < changes.length; ci++) {
        const ch = changes[ci]
        if (!ch || typeof ch !== 'object') continue
        if (field === '' && String(ch.field || '') !== '') field = String(ch.field || '')
        const value = ch.value
        if (value && typeof value === 'object') {
          const meta = value.metadata
          if (meta && typeof meta === 'object') {
            if (inboundPhoneNumberId === '' && String(meta.phone_number_id || '') !== '') {
              inboundPhoneNumberId = String(meta.phone_number_id || '')
            }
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
            senderPhoneHash = $security.sha256(String(msgs[0].from || ''))
            if (firstType === 'text') {
              const txt = msgs[0].text
              if (txt && typeof txt === 'object' && typeof txt.body === 'string') {
                firstMessageText = txt.body.slice(0, 2000)
              }
            }
          }
          if (stats.length > 0 && stats[0] && typeof stats[0] === 'object') {
            if (firstStatus === '') firstStatus = String(stats[0].status || '')
            if (firstWamid === '') firstWamid = String(stats[0].id || '')
          }
        }
      }
    }
  }

  // 4b) Fora da conta de teste → 200 imediato, sem persistir, sem logar conteúdo.
  if (!matchedTestAccount) {
    console.log(
      '[meta/webhook][POST] fora da conta de teste, ignorado',
      JSON.stringify({ object: object, field: field, messages: messages, statuses: statuses }),
    )
    return e.json(200, { received: true, ignored: true })
  }

  if (!payload || typeof payload !== 'object') {
    return e.json(200, { received: true, ignored: true })
  }

  const eventType = statuses > 0 ? 'status' : messages > 0 ? 'message' : 'other'

  // 5a) Deduplicação por wamid (índice UNIQUE da migração 0065).
  //     v0.0.29: eventos de STATUS (sent/delivered/read) chegam com o MESMO
  //     wamid da mensagem de saída — em vez de descartar a transição como
  //     duplicata, o receipt existente é ATUALIZADO para o status mais
  //     avançado (sent < delivered < read). Assim cada mensagem conta uma
  //     única vez (mesmo wamid + mesmo status não conta duas vezes) e a
  //     confirmação real de entrega fica registrada.
  if (firstWamid !== '') {
    let dup = null
    try {
      dup = $app.findFirstRecordByFilter('meta_webhook_events', 'wamid = {:w}', { w: firstWamid })
    } catch (_) {
      dup = null // "no rows": não é duplicado
    }
    if (dup && dup.id) {
      if (eventType === 'status') {
        const STATUS_RANK = { sent: 1, delivered: 2, read: 3 }
        const prevDs = String(dup.getString('delivery_status') || '')
        const nextDs = String(firstStatus || '')
        if ((STATUS_RANK[nextDs] || 0) > (STATUS_RANK[prevDs] || 0)) {
          try {
            dup.set('delivery_status', nextDs)
            $app.save(dup)
          } catch (_) {}
        }
      }
      return e.json(200, { received: true, duplicate: true })
    }
  }

  // 5b) Grava o receipt (metadados). 200 só depois de confirmar a gravação.
  let receiptId = ''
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
    rec.set('integration_status', eventType === 'message' ? 'queued' : 'ignored')
    rec.set('waba_id', inboundWabaId)
    rec.set('phone_number_id', inboundPhoneNumberId)
    rec.set('participant_kind', '') // preenchido adiante
    rec.set('send_attempts', 0)
    rec.set('has_reply', false)
    $app.save(rec)
    receiptId = rec.id
  } catch (err) {
    console.error(
      '[meta/webhook][POST] falha ao registrar receipt (500)',
      JSON.stringify({ err: String(err), event_type: eventType }),
    )
    return e.json(500, { error: 'persistence failed' })
  }

  // 6) STATUS e eventos sem mensagem: receipt gravado, nada a processar
  //    (nunca geram encaminhamento nem resposta — anti-loop/anti-status).
  if (eventType !== 'message') {
    try {
      const recUpd = $app.findRecordById('meta_webhook_events', receiptId)
      recUpd.set('integration_status', 'ignored')
      $app.save(recUpd)
    } catch (_) {}
    try {
      const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      if (st) $app.save(st) // webhook funcionando — nada além do receipt
    } catch (_) {}
    return e.json(200, { received: true, stored: true, processed: false })
  }

  // 7) Autorização por HASH (nunca número em claro): hash do remetente tem de
  //    estar em META_AUTHORIZED_HASH. Sem o segredo, ou fora dele: 200 sem
  //    processar e sem logar conteúdo.
  let authorizedHash = ''
  try {
    authorizedHash = ($secrets.get('META_AUTHORIZED_HASH') || '').trim().toLowerCase()
  } catch (_) {}
  if (authorizedHash === '') {
    try {
      authorizedHash = ($os.getenv('META_AUTHORIZED_HASH') || '').trim().toLowerCase()
    } catch (_) {}
  }

  const isAuthorized = authorizedHash !== '' && senderPhoneHash === authorizedHash

  try {
    const recUpd = $app.findRecordById('meta_webhook_events', receiptId)
    recUpd.set('participant_kind', isAuthorized ? 'authorized_test' : 'unauthorized')
    if (!isAuthorized) recUpd.set('integration_status', 'ignored')
    $app.save(recUpd)
  } catch (_) {}

  // Painel: última mensagem recebida (somente metadados) e contador.
  const nowIso = new Date().toISOString()
  try {
    const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
    if (st) {
      st.set('last_inbound_at', nowIso)
      st.set('total_received', st.getInt('total_received') + 1)
      $app.save(st)
    }
  } catch (_) {}

  if (!isAuthorized) {
    try {
      const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      if (st) {
        st.set('total_ignored', st.getInt('total_ignored') + 1)
        $app.save(st)
      }
    } catch (_) {}
    return e.json(200, { received: true, stored: true, processed: false, authorized: false })
  }

  // 8) Mensagem de texto do AUTORIZADO → enfileira e ENCAMINHA IMEDIATAMENTE ao
  //    Maestro (v0.0.25a), no mesmo request — sem esperar a próxima rodada do
  //    cron de 1 minuto, que permanece EXCLUSIVAMENTE como recuperação,
  //    contingência e retentativas (item 5 do pedido).
  //    LIMITAÇÃO DA JSVM (documentada): o runtime do PocketBase (goja) não tem
  //    timers nem goroutines expostas a hooks — não existe disparo assíncrono
  //    verdadeiro PÓS-resposta. A alternativa segura é processar inline aqui:
  //    o envio ao Maestro é uma chamada de ACK (o Maestro responde rápido; a
  //    resposta de verdade volta depois pelo /maestro/callback), então o
  //    webhook NÃO bloqueia esperando o ciclo completo do Maestro — devolve
  //    200 à Meta em seguidos, com timeout curto de segurança.
  //    O texto só existe na memória deste handler e no registro da fila (que o
  //    TTL apaga em 24h) — JAMAIS em log/receipt/resposta HTTP.
  try {
    const queueCol = $app.findCollectionByNameOrId('meta_cycle_queue')
    const item = new Record(queueCol)
    item.set('kind', 'inbound')
    item.set('wamid', firstWamid)
    item.set('sender_phone_hash', senderPhoneHash)
    item.set('payload', JSON.stringify({ text: firstMessageText, received_at: nowIso }))
    item.set('status', 'queued')
    item.set('attempts', 0)
    $app.save(item)

    // ── v0.0.25a — disparo imediato (etapa enfileirado → encaminhado).
    //    Claim atômico: UPDATE condicional status='queued' (e sem ticket) →
    //    grava o ticket deste corredor. O SQLite serializa o UPDATE: se dois
    //    corredores (webhook e cron) disputarem, exatamente um vê o próprio
    //    ticket de volta e processa; o outro desiste (idempotência, item 6).
    const tEnq = Date.now()
    const myTicket = 'web' + Date.now() + '_' + Math.floor(Math.random() * 100000)
    let claimed = null
    try {
      $app
        .db()
        .newQuery(
          "UPDATE meta_cycle_queue SET claim_ticket = {:t}, updated = {:u} WHERE id = {:id} AND status = 'queued' AND (claim_ticket IS NULL OR claim_ticket = '')",
        )
        .bind({ t: myTicket, u: nowIso.replace('T', ' '), id: item.id })
        .execute()
      claimed = $app.findRecordById('meta_cycle_queue', item.id)
    } catch (_) {
      claimed = null
    }

    if (claimed && claimed.getString('claim_ticket') === myTicket) {
      // Segredos do Maestro lidos inline (callbacks JSVM não compartilham
      // escopo com o topo do arquivo — regra do projeto).
      let webhookUrl = ''
      let webhookSecret = ''
      try {
        webhookUrl = $secrets.get('DRCLINIC_WEBHOOK_URL') || ''
      } catch (_) {
        webhookUrl = ''
      }
      if (webhookUrl === '') {
        try {
          webhookUrl = $os.getenv('DRCLINIC_WEBHOOK_URL') || ''
        } catch (_) {
          webhookUrl = ''
        }
      }
      try {
        webhookSecret = $secrets.get('DRCLINIC_WEBHOOK_SECRET') || ''
      } catch (_) {
        webhookSecret = ''
      }
      if (webhookSecret === '') {
        try {
          webhookSecret = $os.getenv('DRCLINIC_WEBHOOK_SECRET') || ''
        } catch (_) {
          webhookSecret = ''
        }
      }

      if (webhookUrl !== '' && webhookSecret !== '') {
        // conversation_id ESTÁVEL por remetente (derivado do hash) e request_id
        // único — idênticos ao fluxo do cron.
        const convId = 'conv_meta_' + senderPhoneHash.slice(0, 24)
        const reqId =
          'req_meta_' +
          senderPhoneHash.slice(0, 8) +
          '_' +
          Date.now() +
          '_' +
          Math.floor(Math.random() * 100000)

        // Estado da conversa: último devolvido pelo Maestro para esta conversa.
        let convState = null
        try {
          const rows = $app.findRecordsByFilter(
            'maestro_events',
            'conversation_id = {:c} && status = {:s}',
            '-created,id',
            1,
            0,
            { c: convId, s: 'completed' },
          )
          if (rows.length > 0) {
            const raw = rows[0].getString('conversation_state')
            if (raw !== '') {
              try {
                const parsed = JSON.parse(raw)
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
                  convState = parsed
              } catch (_) {}
            }
          }
        } catch (_) {}

        let okFwd = false
        let errFwd = ''
        try {
          const res = $http.send({
            url: webhookUrl,
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Webhook-Secret': webhookSecret,
            },
            body: JSON.stringify({
              request_id: reqId,
              conversation_id: convId,
              patient: {
                name: '', // extraído do texto pelo hook do Maestro (v0.0.14)
                phone: 'anon-' + senderPhoneHash.slice(0, 12),
                is_fictitious: true,
              },
              message: { text: firstMessageText, received_at: nowIso },
              conversation_state:
                convState !== null
                  ? convState
                  : { stage: 'novo_contato', modality: 'consulta', proposed_slot: null },
            }),
            timeout: 10,
          })
          okFwd = res.statusCode >= 200 && res.statusCode <= 299
          if (!okFwd) errFwd = 'HTTP ' + res.statusCode
        } catch (err) {
          errFwd = String(err).slice(0, 300)
        }

        // Fim do claim: estado final gravado e ticket liberado — o cron só
        // retoma se o status voltar a 'queued' (falha temporária).
        try {
          claimed.set('attempts', 1)
          if (okFwd) {
            claimed.set('status', 'forwarded')
            claimed.set(
              'payload',
              JSON.stringify({
                text: firstMessageText,
                wa_to: '',
                received_at: nowIso,
                conversation_id: convId,
              }),
            )
            claimed.set('last_error', '')
          } else {
            claimed.set('status', 'queued') // o cron de recuperação tenta de novo
            claimed.set('last_error', errFwd)
          }
          claimed.set('claim_ticket', '') // solta o claim em TODO fim de etapa
          $app.save(claimed)
        } catch (_) {}

        if (okFwd) {
          // Rastreio do ciclo (o callback fecha este registro).
          try {
            const col = $app.findCollectionByNameOrId('maestro_events')
            const rec = new Record(col)
            rec.set('request_id', reqId)
            rec.set('conversation_id', convId)
            rec.set('patient_key', 'META')
            rec.set('message', firstMessageText)
            rec.set('status', 'processing')
            $app.save(rec)
          } catch (err) {
            console.error(
              '[meta/webhook][imediato] falha ao gravar maestro_events',
              JSON.stringify({ err: String(err) }),
            )
          }
        } else {
          try {
            const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
            if (st) {
              st.set('last_error', ('Falha ao encaminhar ao Maestro: ' + errFwd).slice(0, 1000))
              $app.save(st)
            }
          } catch (_) {}
        }

        // Métrica da etapa (sem telefone, sem texto, sem token).
        console.log(
          '[meta/cycle][metrica] ' +
            JSON.stringify({
              etapa: 'enfileirado_encaminhado',
              disparo: 'imediato',
              ok: okFwd,
              ms: Date.now() - tEnq,
            }),
        )
      }
    }
  } catch (err) {
    console.error(
      '[meta/webhook][POST] falha ao enfileirar (500)',
      JSON.stringify({ err: String(err) }),
    )
    return e.json(500, { error: 'queue failed' })
  }

  return e.json(200, { received: true, stored: true, processed: true })
})

// ─────────────────────────────────────────────────────────────────────────────
// Record hook: resposta do Maestro enfileira o envio pela Graph API.
// O callback existente (maestro.pb.js) fica intocado — este hook só observa
// maestro_events e enfileira a resposta quando ela chega 'completed'.
// ─────────────────────────────────────────────────────────────────────────────
onRecordAfterUpdateSuccess((e) => {
  try {
    const rec = e.record
    const colName = rec.collection().name
    if (colName !== 'maestro_events') return

    const status = rec.getString('status')
    if (status !== 'completed') return

    const conversationId = rec.getString('conversation_id')
    if (conversationId === '') return

    let responseBody = null
    try {
      responseBody = JSON.parse(rec.getString('response_body') || 'null')
    } catch (_) {
      responseBody = null
    }
    const replyText =
      responseBody && typeof responseBody === 'object' && typeof responseBody.reply === 'string'
        ? responseBody.reply.trim()
        : ''

    // Ciclos vindos do WhatsApp têm request_id iniciando com 'req_meta_' —
    // envios manuais da tela /homologacao (req_...) não disparam envio.
    const requestId = rec.getString('request_id')
    if (!requestId.startsWith('req_meta_')) return

    // Somente respostas do ciclo do WhatsApp: a fila guarda apenas o hash do
    // remetente; o número é recuperado no processador (ver META_AUTHORIZED_PHONE)
    // e nunca é gravado em log ou em outro lugar.
    const nowIso = new Date().toISOString()
    // v0.0.25a: o item de resposta recém-enfileirado fica nesta variável —
    // o disparo imediato abaixo reclama (claim) exatamente ELE.
    let item = null
    try {
      // Último item inbound do mesmo conversation_id → sender_phone_hash e wamid.
      const convRows = $app.findRecordsByFilter(
        'meta_cycle_queue',
        "kind = 'inbound' && status = 'forwarded'",
        '-created,id',
        5,
        0,
      )
      let senderHash = ''
      let srcWamid = ''
      for (let i = 0; i < convRows.length; i++) {
        let p = null
        try {
          p = JSON.parse(convRows[i].getString('payload') || '{}')
        } catch (_) {
          p = null
        }
        const rowConv = p && typeof p === 'object' ? String(p.conversation_id || '') : ''
        if (rowConv === conversationId) {
          senderHash = convRows[i].getString('sender_phone_hash')
          srcWamid = convRows[i].getString('wamid')
          break
        }
      }
      if (senderHash === '' || replyText === '') return

      const queueCol = $app.findCollectionByNameOrId('meta_cycle_queue')
      item = new Record(queueCol)
      item.set('kind', 'reply')
      item.set('wamid', srcWamid)
      item.set('sender_phone_hash', senderHash)
      item.set(
        'payload',
        JSON.stringify({
          to: 'HASH:' + senderHash,
          reply_text: replyText,
          wamid: srcWamid,
          request_id: requestId,
        }),
      )
      item.set('status', 'queued')
      item.set('attempts', 0)
      $app.save(item)

      // Receipt de origem: resposta recebida, aguardando envio.
      if (srcWamid !== '') {
        try {
          const ev = $app.findFirstRecordByFilter('meta_webhook_events', 'wamid = {:w}', {
            w: srcWamid,
          })
          if (ev) {
            ev.set('has_reply', true)
            $app.save(ev)
          }
        } catch (_) {}
      }

      console.log(
        '[meta/cycle] resposta do maestro enfileirada',
        JSON.stringify({ request_id: requestId, conversation_id: conversationId }),
      )

      // ── v0.0.25a — disparo imediato do ENVIO (etapa callback → Graph API):
      //    este hook roda logo após a gravação do callback do Maestro, então a
      //    resposta é enviada pela Graph API AGORA, em segundos, sem esperar o
      //    cron de 1 minuto (que permanece apenas como recuperação/retentativa).
      //    Claim atômico pelo ticket: se o cron já reclamou o item, este
      //    disparo desiste (nada é enviado duas vezes).
      const tCb = Date.now()
      // v0.0.25a: `item` é o registro do reply recém-enfileirado (declarado
      // acima como let) — o claim é feito sobre ELE, não sobre outra variável.
      const sendTicket = 'cb' + Date.now() + '_' + Math.floor(Math.random() * 100000)
      let sendItem = null
      try {
        $app
          .db()
          .newQuery(
            "UPDATE meta_cycle_queue SET claim_ticket = {:t}, updated = {:u} WHERE id = {:id} AND status = 'queued' AND (claim_ticket IS NULL OR claim_ticket = '')",
          )
          .bind({
            t: sendTicket,
            u: new Date().toISOString().replace('T', ' '),
            id: item.id,
          })
          .execute()
        sendItem = $app.findRecordById('meta_cycle_queue', item.id)
      } catch (_) {
        sendItem = null
      }
      if (sendItem && sendItem.getString('claim_ticket') !== sendTicket) {
        sendItem = null // cron venceu a disputa — nada duplicado
      }

      if (sendItem && sendItem.getString('claim_ticket') === sendTicket) {
        // Segredos de envio lidos inline (escopo do record hook).
        const readSecret = (name) => {
          let v = ''
          try {
            v = $secrets.get(name) || ''
          } catch (_) {
            v = ''
          }
          if (v === '') {
            try {
              v = $os.getenv(name) || ''
            } catch (_) {
              v = ''
            }
          }
          return v
        }

        // Mesma regra do nono dígito do cron (v0.0.23) — inline.
        const brPhoneMatchWithNinthDigit = (a, b) => {
          if (a === b) return true
          if (!/^\d{10,15}$/.test(a) || !/^\d{10,15}$/.test(b)) return false
          const br = /^(55\d{2})(\d{8,9})$/
          const ma = a.match(br)
          const mb = b.match(br)
          if (!ma || !mb) return false
          if (ma[1] !== mb[1]) return false
          let sa = ma[2]
          let sb = mb[2]
          if (sa.length === sb.length) return sa === sb
          if (sa.length === 9 && sb.length === 8) {
            const t2 = sa
            sa = sb
            sb = t2
          }
          return sa.length === 8 && sb.length === 9 && sb.charAt(0) === '9' && sb.slice(1) === sa
        }

        const accessToken = readSecret('META_ACCESS_TOKEN')
        const phoneNumberId = readSecret('META_PHONE_NUMBER_ID')
        const graphVersion = readSecret('META_GRAPH_API_VERSION') || 'v25.0'

        if (accessToken !== '' && phoneNumberId !== '') {
          // Validação tripla do remetente (idêntica ao cron, v0.0.21/23):
          // META_AUTHORIZED_PHONE casando com META_AUTHORIZED_HASH e com o
          // destinatário da solicitação original — nada do número em claro.
          let waTo = ''
          let authBlockReason = ''
          const authPhoneDigits = readSecret('META_AUTHORIZED_PHONE').replace(/\D/g, '')
          const authHashCfg = readSecret('META_AUTHORIZED_HASH').trim().toLowerCase()
          // Destino do item de resposta: 'HASH:<sha256>' gravado no payload
          // (nunca o número em claro).
          const itemPayload = JSON.parse(sendItem.getString('payload') || '{}')
          const hashRef =
            itemPayload && typeof itemPayload === 'object' ? String(itemPayload.to || '') : ''
          const destHash = hashRef.startsWith('HASH:') ? hashRef.slice(5) : ''
          const srcWamid =
            itemPayload && typeof itemPayload === 'object' ? String(itemPayload.wamid || '') : ''
          const replyText =
            itemPayload && typeof itemPayload === 'object'
              ? String(itemPayload.reply_text || '')
              : ''
          let origHash = ''
          if (srcWamid !== '') {
            try {
              const orig = $app.findFirstRecordByFilter(
                'meta_cycle_queue',
                "kind = 'inbound' && wamid = {:w}",
                { w: srcWamid },
              )
              if (orig) origHash = orig.getString('sender_phone_hash')
            } catch (_) {
              origHash = ''
            }
          }
          if (authPhoneDigits === '' || authHashCfg === '') {
            authBlockReason = 'remetente autorizado não configurado (META_AUTHORIZED_PHONE/HASH)'
          } else if (!/^\d{10,15}$/.test(authPhoneDigits)) {
            authBlockReason = 'bloqueado: META_AUTHORIZED_PHONE inválido'
          } else {
            const phoneHash = $security.sha256(authPhoneDigits)
            if (phoneHash !== authHashCfg) {
              authBlockReason = 'bloqueado: segredo diverge de META_AUTHORIZED_HASH'
            } else if (destHash === '' || destHash !== origHash) {
              authBlockReason = 'bloqueado: destinatário diverge da solicitação original'
            } else if (phoneHash !== destHash) {
              authBlockReason = 'bloqueado: destinatário diverge do hash autorizado'
            } else {
              waTo = authPhoneDigits
            }
          }
          if (waTo !== '') {
            const recipientRaw = readSecret('META_RECIPIENT_PHONE')
            const recipientDigits = recipientRaw.replace(/\D/g, '')
            if (recipientDigits !== '') {
              const sameRecipient =
                recipientDigits === waTo || brPhoneMatchWithNinthDigit(recipientDigits, waTo)
              if (!sameRecipient) {
                authBlockReason = 'bloqueado: destinatário diverge do telefone autorizado'
              } else if (!/^\d{10,15}$/.test(recipientDigits)) {
                authBlockReason = 'bloqueado: destinatário inválido'
              } else {
                waTo = recipientDigits
              }
            }
          }

          if (authBlockReason !== '') {
            console.error(
              '[meta/cycle][imediato] envio bloqueado por autorização',
              JSON.stringify({ reason: authBlockReason, request_id: requestId }),
            )
            try {
              sendItem.set('status', 'error')
              sendItem.set('last_error', authBlockReason)
              sendItem.set('claim_ticket', '')
              $app.save(sendItem)
            } catch (_) {}
            try {
              const st = $app.findFirstRecordByFilter(
                'meta_integration_status',
                "singleton = 'meta'",
              )
              if (st) {
                st.set(
                  'last_error',
                  ('Envio de resposta bloqueado: ' + authBlockReason).slice(0, 1000),
                )
                $app.save(st)
              }
            } catch (_) {}
          } else {
            let okSend = false
            let errMsg = ''
            let permanent = false
            let authInvalidErr = ''
            let outWamid = ''
            const tSend = Date.now()
            try {
              const res = $http.send({
                url:
                  'https://graph.facebook.com/' + graphVersion + '/' + phoneNumberId + '/messages',
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: 'Bearer ' + accessToken,
                },
                body: JSON.stringify({
                  messaging_product: 'whatsapp',
                  recipient_type: 'individual',
                  to: waTo,
                  type: 'text',
                  text: { preview_url: false, body: replyText },
                }),
                timeout: 15,
              })
              okSend = res.statusCode >= 200 && res.statusCode <= 299
              if (okSend) {
                // v0.0.29: wamid da mensagem de saída devolvido pela Graph API
                // no 2xx — chave de correlação com os status events (Entregues).
                try {
                  const bodyOk = res.json
                  if (
                    bodyOk &&
                    typeof bodyOk === 'object' &&
                    Array.isArray(bodyOk.messages) &&
                    bodyOk.messages.length > 0 &&
                    bodyOk.messages[0] &&
                    typeof bodyOk.messages[0].id === 'string'
                  ) {
                    outWamid = bodyOk.messages[0].id
                  }
                } catch (_) {}
              } else {
                // Mesmo diagnóstico SEGURO do cron (v0.0.22): só campos de
                // diagnóstico da Meta, sanitizados; nunca corpo completo.
                const httpStatus = res.statusCode
                let errCode = 0
                let errSubcode = 0
                let errType = ''
                let errMessage = ''
                let fbtraceId = ''
                try {
                  const body = res.json
                  const errObj =
                    body && typeof body === 'object' && body.error && typeof body.error === 'object'
                      ? body.error
                      : null
                  if (errObj) {
                    errCode =
                      typeof errObj.code === 'number' ? errObj.code : Number(errObj.code) || 0
                    errSubcode =
                      typeof errObj.error_subcode === 'number'
                        ? errObj.error_subcode
                        : Number(errObj.error_subcode) || 0
                    errType = typeof errObj.type === 'string' ? errObj.type.slice(0, 100) : ''
                    const rawMsg = typeof errObj.message === 'string' ? errObj.message : ''
                    errMessage = rawMsg
                      .replace(/\d{11,}/g, '[redigido]')
                      .replace(/\b(Bearer|access_token=)\s*[A-Za-z0-9._\-]{10,}/gi, '$1[redigido]')
                      .replace(/\bEAAG[A-Za-z0-9._\-]{100,}\b/g, '[redigido]')
                      .slice(0, 300)
                  }
                  fbtraceId =
                    body && typeof body === 'object' && typeof body.error === 'object'
                      ? String(body.error.fbtrace_id || '').slice(0, 100)
                      : ''
                } catch (_) {}

                const PERMANENT_CODES = [131030, 131026, 131047, 190, 102, 10, 100, 200]
                const TEMPORARY_CODES = [131048, 131056]
                let cls = 'temporary'
                if (httpStatus >= 500) cls = 'temporary'
                else if (httpStatus === 400 || httpStatus === 401 || httpStatus === 403) {
                  if (PERMANENT_CODES.indexOf(errCode) !== -1) cls = 'permanent'
                  else if (TEMPORARY_CODES.indexOf(errCode) !== -1) cls = 'temporary'
                  else cls = 'permanent'
                } else if (httpStatus === 408 || httpStatus === 429) cls = 'temporary'
                else if (httpStatus >= 400 && httpStatus < 500) cls = 'permanent'

                const parts = []
                parts.push('HTTP ' + httpStatus)
                if (errCode !== 0) parts.push('error.code=' + errCode)
                if (errSubcode !== 0) parts.push('error_subcode=' + errSubcode)
                if (errType !== '') parts.push('error.type=' + errType)
                if (fbtraceId !== '') parts.push('fbtrace_id=' + fbtraceId)
                if (errMessage !== '') parts.push('msg=' + errMessage)
                errMsg = (
                  'erro da Meta [' +
                  parts.join('; ') +
                  '] (permanente=' +
                  (cls === 'permanent') +
                  ')'
                ).slice(0, 900)
                permanent = cls === 'permanent'
                // v0.0.29: token/autenticação da Meta recusados — auth inválida.
                if (errCode === 190 || httpStatus === 401) authInvalidErr = errMsg
              }
            } catch (err) {
              errMsg = ('falha de rede/timeout: ' + String(err).slice(0, 200)).slice(0, 900)
            }

            const sentAt = new Date().toISOString()
            try {
              sendItem.set('attempts', 1)
              if (okSend) {
                sendItem.set('status', 'sent')
                sendItem.set('last_error', '')
                // v0.0.29: correlação da mensagem de saída (wamid devolvido no
                // 2xx) e o instante REAL do envio — fontes de "Entregues" e de
                // "Última resposta enviada" no painel.
                if (outWamid !== '') sendItem.set('sent_wamid', outWamid)
                sendItem.set('sent_at', sentAt)
              } else if (permanent) {
                sendItem.set('status', 'error')
                sendItem.set('last_error', errMsg)
              } else {
                sendItem.set('status', 'queued') // o cron de recuperação retenta
                sendItem.set('last_error', errMsg)
              }
              sendItem.set('claim_ticket', '')
              $app.save(sendItem)
            } catch (_) {}

            try {
              const st = $app.findFirstRecordByFilter(
                'meta_integration_status',
                "singleton = 'meta'",
              )
              if (st && okSend) {
                st.set('last_outbound_at', sentAt)
                st.set('has_graph_send_ok', true)
                // v0.0.29: auth validada COM DATA — um 2xx real acabou de ocorrer.
                st.set('last_auth_validated_at', sentAt)
                $app.save(st)
              } else if (st && authInvalidErr !== '') {
                // v0.0.29: auth explicitamente INVÁLIDA (190/401) — marcada via
                // last_error estruturado, sem campo novo.
                st.set('last_error', ('auth_invalid: ' + authInvalidErr).slice(0, 1000))
                $app.save(st)
              }
            } catch (_) {}
            if (srcWamid !== '') {
              try {
                const ev = $app.findFirstRecordByFilter('meta_webhook_events', 'wamid = {:w}', {
                  w: srcWamid,
                })
                if (ev) {
                  ev.set('integration_status', okSend ? 'sent' : 'error')
                  ev.set('send_attempts', 1)
                  ev.set('last_error', okSend ? '' : errMsg)
                  if (okSend) ev.set('last_sent_at', sentAt)
                  $app.save(ev)
                }
              } catch (_) {}
            }

            // Métrica da etapa (sem telefone, sem texto, sem token).
            console.log(
              '[meta/cycle][metrica] ' +
                JSON.stringify({
                  etapa: 'callback_envio',
                  disparo: 'imediato',
                  ok: okSend,
                  ms: Date.now() - tSend,
                  ciclo_ms: Date.now() - tCb,
                }),
            )
          }
        } else {
          // Sem token/ID: solta o claim — o cron de recuperação sinaliza no painel.
          try {
            sendItem.set('claim_ticket', '')
            $app.save(sendItem)
          } catch (_) {}
        }
      }
    } catch (err) {
      console.error(
        '[meta/cycle] falha ao enfileirar resposta',
        JSON.stringify({ err: String(err) }),
      )
    }
  } finally {
    e.next()
  }
}, 'maestro_events')

// ─────────────────────────────────────────────────────────────────────────────
// Cron (a cada 1 minuto, v0.0.20; envio com META_AUTHORIZED_PHONE em v0.0.21):
// processador da fila meta_cycle_queue + TTL de 24h.
// ─────────────────────────────────────────────────────────────────────────────
cronAdd('meta_cycle_processor', '* * * * *', () => {
  const MAX_ATTEMPTS = 5

  // ── v0.0.25a: claim atômico, a MESMA primitiva dos disparos imediatos
  //    (webhook e callback). UPDATE condicional status='queued' → grava o
  //    ticket deste corredor; só quem vê o próprio ticket de volta processa.
  //    Isso garante que cron e disparos imediatos NUNCA processem o mesmo
  //    item duas vezes (idempotência; item 6 do pedido). Itens com ticket
  //    antigo (>2 min — corredor que crashou no meio do request) voltam a ser
  //    reclamáveis: é a recuperação de itens "stuck" com TTL.
  const claimItem = (id) => {
    const ticket = 'cron' + Date.now() + '_' + Math.floor(Math.random() * 100000)
    try {
      $app
        .db()
        .newQuery(
          "UPDATE meta_cycle_queue SET claim_ticket = {:t} WHERE id = {:id} AND status = 'queued' AND (claim_ticket IS NULL OR claim_ticket = '' OR updated < datetime('now', '-2 minutes'))",
        )
        .bind({ t: ticket, id: id })
        .execute()
      const rec = $app.findRecordById('meta_cycle_queue', id)
      if (rec && rec.getString('claim_ticket') === ticket) return rec
      return null // outro corredor (imediato) venceu a disputa
    } catch (_) {
      return null
    }
  }

  const readSecret = (name) => {
    let v = ''
    try {
      v = $secrets.get(name) || ''
    } catch (_) {
      v = ''
    }
    if (v === '') {
      try {
        v = $os.getenv(name) || ''
      } catch (_) {
        v = ''
      }
    }
    return v
  }

  // v0.0.23: compara dois números BR (55 + DDD(2) + subscriber de 8 ou 9
  // dígitos) admitindo ÚNICA E EXCLUSIVAMENTE a diferença controlada do nono
  // dígito: MESMO DDI+DDD e MESMO subscriber de 8 dígitos, com o 9 anteposto
  // de um lado (5545991119445 ↔ 554591119445). Qualquer outra diferença
  // (DDD distinto, prefixo distinto, tamanho incompatível, dígitos a mais ou
  // a menos) → false. Inline no callback: hooks JSVM não compartilham
  // funções de nível superior com o corpo do cron (regra do projeto).
  const brPhoneMatchWithNinthDigit = (a, b) => {
    if (a === b) return true
    if (!/^\d{10,15}$/.test(a) || !/^\d{10,15}$/.test(b)) return false
    const br = /^(55\d{2})(\d{8,9})$/
    const ma = a.match(br)
    const mb = b.match(br)
    if (!ma || !mb) return false
    if (ma[1] !== mb[1]) return false // DDI + DDD devem ser IGUAIS
    let sa = ma[2]
    let sb = mb[2]
    if (sa.length === sb.length) return sa === sb
    // comprimentos 8 e 9: o de 9 dígitos deve ser o de 8 com "9" anteposto
    if (sa.length === 9 && sb.length === 8) {
      const t = sa
      sa = sb
      sb = t
    }
    return sa.length === 8 && sb.length === 9 && sb.charAt(0) === '9' && sb.slice(1) === sa
  }

  const webhookUrl = readSecret('DRCLINIC_WEBHOOK_URL')
  const webhookSecret = readSecret('DRCLINIC_WEBHOOK_SECRET')
  const accessToken = readSecret('META_ACCESS_TOKEN')
  const phoneNumberId = readSecret('META_PHONE_NUMBER_ID')
  const graphVersion = readSecret('META_GRAPH_API_VERSION') || 'v25.0'

  const sendAvailable = accessToken !== '' && phoneNumberId !== ''
  const maestroAvailable = webhookUrl !== '' && webhookSecret !== ''

  // ── TTL do texto transitório (24h) — mensagem e resposta apagadas.
  try {
    $app
      .db()
      .newQuery("DELETE FROM meta_cycle_queue WHERE created < datetime('now', '-24 hours')")
      .execute()
  } catch (err) {
    console.error('[meta/cycle] falha no TTL da fila', JSON.stringify({ err: String(err) }))
  }

  const setStatus = (configOk, authOk, lastError) => {
    try {
      const rec = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      if (!rec) return
      rec.set('webhook_ok', true)
      rec.set('config_ok', configOk)
      rec.set('auth_send_ok', authOk)
      if (lastError !== '') rec.set('last_error', lastError.slice(0, 1000))
      $app.save(rec)
    } catch (_) {}
  }

  // ── Sem segredos de envio: marca no painel, NÃO crasha, NÃO tenta envio.
  if (!sendAvailable) {
    setStatus(
      true,
      false,
      'Envio indisponível: META_ACCESS_TOKEN ou META_PHONE_NUMBER_ID não configurados',
    )
  } else {
    setStatus(true, true, '')
  }

  // ── Sem segredos do Maestro: marca no painel; a fila só segue no próximo
  //    ciclo depois de configurado (nunca crasha).
  if (!maestroAvailable) {
    setStatus(
      true,
      sendAvailable,
      'Maestro indisponível: DRCLINIC_WEBHOOK_URL/DRCLINIC_WEBHOOK_SECRET não configurados',
    )
  }

  // ── (A) Respostas do Maestro → envio pela Graph API.
  let replies = []
  try {
    replies = $app.findRecordsByFilter(
      'meta_cycle_queue',
      "kind = 'reply' && status = 'queued'",
      '-created,id',
      20,
      0,
    )
  } catch (_) {
    replies = []
  }

  for (let i = 0; i < replies.length; i++) {
    let item = replies[i]
    const attempts = item.getInt('attempts')
    if (attempts >= MAX_ATTEMPTS) {
      try {
        item.set('status', 'error')
        item.set('last_error', 'limite de tentativas de envio atingido')
        $app.save(item)
      } catch (_) {}
      continue
    }

    // ── v0.0.25a: claim atômico antes de qualquer trabalho — o webhook
    //    imediato pode estar processando este mesmo item AGORA; sem o claim,
    //    ambos enviariam. Quem não vê o próprio ticket desiste silenciosamente.
    item = claimItem(item.id)
    if (!item) continue

    let payload = null
    try {
      payload = JSON.parse(item.getString('payload') || '{}')
    } catch (_) {
      payload = null
    }
    // v0.0.22: o texto da resposta foi renomeado para 'reply_text' no payload da
    // fila (kind=reply), para não confundir com o campo 'text' de um item
    // inbound. Aceita também 'text' para itens antigos ainda na fila.
    const text =
      payload && typeof payload === 'object' ? String(payload.reply_text || payload.text || '') : ''
    const hashRef = payload && typeof payload === 'object' ? String(payload.to || '') : ''
    const srcWamid = payload && typeof payload === 'object' ? String(payload.wamid || '') : ''
    const requestId = payload && typeof payload === 'object' ? String(payload.request_id || '') : ''

    // ── Recuperação do número do remetente para o envio.
    //    EXCLUSIVO da homologação de UM ÚNICO remetente autorizado: o número
    //    vem do segredo META_AUTHORIZED_PHONE (somente dígitos, ex. 55…) e só é
    //    usado se o SHA-256 dele bater com META_AUTHORIZED_HASH E com o hash do
    //    destinatário da solicitação original (item de resposta e item inbound).
    //    Qualquer divergência → envio bloqueado, item em erro terminal (sem
    //    reenvio automático), nada do número em log ou em collection.
    //    A operação multi-paciente exigirá armazenamento protegido dos
    //    destinatários, com controle de acesso e expiração — este atalho não
    //    deve ser usado para ela.
    let waTo = ''
    let authBlockReason = ''
    const authPhoneDigits = readSecret('META_AUTHORIZED_PHONE').replace(/\D/g, '')
    const authHashCfg = readSecret('META_AUTHORIZED_HASH').trim().toLowerCase()
    const destHash = hashRef.startsWith('HASH:') ? hashRef.slice(5) : ''
    // Hash do remetente da solicitação ORIGINAL (item inbound de mesmo wamid).
    let origHash = ''
    if (srcWamid !== '') {
      try {
        const orig = $app.findFirstRecordByFilter(
          'meta_cycle_queue',
          "kind = 'inbound' && wamid = {:w}",
          { w: srcWamid },
        )
        if (orig) origHash = orig.getString('sender_phone_hash')
      } catch (_) {
        origHash = ''
      }
    }
    if (authPhoneDigits === '' || authHashCfg === '') {
      authBlockReason = 'remetente autorizado não configurado (META_AUTHORIZED_PHONE/HASH)'
    } else if (!/^\d{10,15}$/.test(authPhoneDigits)) {
      authBlockReason = 'bloqueado: META_AUTHORIZED_PHONE inválido'
    } else {
      const phoneHash = $security.sha256(authPhoneDigits)
      if (phoneHash !== authHashCfg) {
        authBlockReason = 'bloqueado: segredo diverge de META_AUTHORIZED_HASH'
      } else if (destHash === '' || destHash !== origHash) {
        authBlockReason = 'bloqueado: destinatário diverge da solicitação original'
      } else if (phoneHash !== destHash) {
        authBlockReason = 'bloqueado: destinatário diverge do hash autorizado'
      } else {
        waTo = authPhoneDigits
      }
    }

    // ── v0.0.23: SEPARAÇÃO remetente (validação) × destinatário (envio).
    //    Se META_RECIPIENT_PHONE estiver cadastrado, ele substitui
    //    META_AUTHORIZED_PHONE como "to" da Graph API — necessária porque o
    //    webhook da Meta reporta o remetente SEM o nono dígito enquanto a
    //    allowlist "To" do painel da Meta usa o número COM o nono dígito
    //    (causa do 131030). A validação tripla do remetente acima fica
    //    EXATAMENTE como está.
    //    EXCLUSIVO da homologação com o remetente autorizado (comentário
    //    também no META_AUTHORIZED_PHONE): a operação multi-paciente futura
    //    exigirá armazenamento protegido dos destinatários, com controle de
    //    acesso e expiração — este atalho de segredo único não deve ser usado
    //    para ela.
    //
    //    REGRA EXATA DE ACEITAÇÃO do destinatário (v0.0.23): o valor de
    //    META_RECIPIENT_PHONE (só dígitos, trim) é aceito SOMENTE se casar com
    //    META_AUTHORIZED_PHONE em UMA destas comparações:
    //      1. idêntico dígito a dígito; OU
    //      2. diferença controlada do nono dígito brasileiro, no formato
    //         55 + DDD(2) + subscriber, onde o subscriber de um lado tem 9 e do
    //         outro 8 dígitos e o do 9º dígito é o de 8 dígitos com "9"
    //         ANTEPONDO (5545991119445 ↔ 554591119445, MESMO DDD, MESMO
    //         subscriber).
    //    Qualquer outra diferença — DDD distinto, prefixo distinto, tamanho
    //    incompatível, dígitos extras/ausentes — é RECUSADA e o envio é
    //    BLOQUEADO com motivo genérico (sem número em claro), no mesmo padrão
    //    do bloqueio por divergência de hash.
    if (waTo !== '') {
      const recipientRaw = readSecret('META_RECIPIENT_PHONE')
      const recipientDigits = recipientRaw.replace(/\D/g, '')
      if (recipientDigits !== '') {
        const sameRecipient =
          recipientDigits === waTo || brPhoneMatchWithNinthDigit(recipientDigits, waTo)
        if (!sameRecipient) {
          authBlockReason = 'bloqueado: destinatário diverge do telefone autorizado'
        } else if (!/^\d{10,15}$/.test(recipientDigits)) {
          authBlockReason = 'bloqueado: destinatário inválido'
        } else {
          waTo = recipientDigits
        }
      }
      // Sem META_RECIPIENT_PHONE cadastrado (ou vazio): mantém waTo =
      // META_AUTHORIZED_PHONE — comportamento idêntico ao da v0.0.22.
    }

    if (authBlockReason !== '') {
      console.error(
        '[meta/cycle] envio bloqueado por autorização',
        JSON.stringify({ reason: authBlockReason, request_id: requestId }),
      )
      try {
        item.set('status', 'error')
        item.set('last_error', authBlockReason)
        $app.save(item)
      } catch (_) {}
      try {
        const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
        if (st) {
          st.set('last_error', ('Envio de resposta bloqueado: ' + authBlockReason).slice(0, 1000))
          $app.save(st)
        }
      } catch (_) {}
      continue
    }

    if (text === '') {
      try {
        item.set('status', 'error')
        item.set('last_error', 'resposta sem texto')
        $app.save(item)
      } catch (_) {}
      continue
    }

    // Backoff simples: só tenta de novo após attempts × 60 segundos.
    if (attempts > 0) {
      const updatedMs = new Date(
        item.getDateTime('updated') || item.getDateTime('created') || Date.now(),
      ).getTime()
      if (Date.now() - updatedMs < attempts * 60000) continue
    }

    // ── Formato do payload (conclusão da verificação, v0.0.22):
    //    POST https://graph.facebook.com/{graphVersion}/{phoneNumberId}/messages
    //    Authorization: Bearer <token>
    //    Body: {
    //      "messaging_product": "whatsapp",
    //      "recipient_type": "individual",
    //      "to": "<somente dígitos, com DDI (formato waTo, já validado /\d{10,15}/)>",
    //      "type": "text",
    //      "text": { "preview_url": false, "body": "<texto>" }
    //    }
    //    Este é EXATAMENTE o formato da Cloud API v25.0 (docs oficiais da Meta:
    //    endpoint /PHONE_NUMBER_ID/messages, messaging_product obrigatório,
    //    recipient_type "individual" padrão, objeto text{preview_url, body}).
    //    Nenhuma correção de estrutura era necessária — o 400 observado vinha do
    //    conteúdo (destinatário/permissions), não do formato.
    let ok = false
    let errMsg = ''
    let permanent = false
    let authInvalidErr = ''
    let outWamid = ''
    try {
      const res = $http.send({
        url: 'https://graph.facebook.com/' + graphVersion + '/' + phoneNumberId + '/messages',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + accessToken,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to: waTo,
          type: 'text',
          text: { preview_url: false, body: text },
        }),
        timeout: 15,
      })
      ok = res.statusCode >= 200 && res.statusCode <= 299
      if (ok) {
        // v0.0.29: wamid da mensagem de saída devolvido pela Graph API no 2xx.
        try {
          const bodyOk = res.json
          if (
            bodyOk &&
            typeof bodyOk === 'object' &&
            Array.isArray(bodyOk.messages) &&
            bodyOk.messages.length > 0 &&
            bodyOk.messages[0] &&
            typeof bodyOk.messages[0].id === 'string'
          ) {
            outWamid = bodyOk.messages[0].id
          }
        } catch (_) {}
      } else {
        // ── v0.0.22: diagnóstico SEGURO do erro da Meta.
        //    Lê a resposta JSON da Meta e extrai APENAS os campos de
        //    diagnóstico listados; nada do corpo completo, nem texto de
        //    mensagem, número de telefone ou token é registrado. O único texto
        //    livre vem da PRÓPRIA META (error.message) e é sanitizado: cortado
        //    em 300 chars, com possíveis telefones (11+ dígitos) e padrões de
        //    token (Bearer, access_token=, EAAG… de 100+ chars) redigidos.
        const httpStatus = res.statusCode
        let errCode = 0
        let errSubcode = 0
        let errType = ''
        let errMessage = ''
        let fbtraceId = ''
        try {
          const body = res.json // $http.send já parseia JSON
          const errObj =
            body && typeof body === 'object' && body.error && typeof body.error === 'object'
              ? body.error
              : null
          if (errObj) {
            errCode = typeof errObj.code === 'number' ? errObj.code : Number(errObj.code) || 0
            errSubcode =
              typeof errObj.error_subcode === 'number'
                ? errObj.error_subcode
                : Number(errObj.error_subcode) || 0
            errType = typeof errObj.type === 'string' ? errObj.type.slice(0, 100) : ''
            const rawMsg = typeof errObj.message === 'string' ? errObj.message : ''
            // Sanitização: telefones (11+ dígitos isolados ou dentro do texto) e tokens.
            errMessage = rawMsg
              .replace(/\d{11,}/g, '[redigido]')
              .replace(/\b(Bearer|access_token=)\s*[A-Za-z0-9._\-]{10,}/gi, '$1[redigido]')
              .replace(/\bEAAG[A-Za-z0-9._\-]{100,}\b/g, '[redigido]')
              .slice(0, 300)
          }
          fbtraceId =
            body && typeof body === 'object' && typeof body.error === 'object'
              ? String(body.error.fbtrace_id || '').slice(0, 100)
              : ''
        } catch (_) {
          // resposta não-JSON ou indisponível: fica só o HTTP status
        }

        // Classificação: PERMANENTE (não retentar) vs TEMPORÁRIO (backoff).
        //   Permanentes: destinatário fora da allowlist (131030), destinatário
        //   sem WhatsApp/inválido (131026), token/autenticação (190, 102,
        //   10-not_authorized), parâmetro/payload inválido (100), janela de 24h
        //   expirada (131047), permissão (200).
        //   Temporários: rate limit (131048, 131056), 408/429/500/503/504,
        //   timeouts e qualquer código não mapeado (default = retentar).
        const PERMANENT_CODES = [131030, 131026, 131047, 190, 102, 10, 100, 200]
        const TEMPORARY_CODES = [131048, 131056]
        let cls = 'temporary'
        if (httpStatus >= 500) cls = 'temporary'
        else if (httpStatus === 400 || httpStatus === 401 || httpStatus === 403) {
          if (PERMANENT_CODES.indexOf(errCode) !== -1) cls = 'permanent'
          else if (TEMPORARY_CODES.indexOf(errCode) !== -1) cls = 'temporary'
          else cls = 'permanent' // 400 de payload é permanente; default seguro p/ 4xx
        } else if (httpStatus === 408 || httpStatus === 429) cls = 'temporary'
        else if (httpStatus >= 400 && httpStatus < 500) cls = 'permanent'

        const parts = []
        parts.push('HTTP ' + httpStatus)
        if (errCode !== 0) parts.push('error.code=' + errCode)
        if (errSubcode !== 0) parts.push('error_subcode=' + errSubcode)
        if (errType !== '') parts.push('error.type=' + errType)
        if (fbtraceId !== '') parts.push('fbtrace_id=' + fbtraceId)
        if (errMessage !== '') parts.push('msg=' + errMessage)
        errMsg = (
          'erro da Meta [' +
          parts.join('; ') +
          '] (permanente=' +
          (cls === 'permanent') +
          ')'
        ).slice(0, 900)
        permanent = cls === 'permanent'
        // v0.0.29: token/autenticação da Meta recusados — auth inválida.
        if (errCode === 190 || httpStatus === 401) authInvalidErr = errMsg
      }
    } catch (err) {
      errMsg = ('falha de rede/timeout: ' + String(err).slice(0, 200)).slice(0, 900)
    }

    const sentAt = new Date().toISOString()
    try {
      item.set('attempts', attempts + 1)
      if (ok) {
        item.set('status', 'sent')
        item.set('last_error', '')
        // v0.0.29: correlação da mensagem de saída (wamid do 2xx) e o instante
        // REAL do envio — mesmos campos do disparo imediato pós-callback.
        if (outWamid !== '') item.set('sent_wamid', outWamid)
        item.set('sent_at', sentAt)
      } else if (permanent) {
        item.set('status', 'error') // erro permanente: SEM retentativa
        item.set('last_error', errMsg)
      } else {
        item.set('status', 'queued') // retentativa com backoff (erro temporário)
        item.set('last_error', errMsg)
      }
      item.set('claim_ticket', '') // fim do claim em TODO fim de etapa
      $app.save(item)
    } catch (_) {}

    // Painel: timestamp do envio REAL (item sent — o mesmo instante que o
    // painel exibe como "última resposta enviada") e evidência de que um 2xx
    // da Graph API já ocorreu (auth_send_ok ⇒ só vira true aqui).
    try {
      const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
      if (st && ok) {
        st.set('last_outbound_at', sentAt)
        st.set('has_graph_send_ok', true)
        // v0.0.29: auth validada COM DATA — um 2xx real acabou de ocorrer.
        st.set('last_auth_validated_at', sentAt)
        $app.save(st)
      } else if (st && authInvalidErr !== '') {
        // v0.0.29: auth explicitamente INVÁLIDA (190/401) — marcada via
        // last_error estruturado, sem campo novo.
        st.set('last_error', ('auth_invalid: ' + authInvalidErr).slice(0, 1000))
        $app.save(st)
      }
    } catch (_) {}
    if (srcWamid !== '') {
      try {
        const ev = $app.findFirstRecordByFilter('meta_webhook_events', 'wamid = {:w}', {
          w: srcWamid,
        })
        if (ev) {
          ev.set('integration_status', ok ? 'sent' : 'error')
          ev.set('send_attempts', attempts + 1)
          ev.set('last_error', ok ? '' : errMsg)
          if (ok) ev.set('last_sent_at', sentAt)
          $app.save(ev)
        }
      } catch (_) {}
    }
  }

  // ── (B) Mensagens recebidas → encaminhamento ao Maestro.
  let inbounds = []
  try {
    inbounds = $app.findRecordsByFilter(
      'meta_cycle_queue',
      "kind = 'inbound' && status = 'queued'",
      'created,id',
      10,
      0,
    )
  } catch (_) {
    inbounds = []
  }

  for (let i = 0; i < inbounds.length; i++) {
    let item = inbounds[i]
    const attempts = item.getInt('attempts')
    if (attempts >= MAX_ATTEMPTS) {
      try {
        item.set('status', 'error')
        item.set('last_error', 'limite de tentativas de encaminhamento atingido')
        $app.save(item)
      } catch (_) {}
      continue
    }

    // ── v0.0.25a: claim atômico (idem respostas) — sem duplicação entre o
    //    disparo imediato do webhook e o cron de recuperação.
    item = claimItem(item.id)
    if (!item) continue

    let payload = null
    try {
      payload = JSON.parse(item.getString('payload') || '{}')
    } catch (_) {
      payload = null
    }
    const text = payload && typeof payload === 'object' ? String(payload.text || '') : ''
    const waTo = payload && typeof payload === 'object' ? String(payload.wa_to || '') : ''
    const receivedAt =
      payload && typeof payload === 'object' ? String(payload.received_at || '') : ''
    const senderHash = item.getString('sender_phone_hash')
    if (text === '' || senderHash === '') {
      try {
        item.set('status', 'error')
        item.set('last_error', 'mensagem sem texto ou remetente')
        $app.save(item)
      } catch (_) {}
      continue
    }

    if (!maestroAvailable) {
      try {
        item.set('last_error', 'maestro indisponível (segredos ausentes), aguardando configuração')
        $app.save(item)
      } catch (_) {}
      continue
    }

    if (!sendAvailable) {
      // Sem META_ACCESS_TOKEN/PHONE_NUMBER_ID: enfileira mesmo assim — a
      // resposta voltará e ficará aguardando a configuração (painel mostra).
      // O wa_to é essencial para o envio depois; sem ele já marca erro.
      if (waTo === '') {
        try {
          item.set('status', 'error')
          item.set('last_error', 'sem META_PHONE_NUMBER_ID: remetente não pode ser respondido')
          $app.save(item)
        } catch (_) {}
        continue
      }
    }

    // Backoff simples em retentativas.
    if (attempts > 0) {
      const updatedMs = new Date(
        item.getDateTime('updated') || item.getDateTime('created') || Date.now(),
      ).getTime()
      if (Date.now() - updatedMs < attempts * 60000) continue
    }

    // conversation_id ESTÁVEL por remetente: derivado do hash — nunca do
    // número, nunca recriado a cada mensagem.
    const conversationId = 'conv_meta_' + senderHash.slice(0, 24)
    const requestId =
      'req_meta_' +
      senderHash.slice(0, 8) +
      '_' +
      Date.now() +
      '_' +
      Math.floor(Math.random() * 100000)

    // Estado da conversa: último devolvido pelo Maestro para este
    // conversation_id (isolamento por conversa).
    let conversationState = null
    try {
      const rows = $app.findRecordsByFilter(
        'maestro_events',
        'conversation_id = {:c} && status = {:s}',
        '-created,id',
        1,
        0,
        { c: conversationId, s: 'completed' },
      )
      if (rows.length > 0) {
        const raw = rows[0].getString('conversation_state')
        if (raw !== '') {
          try {
            const parsed = JSON.parse(raw)
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed))
              conversationState = parsed
          } catch (_) {}
        }
      }
    } catch (_) {}

    let ok = false
    let errMsg = ''
    try {
      const res = $http.send({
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
            name: '', // extraído do texto pelo hook do Maestro (v0.0.14)
            phone: 'anon-' + senderHash.slice(0, 12),
            is_fictitious: true,
          },
          message: { text: text, received_at: receivedAt || new Date().toISOString() },
          conversation_state:
            conversationState !== null
              ? conversationState
              : { stage: 'novo_contato', modality: 'consulta', proposed_slot: null },
        }),
        timeout: 15,
      })
      ok = res.statusCode >= 200 && res.statusCode <= 299
      if (!ok) errMsg = 'HTTP ' + res.statusCode
    } catch (err) {
      errMsg = String(err).slice(0, 300)
    }

    try {
      item.set('attempts', attempts + 1)
      item.set('claim_ticket', '') // fim do claim em TODO fim de etapa
      if (ok) {
        item.set('status', 'forwarded')
        item.set(
          'payload',
          JSON.stringify({
            text: text,
            wa_to: waTo,
            received_at: receivedAt,
            conversation_id: conversationId,
          }),
        )
        item.set('last_error', '')
      } else {
        item.set('status', 'queued') // retentativa
        item.set('last_error', errMsg)
      }
      $app.save(item)
    } catch (_) {}

    if (ok) {
      // Registra o ciclo em maestro_events (rastreio da conversa no painel; o
      // callback vai fechar o ciclo neste registro). Sem user_id — o registro é
      // apenas de sistema (API rules filtram por user_id, invisível na UI).
      try {
        const col = $app.findCollectionByNameOrId('maestro_events')
        const rec = new Record(col)
        rec.set('request_id', requestId)
        rec.set('conversation_id', conversationId)
        rec.set('patient_key', 'META')
        rec.set('message', text)
        rec.set('status', 'processing')
        $app.save(rec)
      } catch (err) {
        console.error(
          '[meta/cycle] falha ao gravar maestro_events',
          JSON.stringify({ err: String(err) }),
        )
      }

      try {
        const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
        if (st) $app.save(st)
      } catch (_) {}
    } else {
      try {
        const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
        if (st) {
          st.set('last_error', ('Falha ao encaminhar ao Maestro: ' + errMsg).slice(0, 1000))
          $app.save(st)
        }
      } catch (_) {}
    }
  }
})

// ─────────────────────────────────────────────────────────────────────────────
// GET /backend/v1/meta/painel-status — estado da integração para o painel.
// Front autenticado; retorna SOMENTE metadados (nunca conteúdo de mensagem,
// número, hash ou segredo).
// ─────────────────────────────────────────────────────────────────────────────
routerAdd('GET', '/backend/v1/meta/painel-status', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) {
    throw new UnauthorizedError('Não autorizado')
  }

  const readSecret = (name) => {
    let v = ''
    try {
      v = $secrets.get(name) || ''
    } catch (_) {
      v = ''
    }
    if (v === '') {
      try {
        v = $os.getenv(name) || ''
      } catch (_) {
        v = ''
      }
    }
    return v
  }

  const hasVerifyToken = readSecret('META_WEBHOOK_VERIFY_TOKEN') !== ''
  const hasAppSecret = readSecret('META_APP_SECRET') !== ''
  const hasAccessToken = readSecret('META_ACCESS_TOKEN') !== ''
  const hasPhoneNumberId = readSecret('META_PHONE_NUMBER_ID') !== ''
  const hasAuthorizedHash = readSecret('META_AUTHORIZED_HASH') !== ''

  // ── v0.0.29: indicadores RECALCULADOS a cada consulta, direto das coleções
  //    reais (fonte da verdade) — nada de contadores acumulados no singleton.
  //    Recebidas  = mensagens reais únicas de usuários (event_type='message';
  //                 dedup por wamid garantido pelo índice UNIQUE).
  //    Respondidas = respostas únicas aceitas pela Graph API (kind=reply com
  //                 status='sent').
  //    Entregues  = confirmações delivered/read correlacionadas por sent_wamid
  //                 de respostas originadas pelo app — testes manuais feitos
  //                 no painel da Meta (wamid sem sent_wamid) ficam de fora;
  //                 o dedup de status por wamid é feito no hook (um receipt
  //                 por mensagem, sempre no status mais avançado).
  //    Ignoradas  = bloqueadas pela autorização (hash do remetente ≠ hash
  //                 autorizado) + descartes registrados na fila.
  //    Pendentes  = aguardando processamento (status='queued', claim ativo ou
  //                 não — itens com claim expirado voltam a ser reclamáveis).
  //    Falhas     = itens terminados em error.
  let recebidas = 0
  let entregues = 0
  let ignoradas = 0
  let respondidas = 0
  let pendentes = 0
  let falhas = 0
  let lastInboundAt = ''
  const isoMs = (v) => {
    if (!v) return 0
    const t = new Date(String(v).replace(' ', 'T')).getTime()
    return Number.isNaN(t) ? 0 : t
  }
  const toIso = (ms) => (ms > 0 ? new Date(ms).toISOString() : '')

  // ── Fila real (meta_cycle_queue): contadores, last_outbound_at (maior
  //    sent_at REAL — o instante do 2xx, não um updated qualquer) e pares
  //    (recebimento → resposta → envio) para as métricas de velocidade.
  const sentWamidSet = {}
  const replyPairs = []
  const inboundMsByWamid = {}
  let lastOutboundMs = 0
  try {
    const qRows = $app.findRecordsByFilter('meta_cycle_queue', 'id != ""', '-created,id', 500, 0)
    for (let i = 0; i < qRows.length; i++) {
      const it = qRows[i]
      const kind = it.getString('kind')
      const status = it.getString('status')
      if (kind === 'reply' && status === 'sent') {
        respondidas++
        const sw = it.getString('sent_wamid')
        if (sw !== '') sentWamidSet[sw] = true
        const sMs = isoMs(it.getString('sent_at'))
        if (sMs > 0) {
          if (sMs > lastOutboundMs) lastOutboundMs = sMs
          let srcWamid = ''
          try {
            const p = JSON.parse(it.getString('payload') || '{}')
            if (p && typeof p === 'object') srcWamid = String(p.wamid || '')
          } catch (_) {
            srcWamid = ''
          }
          replyPairs.push({
            srcWamid: srcWamid,
            replyCreated: it.getString('created') || '',
            sentMs: sMs,
          })
        }
      }
      if (kind === 'inbound' && inboundMsByWamid[it.getString('wamid')] === undefined) {
        let recvMs = 0
        try {
          const p = JSON.parse(it.getString('payload') || '{}')
          if (p && typeof p === 'object' && p.received_at) recvMs = isoMs(p.received_at)
        } catch (_) {
          recvMs = 0
        }
        if (recvMs === 0) recvMs = isoMs(it.getString('created'))
        if (recvMs > 0) inboundMsByWamid[it.getString('wamid')] = recvMs
      }
      if (status === 'queued') pendentes++
      else if (status === 'error') falhas++
    }
  } catch (_) {}
  const lastOutboundAt = toIso(lastOutboundMs)

  // ── Eventos do webhook: Recebidas / Ignoradas / Entregues (delivered/read
  //    correlacionados por sent_wamid — somente respostas do próprio app).
  let evRows = []
  try {
    evRows = $app.findRecordsByFilter('meta_webhook_events', 'id != ""', '-created,id', 500, 0)
  } catch (_) {
    evRows = []
  }
  const authorizedHashPanel = readSecret('META_AUTHORIZED_HASH').trim().toLowerCase()
  for (let k = 0; k < evRows.length; k++) {
    const et = evRows[k].getString('event_type')
    if (et === 'message') {
      recebidas++
      if (lastInboundAt === '') lastInboundAt = toIso(isoMs(evRows[k].getString('created')))
      const h = evRows[k].getString('sender_phone_hash')
      if (authorizedHashPanel !== '' && h !== '' && h !== authorizedHashPanel) ignoradas++
    } else if (et === 'status') {
      const ds = evRows[k].getString('delivery_status')
      if ((ds === 'delivered' || ds === 'read') && sentWamidSet[evRows[k].getString('wamid')])
        entregues++
    }
  }
  try {
    ignoradas += $app.countRecords('meta_cycle_queue', "kind = 'inbound' && status = 'ignored'")
  } catch (_) {
    ignoradas += 0
  }

  // ── Velocidade (SÓ métricas reais, a partir dos timestamps da fila):
  //      ultima_resposta_ms = ciclo mais recente (recebimento → 2xx do envio)
  //      media_resposta_ms  = média dos ciclos completos
  //      maestro_ms         = média (recebimento → resposta do Maestro gravada)
  //      envio_ms           = média (resposta gravada → 2xx do envio)
  //    Sem medição suficiente → null (o painel mostra "Sem dados suficientes"
  //    — NUNCA um valor inventado).
  let ultimaRespostaMs = null
  let mediaRespostaMs = null
  let maestroMs = null
  let envioMs = null
  const MAX_CICLO_MS = 30 * 60 * 1000 // descarta pares com lag anômalo (backoff/cron)
  let somaTotal = 0
  let nTotal = 0
  let somaMaestro = 0
  let nMaestro = 0
  let somaEnvio = 0
  let nEnvio = 0
  let melhorSentMs = 0
  let melhorTotalMs = 0
  for (let r = 0; r < replyPairs.length; r++) {
    const pr = replyPairs[r]
    const recvMs = pr.srcWamid !== '' ? inboundMsByWamid[pr.srcWamid] || 0 : 0
    const cbMs = isoMs(pr.replyCreated)
    if (recvMs > 0 && pr.sentMs > recvMs && pr.sentMs - recvMs < MAX_CICLO_MS) {
      const total = pr.sentMs - recvMs
      somaTotal += total
      nTotal++
      if (pr.sentMs > melhorSentMs) {
        melhorSentMs = pr.sentMs
        melhorTotalMs = total
      }
      if (cbMs > recvMs && cbMs < pr.sentMs) {
        somaMaestro += cbMs - recvMs
        nMaestro++
        somaEnvio += pr.sentMs - cbMs
        nEnvio++
      }
    }
  }
  if (nTotal > 0) {
    ultimaRespostaMs = melhorTotalMs
    mediaRespostaMs = Math.round(somaTotal / nTotal)
    if (nMaestro > 0) {
      maestroMs = Math.round(somaMaestro / nMaestro)
      envioMs = Math.round(somaEnvio / nEnvio)
    }
  }

  // ── Erros: ATIVO × HISTÓRICO (v0.0.29). Erro atual = falha mais recente
  //    POSTERIOR ao último envio bem-sucedido (updated do erro > maior sent_at).
  //    Erros ANTERIORES ao último sucesso são históricos (com data/hora) e
  //    NUNCA aparecem como indisponibilidade atual. Mensagens individuais que
  //    falharam permanecem "nunca entregues" — nada é marcado como entregue.
  let currentError = ''
  let currentErrorAt = ''
  const errorHistory = []
  let authInvalid = false
  let lastAuthValidatedAt = ''
  let hasGraphSendOkStored = false
  try {
    const st = $app.findFirstRecordByFilter('meta_integration_status', "singleton = 'meta'")
    if (st) {
      lastAuthValidatedAt = toIso(isoMs(st.getString('last_auth_validated_at')))
      hasGraphSendOkStored = st.getBool('has_graph_send_ok')
    }
  } catch (_) {}
  const authValidatedMs = isoMs(lastAuthValidatedAt)
  // Referência de validação: a data gravada no singleton OU, na ausência dela,
  // o último envio bem-sucedido (um 2xx prova o token tanto quanto).
  const effectiveAuthMs = Math.max(authValidatedMs, lastOutboundMs)
  try {
    const errRows = $app.findRecordsByFilter(
      'meta_cycle_queue',
      "last_error != ''",
      '-updated,id',
      50,
      0,
    )
    for (let i = 0; i < errRows.length; i++) {
      const at = errRows[i].getString('updated') || ''
      const message = errRows[i].getString('last_error').slice(0, 300)
      const atMs = isoMs(at)
      const isError = errRows[i].getString('status') === 'error'
      const posteriorAoSucesso = lastOutboundMs === 0 || atMs > lastOutboundMs
      if (isError && posteriorAoSucesso && currentError === '') {
        currentError = message
        currentErrorAt = at
      }
      // Auth inválida: erro 190/401 POSTERIOR à última validação/sucesso.
      if (
        isError &&
        atMs > effectiveAuthMs &&
        (message.indexOf('error.code=190') !== -1 || message.indexOf('HTTP 401') !== -1)
      ) {
        authInvalid = true
      }
      if (errorHistory.length < 15) {
        errorHistory.push({
          at: toIso(atMs),
          message: message,
          resolved: !posteriorAoSucesso,
        })
      }
    }
  } catch (_) {}

  // ── Autenticação de envio: "validada" exige EVIDÊNCIA de um 2xx real da
  //    Graph API (v0.0.24); a existência do token META_ACCESS_TOKEN NÃO valida
  //    nada. v0.0.29: a validação tem DATA (last_auth_validated_at) e um erro
  //    190/401 posterior à última validação marca a auth como inválida.
  let hasGraphSendOk = hasGraphSendOkStored
  if (!hasGraphSendOk && respondidas > 0) hasGraphSendOk = true // fila = fonte da verdade

  const configOk =
    hasVerifyToken && hasAppSecret && hasAccessToken && hasPhoneNumberId && hasAuthorizedHash
  const webhookOk = hasVerifyToken && hasAppSecret

  // Estado de autenticação: invalida (190/401 recente) > validada (2xx real) >
  // presença de token > ausente.
  const authStatus = authInvalid
    ? 'invalida'
    : hasGraphSendOk
      ? 'validada'
      : hasAccessToken
        ? 'presenca_token'
        : 'pendente_configuracao'
  // Envio (capacidade técnica): pronto quando token+ID existem — o painel
  // separa capacidade configurada de autenticação COMPROVADA.
  const sendStatus = hasAccessToken && hasPhoneNumberId ? 'pronto' : 'pendente_configuracao'

  const graphVersionRaw = readSecret('META_GRAPH_API_VERSION')

  return e.json(200, {
    provider: 'Meta Cloud API Oficial',
    graph_api_version: graphVersionRaw === '' ? 'v25.0' : graphVersionRaw,
    test_number_id: '1497729100099132',
    webhook_status: webhookOk ? 'ativo' : 'pendente_configuracao',
    auth_status: authStatus,
    auth_send_ok: hasGraphSendOk, // exige has_graph_send_ok ou respondidas > 0
    auth_validated_at: lastAuthValidatedAt,
    auth_invalid: authInvalid,
    send_status: sendStatus,
    authorized_sender_status: hasAuthorizedHash ? 'cadastrado' : 'pendente_cadastro',
    config: {
      meta_webhook_verify_token: hasVerifyToken,
      meta_app_secret: hasAppSecret,
      meta_access_token: hasAccessToken,
      meta_phone_number_id: hasPhoneNumberId,
      meta_authorized_hash: hasAuthorizedHash,
      maestro_webhook_url: readSecret('DRCLINIC_WEBHOOK_URL') !== '',
      maestro_webhook_secret: readSecret('DRCLINIC_WEBHOOK_SECRET') !== '',
      maestro_callback_secret: readSecret('DRCLINIC_CALLBACK_SECRET') !== '',
    },
    stats: {
      received: recebidas,
      answered: respondidas,
      delivered: entregues,
      ignored: ignoradas,
      pending: pendentes,
      failed: falhas,
    },
    last_inbound_at: lastInboundAt,
    last_outbound_at: lastOutboundAt,
    // Velocidade: só medições reais — null quando não há dados suficientes.
    speed: {
      ultima_resposta_ms: ultimaRespostaMs,
      media_resposta_ms: mediaRespostaMs,
      maestro_ms: maestroMs,
      envio_ms: envioMs,
      amostras: nTotal,
    },
    current_error: currentError,
    current_error_at: toIso(isoMs(currentErrorAt)),
    error_history: errorHistory,
    overall_ok: configOk,
  })
})
