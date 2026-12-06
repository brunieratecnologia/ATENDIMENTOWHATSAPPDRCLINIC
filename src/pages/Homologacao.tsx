import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  ServerCrash,
  Stethoscope,
  TestTube2,
  User as UserIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useAuth } from '@/hooks/use-auth'
import { useRealtime } from '@/hooks/use-realtime'
import {
  listMaestroEvents,
  runMaestroPing,
  sendMaestroMessage,
  type MaestroEvent,
} from '@/services/maestro_service'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import {
  computeCurrentState,
  conversationTitle,
  deriveDiagnostics,
  formatStateValue,
  parseReply,
} from '@/lib/maestro-state'

const STATUS_META: Record<
  MaestroEvent['status'],
  { label: string; variant: 'secondary' | 'outline' | 'default' | 'destructive' }
> = {
  pending: { label: 'Pendente', variant: 'secondary' },
  processing: { label: 'Processando', variant: 'outline' },
  completed: { label: 'Concluída', variant: 'default' },
  error: { label: 'Erro', variant: 'destructive' },
}

const PATIENTS = ['A', 'B'] as const
type PatientKey = (typeof PATIENTS)[number]

function StatusBadge({ status }: { status: MaestroEvent['status'] }) {
  const meta = STATUS_META[status] || { label: status, variant: 'outline' as const }
  return <Badge variant={meta.variant}>{meta.label}</Badge>
}

function formatTimestamp(value?: string) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' })
}

export default function Homologacao() {
  const { user } = useAuth()
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [pinging, setPinging] = useState(false)
  const [events, setEvents] = useState<MaestroEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedPatient, setSelectedPatient] = useState<PatientKey>('A')
  const [conversations, setConversations] = useState<Record<PatientKey, string | null>>({
    A: null,
    B: null,
  })

  // Conversa ATUAL de cada paciente, derivada do BANCO: é a do evento mais
  // recente (created DESC, empate → id DESC) — o mesmo critério do hook send.
  // Assim, depois de reiniciar o navegador ou trocar de aba, a conversa ativa
  // continua a mesma e o histórico NUNCA fica vazio por divergência de id
  // (o estado local da sessão anterior não sobrevive a um recarregamento).
  const deriveConversations = (data: MaestroEvent[]): Record<PatientKey, string | null> => {
    const next: Record<PatientKey, string | null> = { A: null, B: null }
    for (const ev of data) {
      const pk = ev.patient_key
      if (pk !== 'A' && pk !== 'B') continue
      if (next[pk] === null) next[pk] = ev.conversation_id
    }
    return next
  }

  const loadEvents = useCallback(async () => {
    try {
      const data = await listMaestroEvents()
      setEvents(data)
      // Filtra só eventos com patient_key definido (A/B) — pings/legados não entram.
      setConversations(deriveConversations(data))
    } catch (err) {
      console.error('Erro ao carregar histórico maestro_events')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!user) return
    loadEvents()
  }, [user, loadEvents])

  // Histórico se atualiza sozinho quando o callback grava a resposta.
  useRealtime<MaestroEvent>(
    'maestro_events',
    () => {
      if (user) loadEvents()
    },
    !!user,
  )

  // Enquanto houver envio sem resposta final, consulta o banco periodicamente:
  // assim a tela sai de "Processando" mesmo se o evento realtime não chegar.
  const hasOpenEvent = useMemo(
    () => events.some((ev) => ev.status === 'pending' || ev.status === 'processing'),
    [events],
  )
  useEffect(() => {
    if (!user || !hasOpenEvent) return
    const timer = window.setInterval(() => {
      loadEvents()
    }, 3000)
    return () => window.clearInterval(timer)
  }, [user, hasOpenEvent, loadEvents])

  const handleSend = async () => {
    const trimmed = message.trim()
    if (!trimmed) {
      toast.error('Digite uma mensagem fictícia antes de enviar')
      return
    }
    const currentConv = conversations[selectedPatient]
    setSending(true)
    try {
      const result = await sendMaestroMessage(trimmed, {
        patientKey: selectedPatient,
        conversationId: currentConv || undefined,
      })
      toast.success('Mensagem enviada ao Maestro', {
        description: `request_id: ${result.request_id} · HTTP ${result.webhook_http_status}`,
      })
      setMessage('')
      // A conversa atual é sempre rederivada do banco (loadEvents) — nada é
      // guardado só em estado local, então o id da tela nunca diverge do id
      // que o hook grava (fonte do histórico vazio da v0.0.13). Enquanto
      // loadEvents não chega, já sincroniza com o id confirmado pelo backend:
      // o filtro do histórico usa este id e a mensagem enviada nunca "some".
      setConversations((prev) => ({ ...prev, [selectedPatient]: result.conversation_id }))
      await loadEvents()
    } catch (err) {
      toast.error('Erro ao enviar ao Maestro', { description: getErrorMessage(err) })
    } finally {
      setSending(false)
    }
  }

  const handleNewConversation = (patient: PatientKey) => {
    setConversations((prev) => ({ ...prev, [patient]: null }))
    setMessage('')
    toast.info(`Nova conversa aberta para o paciente ${patient}`)
  }

  const handlePing = async () => {
    setPinging(true)
    try {
      const res = await runMaestroPing()
      if (!res.callback_secret_loaded) {
        toast.error('DRCLINIC_CALLBACK_SECRET não configurado', {
          description: 'Cadastre o segredo no painel para habilitar o teste do callback.',
        })
        return
      }
      const results = res.results || []
      const ok =
        results.some((r) => r.test === 'callback_with_valid_secret' && r.status === 200) &&
        results.some((r) => r.test === 'callback_without_secret' && r.status === 401) &&
        results.some((r) => r.test === 'callback_duplicate' && r.status === 409)
      if (ok) {
        toast.success(
          'Callback validado: segredo correto aceito, ausência recusada, duplicado recusado',
        )
      } else {
        toast.error('Callback com resultado inesperado', {
          description: results.map((r) => `${r.test}: ${r.status || r.err}`).join(' · '),
        })
      }
      await loadEvents()
    } catch (err) {
      toast.error('Erro ao executar teste do callback', { description: getErrorMessage(err) })
    } finally {
      setPinging(false)
    }
  }

  // Mensagens do paciente selecionado, da conversa atual (mais antiga primeiro).
  const patientEvents = useMemo(
    () =>
      events
        .filter((ev) => {
          if (ev.patient_key !== selectedPatient) return false
          const conv = conversations[selectedPatient]
          return conv ? ev.conversation_id === conv : true
        })
        .slice()
        .reverse(),
    [events, selectedPatient, conversations],
  )

  // Painel de diagnóstico: nome (persistido no problema 1), data e horário
  // propostos (derivados do proposed_slot) e última atualização do registro.
  const diagnostics = useMemo(
    () =>
      deriveDiagnostics(patientEvents.map((ev) => ({ ...ev, updated: ev.updated || ev.created }))),
    [patientEvents],
  )

  // Outras conversas do mesmo paciente (para diagnóstico; clicáveis para retomar).
  const otherConversations = useMemo(() => {
    const conv = conversations[selectedPatient]
    const seen = new Set<string>()
    return events
      .filter((ev) => ev.patient_key === selectedPatient && ev.conversation_id !== conv)
      .filter((ev) => (seen.has(ev.conversation_id) ? false : (seen.add(ev.conversation_id), true)))
  }, [events, selectedPatient, conversations])

  const currentState = useMemo(() => computeCurrentState(patientEvents), [patientEvents])

  return (
    <div className="max-w-4xl mx-auto space-y-6" aria-label="Homologação Maestro">
      <div>
        <h1 className="font-serif text-2xl font-bold text-primary tracking-tight">
          Homologação — Maestro
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Ambiente de testes da integração com o sistema de agendamentos. Use apenas mensagens
          fictícias — nenhum paciente real é envolvido.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Paciente fictício</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Seleção de paciente fictício"
          >
            {PATIENTS.map((pk) => (
              <Button
                key={pk}
                variant={selectedPatient === pk ? 'default' : 'outline'}
                onClick={() => setSelectedPatient(pk)}
                aria-pressed={selectedPatient === pk}
              >
                <UserIcon className="w-4 h-4 mr-2" aria-hidden="true" />
                Paciente {pk}
              </Button>
            ))}
            <Button
              variant="outline"
              onClick={() => handleNewConversation(selectedPatient)}
              aria-label={`Abrir nova conversa para o paciente ${selectedPatient}`}
            >
              <MessageSquarePlus className="w-4 h-4 mr-2" aria-hidden="true" />
              Nova conversa
            </Button>
          </div>
          <div className="rounded-lg bg-muted/60 p-3 space-y-1">
            <Label className="text-xs text-muted-foreground">
              Conversa atual — Paciente {selectedPatient}
            </Label>
            <p className="text-sm font-mono break-all" aria-live="polite">
              {conversations[selectedPatient] || '(nova — gerada no próximo envio)'}
            </p>
            {otherConversations.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {otherConversations.length} conversa(s) anterior(es) deste paciente — retomável(is)
                em "Outras conversas", abaixo do histórico.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Nova mensagem fictícia</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="maestro-message">Mensagem fictícia — Paciente {selectedPatient}</Label>
            <Textarea
              id="maestro-message"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex.: Olá, gostaria de agendar uma consulta de rotina."
              rows={4}
              maxLength={2000}
              autoComplete="off"
              disabled={sending}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={handleSend} disabled={sending || !message.trim()}>
              {sending ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <Send className="w-4 h-4 mr-2" />
              )}
              Enviar ao Maestro
            </Button>
            <Button variant="outline" onClick={handlePing} disabled={pinging}>
              {pinging ? (
                <Loader2 className="w-4 h-4 mr-2 animate-spin" />
              ) : (
                <TestTube2 className="w-4 h-4 mr-2" />
              )}
              Testar callback
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            O botão "Enviar ao Maestro" dispara um POST autenticado ao webhook externo e continua a
            conversa atual do paciente {selectedPatient}. "Testar callback" valida localmente a
            recepção assíncrona — nada é enviado ao Maestro. Segredos não são exibidos nesta tela.
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Stethoscope className="w-4 h-4" aria-hidden="true" />
            Estado atual da conversa — Paciente {selectedPatient}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <div>
              <dt className="text-xs text-muted-foreground">Etapa do atendimento</dt>
              <dd className="font-medium">{formatStateValue(currentState?.stage)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Modalidade</dt>
              <dd className="font-medium">{formatStateValue(currentState?.modality)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Data proposta</dt>
              <dd className="font-medium">{diagnostics.proposedDate}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Horário proposto</dt>
              <dd className="font-medium">{diagnostics.proposedTime}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Nome do paciente</dt>
              <dd className="font-medium">{diagnostics.patientName || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-foreground">Atualizado em</dt>
              <dd className="font-medium">{formatTimestamp(diagnostics.lastUpdated)}</dd>
            </div>
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            Histórico — Paciente {selectedPatient}{' '}
            {conversationTitle(conversations[selectedPatient])}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : patientEvents.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center gap-2 text-muted-foreground">
              <ServerCrash className="w-8 h-8 opacity-40" />
              <p className="text-sm">Nenhuma mensagem do paciente {selectedPatient} ainda.</p>
            </div>
          ) : (
            <ScrollArea className="max-h-[480px] pr-3">
              <ul className="space-y-3">
                {patientEvents.map((ev) => (
                  <li key={ev.id}>
                    <div className="border border-border rounded-xl p-4 space-y-2 bg-white/60">
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <p className="text-sm font-medium text-primary break-words">
                            {ev.message || '(sem mensagem)'}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono break-all">
                            request_id: {ev.request_id}
                          </p>
                        </div>
                        <StatusBadge status={ev.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        <span>{formatTimestamp(ev.created)}</span>
                        {typeof ev.response_status === 'number' && ev.response_status > 0 && (
                          <span>HTTP {ev.response_status}</span>
                        )}
                      </div>
                      {ev.status === 'processing' && (
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          Aguardando a resposta do Maestro…
                        </p>
                      )}
                      {ev.status === 'completed' && ev.response_body && (
                        <div className="rounded-lg bg-muted/60 p-3 text-xs whitespace-pre-wrap break-words">
                          {parseReply(ev.response_body)}
                        </div>
                      )}
                      {ev.status === 'error' && ev.error && (
                        <div className="rounded-lg bg-destructive/10 p-3 text-xs text-destructive whitespace-pre-wrap break-all">
                          {ev.error}
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {otherConversations.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              Outras conversas — Paciente {selectedPatient}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {otherConversations.map((ev) => (
                <Button
                  key={ev.id}
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setConversations((prev) => ({
                      ...prev,
                      [selectedPatient]: ev.conversation_id,
                    }))
                  }
                  aria-label={`Retomar conversa ${ev.conversation_id}`}
                >
                  <RefreshCw className="w-3 h-3 mr-1" aria-hidden="true" />
                  {ev.conversation_id.slice(0, 24)}…
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
