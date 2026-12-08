/**
 * v0.0.30 — Central de atendimentos (menu Conversas) — SOMENTE LEITURA.
 *
 * GET /backend/v1/conversas/central
 *
 * Agrupa maestro_events por conversation_id e anexa, por ordem cronológica:
 *  - status de envio das respostas, correlacionando cada evento "completed"
 *    com o item kind=reply correspondente em meta_cycle_queue (mesma ordem);
 *  - confirmação de entrega (sent/delivered/read) de meta_webhook_events
 *    pelo wamid de saída do item da fila.
 *
 * Regras: nenhuma escrita; nenhum dado sensível devolvido — hash do remetente,
 * telefone e segredos NUNCA aparecem na resposta. Autenticação obrigatória.
 * Não altera hooks, rotas ou fluxos existentes (arquivo novo e isolado).
 */
routerAdd('GET', '/backend/v1/conversas/central', (e) => {
  const auth = e.auth
  if (!auth || !auth.id) {
    throw new UnauthorizedError('Não autorizado')
  }

  const isoOf = (rec, field) => {
    try {
      const dt = rec.getDateTime(field)
      if (!dt) return ''
      const s = dt.string()
      if (!s) return ''
      const d = new Date(s)
      return isNaN(d.getTime()) ? '' : d.toISOString()
    } catch (_) {
      return ''
    }
  }

  // ── Confirmações de entrega por wamid (status mais avançado vence) ─────────
  const RANK = { sent: 1, delivered: 2, read: 3 }
  const deliveryByWamid = {}
  try {
    const rows = $app.findRecordsByFilter(
      'meta_webhook_events',
      "event_type = 'status'",
      '-created,id',
      500,
      0,
    )
    for (let i = 0; i < rows.length; i++) {
      const w = rows[i].getString('wamid')
      const st = rows[i].getString('delivery_status')
      if (w === '' || st === '') continue
      const cur = deliveryByWamid[w]
      if (!cur || (RANK[st] || 0) > (RANK[cur] || 0)) deliveryByWamid[w] = st
    }
  } catch (_) {}

  // ── Itens da fila por conversa (conv = conv_meta_<24 primeiros do hash>) ──
  const convOfHash = (h) => 'conv_meta_' + String(h).slice(0, 24)
  const inboundByConv = {}
  const replyByConv = {}
  try {
    const rows = $app.findRecordsByFilter('meta_cycle_queue', '', '-created,id', 800, 0)
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]
      const kind = r.getString('kind')
      if (kind !== 'inbound' && kind !== 'reply') continue
      const hash = r.getString('sender_phone_hash')
      if (hash === '') continue
      const conv = convOfHash(hash)
      let text = ''
      try {
        const p = JSON.parse(r.getString('payload') || '{}')
        text = kind === 'reply' ? String(p.reply_text || '') : String(p.text || '')
      } catch (_) {}
      const item = {
        id: r.id,
        status: r.getString('status'),
        wamid: r.getString('wamid'),
        sent_at: isoOf(r, 'sent_at'),
        last_error: r.getString('last_error'),
      }
      if (kind === 'inbound') {
        if (!inboundByConv[conv]) inboundByConv[conv] = []
        inboundByConv[conv].push(item)
      } else {
        if (!replyByConv[conv]) replyByConv[conv] = []
        replyByConv[conv].push(item)
      }
    }
  } catch (_) {}

  // ── Eventos do Maestro agrupados por conversa ──────────────────────────────
  const convs = {}
  const order = []
  let evRows = []
  try {
    evRows = $app.findRecordsByFilter('maestro_events', '', '-created,id', 800, 0)
  } catch (_) {}
  for (let i = 0; i < evRows.length; i++) {
    const conv = evRows[i].getString('conversation_id')
    if (conv === '') continue
    if (!convs[conv]) {
      convs[conv] = []
      order.push(conv)
    }
    convs[conv].push(evRows[i])
  }

  const parseStateStage = (raw) => {
    try {
      const p = JSON.parse(raw || '{}')
      return typeof p.stage === 'string' ? p.stage : ''
    } catch (_) {
      return ''
    }
  }
  const parseReplyText = (body) => {
    try {
      const p = JSON.parse(body || '{}')
      if (typeof p.reply === 'string' && p.reply.trim() !== '') return p.reply
    } catch (_) {}
    return ''
  }

  const result = []
  for (let c = 0; c < order.length; c++) {
    const conv = order[c]
    const eventsAsc = convs[conv].slice().reverse() // created DESC → ASC
    let patientName = ''
    let stage = ''
    let patientKey = ''
    let hasSendError = false
    let lastSendError = ''
    const inq = inboundByConv[conv] ? inboundByConv[conv].slice().reverse() : [] // ASC
    const repq = replyByConv[conv] ? replyByConv[conv].slice().reverse() : []
    let ii = 0
    let ri = 0
    const messages = []

    for (let k = 0; k < eventsAsc.length; k++) {
      const r = eventsAsc[k]
      const evStatus = r.getString('status')
      if (patientKey === '') patientKey = r.getString('patient_key')
      if (patientName === '') {
        const n = r.getString('patient_name')
        if (n.trim() !== '') patientName = n.trim()
      }
      const sStage = parseStateStage(r.getString('conversation_state'))
      if (sStage !== '') stage = sStage

      // Mensagem recebida do participante.
      const msgText = r.getString('message')
      if (msgText.trim() !== '') {
        const q = ii < inq.length ? inq[ii] : null
        if (q) ii++
        if (q && q.status === 'error') {
          hasSendError = true
          lastSendError = q.last_error
        }
        messages.push({
          id: r.id + ':in',
          direction: 'in',
          text: msgText,
          at: isoOf(r, 'created'),
          send_status: '',
          delivery_status: '',
          send_error: '',
        })
      }

      // Resposta da secretária virtual (reply do Maestro via fila Meta).
      const replyText = parseReplyText(r.getString('response_body'))
      if (replyText !== '') {
        const q = ri < repq.length ? repq[ri] : null
        if (q) ri++
        const delivery = q && q.wamid !== '' ? deliveryByWamid[q.wamid] || '' : ''
        const qErr = q && q.status === 'error' ? q.last_error : ''
        const evErr = evStatus === 'error' ? r.getString('error') : ''
        if (qErr !== '' || evErr !== '') {
          hasSendError = true
          lastSendError = qErr !== '' ? qErr : evErr
        }
        messages.push({
          id: r.id + ':out',
          direction: 'out',
          text: replyText,
          at: isoOf(r, 'updated') || isoOf(r, 'created'),
          send_status: q ? q.status : '',
          delivery_status: delivery,
          send_error: (qErr || evErr).slice(0, 300),
        })
      }
    }

    const last = messages.length > 0 ? messages[messages.length - 1] : null
    result.push({
      conversation_id: conv,
      patient_name: patientName,
      patient_key: patientKey,
      stage: stage,
      last_message: last ? last.text : '',
      last_message_direction: last ? last.direction : 'in',
      last_activity_at: last ? last.at : '',
      owner_user_id: convs[conv].length > 0 ? convs[conv][0].getString('user_id') : '',
      has_send_error: hasSendError,
      last_send_error: lastSendError,
      messages: messages, // ordem crescente; a UI rola para o fim
    })
  }

  // Somente conversas do usuário autenticado (o id NUNCA vai na URL) e a lista
  // ordenada das mais recentes para as mais antigas.
  const mine = result.filter((c) => c.owner_user_id === auth.id)
  for (let i = 0; i < mine.length; i++) delete mine[i].owner_user_id
  mine.sort((a, b) => String(b.last_activity_at).localeCompare(String(a.last_activity_at)))

  e.json(200, { conversations: mine, generated_at: new Date().toISOString() })
})
