import pb from '@/lib/pocketbase/client'

export interface MaestroEvent {
  // campos exigidos pela constraint RecordModel do SDK PocketBase
  collectionId: string
  collectionName: string
  id: string
  request_id: string
  conversation_id: string
  message: string
  status: 'pending' | 'processing' | 'completed' | 'error'
  response_status?: number
  response_body?: string
  error?: string
  // v0.0.13 — continuidade de conversa / isolamento por paciente
  patient_key?: string
  conversation_state?: string
  // v0.0.14 — nome informado pelo paciente, persistido no contexto da conversa
  patient_name?: string
  created: string
  updated: string
}

export interface MaestroSendResult {
  id: string
  request_id: string
  conversation_id: string
  patient_key: string
  status: string
  webhook_http_status: number
}

export async function listMaestroEvents(): Promise<MaestroEvent[]> {
  return pb.collection<MaestroEvent>('maestro_events').getFullList({
    sort: '-created',
    requestKey: null,
  })
}

// Envia uma mensagem fictícia ao Maestro via rota backend autenticada.
// O segredo X-Webhook-Secret vive apenas no backend — nunca no frontend.
// v0.0.13: patient_key seleciona o paciente fictício (A/B) e conversation_id
// (opcional) continua a conversa existente; omitido, o backend abre conversa nova.
export async function sendMaestroMessage(
  message: string,
  options: { patientKey: 'A' | 'B'; conversationId?: string },
): Promise<MaestroSendResult> {
  return pb.send<MaestroSendResult>('/backend/v1/maestro/send', {
    method: 'POST',
    body: {
      message,
      patient_key: options.patientKey,
      conversation_id: options.conversationId || '',
    },
  })
}

// Executa o ping manual (validação local do callback, sem envio real).
export async function runMaestroPing(): Promise<{
  callback_secret_loaded: boolean
  can_test?: boolean
  results?: { test: string; status: number; err: string }[]
  request_id?: string
}> {
  return pb.send('/backend/v1/maestro/ping', { method: 'GET' })
}
