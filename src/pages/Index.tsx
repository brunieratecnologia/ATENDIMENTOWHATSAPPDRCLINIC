import React, { useState, useEffect, useRef } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { z } from 'zod'
import {
  CheckCircle2,
  QrCode,
  Loader2,
  Sparkles,
  Milestone,
  CalendarClock,
  UsersRound,
  Building2,
  RefreshCcw,
} from 'lucide-react'
import { toast } from 'sonner'
import { useToast } from '@/hooks/use-toast'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAuth } from '@/hooks/use-auth'
import { cn } from '@/lib/utils'
import { useQrConnection } from '@/hooks/use-qr-connection'

const signUpSchema = z.object({
  name: z.string().min(3, 'Nome deve ter no mínimo 3 caracteres'),
  email: z.string().email('E-mail inválido'),
  password: z.string().min(8, 'A senha deve ter no mínimo 8 caracteres'),
})

const loginSchema = z.object({
  email: z.string().email('E-mail inválido'),
  password: z.string().min(1, 'Senha é obrigatória'),
})

type ModuleStatus = 'disponivel' | 'desenvolvimento' | 'futuro'

const STATUS_META: Record<ModuleStatus, { label: string; className: string }> = {
  disponivel: {
    label: 'Disponível',
    className: 'bg-[#D4B77D] text-[#193C32] border border-[#D4B77D]',
  },
  desenvolvimento: {
    label: 'Em desenvolvimento',
    className: 'border border-[#D4B77D]/50 text-[#D4B77D] bg-[#D4B77D]/5',
  },
  futuro: {
    label: 'Futuro',
    className: 'border border-[#F5F1E8]/25 text-[#F5F1E8]/70 bg-[#F5F1E8]/5',
  },
}

const MODULES: Array<{
  icon: 'whatsapp' | React.ComponentType<{ className?: string }>
  title: string
  desc: string
  status: ModuleStatus
}> = [
  {
    icon: 'whatsapp',
    title: 'Central de atendimento WhatsApp',
    desc: 'Conversas em tempo real, com histórico e mídias compartilhadas pela equipe',
    status: 'disponivel',
  },
  {
    icon: Sparkles,
    title: 'Secretária virtual com inteligência artificial',
    desc: 'Agentes de IA que respondem e organizam o atendimento do consultório',
    status: 'desenvolvimento',
  },
  {
    icon: Milestone,
    title: 'CRM de contatos e atendimento',
    desc: 'Pipeline de pacientes e contatos do primeiro contato ao fidelização',
    status: 'disponivel',
  },
  {
    icon: CalendarClock,
    title: 'Agendamentos inteligentes',
    desc: 'Agenda conectada ao atendimento, com lembretes automáticos',
    status: 'desenvolvimento',
  },
  {
    icon: UsersRound,
    title: 'Gestão de equipe',
    desc: 'Médicos, secretárias e recepção no mesmo número, com acessos por perfil',
    status: 'disponivel',
  },
  {
    icon: Building2,
    title: 'Integração com DRCLINIC PRO',
    desc: 'Conexão futura com o sistema de gestão do consultório DRCLINIC PRO',
    status: 'futuro',
  },
]

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.888-.788-1.489-1.761-1.663-2.06-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z" />
    </svg>
  )
}

export default function Index() {
  const navigate = useNavigate()
  const { toast } = useToast()
  const { signIn, signUp, user, loading } = useAuth()

  const [step, setStep] = useState(1)
  const [isLoginMode, setIsLoginMode] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [syncProgress, setSyncProgress] = useState(0)
  const [forgotOpen, setForgotOpen] = useState(false)
  const [forgotEmail, setForgotEmail] = useState('')
  const [forgotLoading, setForgotLoading] = useState(false)
  const [forgotSent, setForgotSent] = useState(false)
  const [forgotError, setForgotError] = useState('')
  const [formData, setFormData] = useState({ name: '', email: '', password: '' })
  const { requestPasswordReset } = useAuth()

  const glowRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const move = (e: MouseEvent) => {
      if (!glowRef.current) return
      glowRef.current.style.transform = `translate(${e.clientX - 250}px, ${e.clientY - 250}px)`
    }
    window.addEventListener('mousemove', move)
    return () => window.removeEventListener('mousemove', move)
  }, [])

  useEffect(() => {
    if (user && !loading && step === 1) navigate('/home', { replace: true })
  }, [user, loading, step, navigate])

  const handleConnected = React.useCallback(() => setStep(3), [])

  const { qrCodeBase64, isGenerating, pollErrors, generateQrCode } =
    useQrConnection(handleConnected)

  useEffect(() => {
    if (step === 2 && !qrCodeBase64 && !isGenerating && pollErrors === 0) generateQrCode()
  }, [step, qrCodeBase64, isGenerating, pollErrors, generateQrCode])

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const email = forgotEmail.trim()
    if (!email) {
      setForgotError('Informe o e-mail da sua conta')
      return
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setForgotError('E-mail inválido')
      return
    }
    setForgotError('')
    setForgotLoading(true)
    try {
      const { error } = await requestPasswordReset(email)
      if (error) {
        setForgotError(
          'Não foi possível enviar o e-mail de redefinição. Verifique o e-mail informado e tente novamente.',
        )
        return
      }
      setForgotSent(true)
    } finally {
      setForgotLoading(false)
    }
  }

  const handleStep1Submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    try {
      if (isLoginMode) {
        loginSchema.parse(formData)
        const { error } = await signIn(formData.email, formData.password)
        if (error) throw new Error('Credenciais inválidas')
        toast({ title: 'Login realizado!' })
        navigate('/home')
      } else {
        signUpSchema.parse(formData)
        const { error } = await signUp(formData.name, formData.email, formData.password)
        if (error) {
          if (error.status === 400 && error.response?.data?.email?.code === 'validation_not_unique')
            throw new Error('E-mail já está em uso.')
          throw new Error('Erro ao criar conta. Verifique os dados e tente novamente.')
        }
        toast({
          title: 'Cadastro realizado!',
          description: 'Prosseguindo para conexão do WhatsApp.',
        })
        setStep(2)
      }
    } catch (err: any) {
      const message = err instanceof z.ZodError ? err.issues[0].message : err.message
      toast({ title: 'Atenção', description: message, variant: 'destructive' })
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (step === 3) {
      const steps = 4000 / 50
      let cur = 0
      const timer = setInterval(() => {
        cur++
        setSyncProgress(Math.min(100, Math.round((cur / steps) * 100)))
        if (cur >= steps) {
          clearInterval(timer)
          navigate('/home')
        }
      }, 50)
      return () => clearInterval(timer)
    }
  }, [step, navigate])

  const renderModuleIcon = (icon: (typeof MODULES)[number]['icon'], className: string) =>
    icon === 'whatsapp' ? (
      <WhatsAppIcon className={className} />
    ) : (
      React.createElement(icon as React.ComponentType<{ className?: string }>, { className })
    )

  return (
    <div className="min-h-dvh bg-[#193C32] text-[#F5F1E8] overflow-x-hidden">
      <div
        ref={glowRef}
        className="fixed top-0 left-0 w-[500px] h-[500px] pointer-events-none z-0 will-change-transform hidden lg:block"
        style={{
          background: 'radial-gradient(circle, rgba(212,183,125,0.08) 0%, transparent 70%)',
          transition: 'transform 0.12s ease-out',
        }}
        aria-hidden="true"
      />

      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        <div className="absolute top-1/3 -left-32 w-[500px] h-[500px] bg-[#D4B77D] rounded-full mix-blend-screen filter blur-[140px] opacity-10 animate-blob" />
        <div className="absolute bottom-0 right-0 w-[350px] h-[350px] bg-[#D4B77D] rounded-full mix-blend-screen filter blur-[120px] opacity-[0.06] animate-blob animation-delay-4000" />
      </div>

      <div className="relative z-10 flex flex-col lg:flex-row lg:min-h-dvh">
        {/* LEFT — apresentação institucional */}
        <div className="flex flex-col gap-10 w-full lg:w-[55%] px-6 sm:px-10 lg:px-14 xl:px-20 py-10 lg:py-12">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-[#D4B77D]/10 rounded-xl border border-[#D4B77D]/30 flex items-center justify-center shrink-0">
              <WhatsAppIcon className="w-5 h-5 text-[#D4B77D]" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="font-serif font-bold text-xl text-[#F5F1E8] tracking-tight">
                DRCLINIC <span className="text-[#D4B77D]">CONNECT</span>
              </span>
              <span className="text-[#F5F1E8]/50 text-xs">Atendimento via WhatsApp com IA</span>
            </div>
          </div>

          <div className="flex flex-col gap-5 max-w-2xl">
            <h1 className="font-serif text-4xl sm:text-5xl xl:text-6xl font-bold text-[#F5F1E8] leading-[1.05] tracking-tight">
              Seu consultório conectado.{' '}
              <span className="text-[#D4B77D]">Seu atendimento inteligente.</span>
            </h1>
            <p className="text-[#F5F1E8]/65 text-base sm:text-lg leading-relaxed max-w-xl">
              Plataforma de atendimento via WhatsApp com inteligência artificial, CRM e gestão de
              equipe — criada para médicos, consultórios, clínicas e profissionais da saúde.
            </p>
          </div>

          <div className="h-px w-full bg-gradient-to-r from-[#D4B77D]/40 via-[#D4B77D]/10 to-transparent" />

          <section aria-labelledby="modulos-title" className="flex flex-col gap-5">
            <h2 id="modulos-title" className="sr-only">
              Módulos da plataforma
            </h2>
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-5">
              {MODULES.map((m, i) => (
                <div
                  key={m.title}
                  className="flex items-start gap-3.5 rounded-xl border border-[#F5F1E8]/10 bg-[#F5F1E8]/[0.04] p-4"
                  style={{
                    opacity: 0,
                    animation: 'fadeInUp 0.5s ease forwards',
                    animationDelay: `${0.1 + i * 0.07}s`,
                  }}
                >
                  <div className="w-9 h-9 rounded-lg bg-[#D4B77D]/10 border border-[#D4B77D]/25 flex items-center justify-center shrink-0 text-[#D4B77D]">
                    {renderModuleIcon(m.icon, 'w-5 h-5')}
                  </div>
                  <div className="min-w-0 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-[#F5F1E8] font-semibold text-sm leading-snug">{m.title}</p>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider whitespace-nowrap',
                          STATUS_META[m.status].className,
                        )}
                      >
                        {STATUS_META[m.status].label}
                      </span>
                    </div>
                    <p className="text-[#F5F1E8]/50 text-xs leading-relaxed">{m.desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <p className="text-[#F5F1E8]/35 text-xs tracking-wide mt-auto">
            DRCLINIC CONNECT · Plataforma de atendimento via WhatsApp com inteligência artificial
          </p>

          {/* Rodapé — links das páginas legais públicas (LGPD) */}
          <footer className="mt-4 border-t border-[#F5F1E8]/10 pt-6">
            <nav aria-label="Links institucionais">
              <ul role="list" className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
                <li>
                  <Link
                    to="/privacidade"
                    className="text-[#F5F1E8]/60 underline underline-offset-4 hover:text-[#D4B77D]"
                  >
                    Política de Privacidade
                  </Link>
                </li>
                <li>
                  <Link
                    to="/termos-de-uso"
                    className="text-[#F5F1E8]/60 underline underline-offset-4 hover:text-[#D4B77D]"
                  >
                    Termos de Uso
                  </Link>
                </li>
                <li>
                  <Link
                    to="/exclusao-de-dados"
                    className="text-[#F5F1E8]/60 underline underline-offset-4 hover:text-[#D4B77D]"
                  >
                    Exclusão de Dados
                  </Link>
                </li>
              </ul>
            </nav>
          </footer>
        </div>

        {/* RIGHT — acesso à plataforma (login existente) */}
        <div className="relative z-10 flex flex-col items-center justify-center w-full lg:w-[45%] px-6 lg:px-12 pb-10 lg:py-12">
          <div className="w-full max-w-[360px] rounded-2xl border border-[#D4B77D]/25 bg-[#12291F]/85 backdrop-blur-xl p-8 shadow-2xl shadow-black/50">
            {step > 1 && (
              <div className="flex items-center gap-2 mb-6 w-full">
                {[1, 2, 3].map((s) => (
                  <React.Fragment key={s}>
                    <div
                      className={cn(
                        'w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 transition-all duration-300',
                        step > s
                          ? 'bg-[#D4B77D] text-[#193C32]'
                          : step === s
                            ? 'bg-[#D4B77D] text-[#193C32] ring-4 ring-[#D4B77D]/20'
                            : 'bg-[#F5F1E8]/10 text-[#F5F1E8]/40',
                      )}
                    >
                      {step > s ? <CheckCircle2 className="w-3.5 h-3.5" /> : s}
                    </div>
                    {s < 3 && (
                      <div
                        className={cn(
                          'flex-1 h-px transition-all duration-500',
                          step > s ? 'bg-[#D4B77D]' : 'bg-[#F5F1E8]/10',
                        )}
                      />
                    )}
                  </React.Fragment>
                ))}
              </div>
            )}

            {step === 1 && (
              <div className="flex flex-col gap-6">
                <div>
                  <h2 className="font-serif text-2xl font-bold text-[#F5F1E8]">
                    {isLoginMode ? 'Bem-vindo de volta' : 'Criar sua conta'}
                  </h2>
                  <p className="text-[#F5F1E8]/50 text-sm mt-1">
                    {isLoginMode ? 'Acesse sua plataforma' : 'Configure em 3 passos rápidos'}
                  </p>
                </div>

                {/* dark-inputs: CSS abaixo garante fundo escuro + texto claro em todos os inputs */}
                <form onSubmit={handleStep1Submit} className="flex flex-col gap-4 dark-inputs">
                  {!isLoginMode && (
                    <div className="flex flex-col gap-1.5">
                      <Label
                        htmlFor="name"
                        className="text-[#F5F1E8]/60 text-xs font-semibold uppercase tracking-wider"
                      >
                        Nome completo
                      </Label>
                      <Input
                        id="name"
                        placeholder="Dra. Maria Souza"
                        autoComplete="name"
                        required
                        value={formData.name}
                        onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                        className="border-[#F5F1E8]/15 focus-visible:ring-[#D4B77D]/40 focus-visible:border-[#D4B77D]/50 h-11 rounded-xl"
                      />
                    </div>
                  )}
                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="email"
                      className="text-[#F5F1E8]/60 text-xs font-semibold uppercase tracking-wider"
                    >
                      E-mail
                    </Label>
                    <Input
                      id="email"
                      type="email"
                      placeholder="voce@consultorio.com.br"
                      autoComplete="email"
                      required
                      value={formData.email}
                      onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                      className="border-[#F5F1E8]/15 focus-visible:ring-[#D4B77D]/40 focus-visible:border-[#D4B77D]/50 h-11 rounded-xl"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label
                      htmlFor="password"
                      className="text-[#F5F1E8]/60 text-xs font-semibold uppercase tracking-wider"
                    >
                      Senha
                    </Label>
                    <Input
                      id="password"
                      type="password"
                      placeholder="••••••••"
                      required
                      value={formData.password}
                      onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                      className="border-[#F5F1E8]/15 focus-visible:ring-[#D4B77D]/40 focus-visible:border-[#D4B77D]/50 h-11 rounded-xl"
                      autoComplete={isLoginMode ? 'current-password' : 'new-password'}
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={isLoading}
                    className="w-full h-11 rounded-xl bg-[#D4B77D] hover:bg-[#C7A96C] text-[#193C32] font-semibold mt-1 shadow-lg shadow-black/30 transition-all active:scale-[.98]"
                  >
                    {isLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : isLoginMode ? (
                      'Entrar'
                    ) : (
                      'Criar conta e continuar →'
                    )}
                  </Button>
                </form>

                {isLoginMode && (
                  <div className="text-center -mt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(formData.email)
                        setForgotOpen(true)
                      }}
                      className="text-sm text-[#F5F1E8]/50 hover:text-[#F5F1E8]/80 transition-colors"
                    >
                      Esqueci minha senha
                    </button>
                  </div>
                )}

                <p className="text-center text-sm text-[#F5F1E8]/35">
                  {isLoginMode ? 'Não tem conta?' : 'Já tem conta?'}{' '}
                  <button
                    type="button"
                    onClick={() => setIsLoginMode(!isLoginMode)}
                    className="text-[#D4B77D] font-semibold hover:text-[#E3C893] transition-colors"
                  >
                    {isLoginMode ? 'Cadastre-se' : 'Fazer login'}
                  </button>
                </p>
              </div>
            )}

            {step === 2 && (
              <div className="flex flex-col items-center gap-6">
                <div className="text-center">
                  <h2 className="font-serif text-2xl font-bold text-[#F5F1E8]">
                    Conectar WhatsApp
                  </h2>
                  <p className="text-[#F5F1E8]/50 text-sm mt-1">Abra o app e escaneie o QR Code</p>
                </div>
                <div className="w-52 h-52 bg-[#F5F1E8] rounded-2xl flex items-center justify-center overflow-hidden shadow-xl shadow-black/40">
                  {isGenerating ? (
                    <div className="flex flex-col items-center gap-3">
                      <Loader2 className="w-8 h-8 animate-spin text-[#193C32]" />
                      <p className="text-xs text-[#193C32]/70 font-medium animate-pulse">
                        Gerando...
                      </p>
                    </div>
                  ) : qrCodeBase64 ? (
                    <img
                      src={
                        qrCodeBase64.startsWith('data:')
                          ? qrCodeBase64
                          : `data:image/png;base64,${qrCodeBase64}`
                      }
                      alt="QR Code de conexão do WhatsApp"
                      width={176}
                      height={176}
                      className="w-44 h-44 object-contain mix-blend-multiply"
                    />
                  ) : pollErrors >= 1 ? (
                    <div className="flex flex-col items-center gap-3 p-4 text-center">
                      <p className="text-sm text-red-700 font-medium">Conexão instável</p>
                      <Button variant="outline" size="sm" onClick={generateQrCode}>
                        Tentar novamente
                      </Button>
                    </div>
                  ) : (
                    <QrCode className="w-16 h-16 text-[#193C32]/20" />
                  )}
                </div>
                <p className="text-center text-xs text-[#F5F1E8]/40 leading-relaxed">
                  No WhatsApp, acesse{' '}
                  <span className="text-[#F5F1E8]/65 font-medium">Aparelhos Conectados</span> e
                  aponte a câmera.
                </p>
              </div>
            )}

            {step === 3 && (
              <div className="flex flex-col items-center gap-6">
                <div className="text-center">
                  <div className="w-14 h-14 rounded-2xl bg-[#D4B77D]/10 border border-[#D4B77D]/30 flex items-center justify-center mx-auto mb-4">
                    <RefreshCcw className="w-6 h-6 text-[#D4B77D] animate-spin" />
                  </div>
                  <h2 className="font-serif text-2xl font-bold text-[#F5F1E8]">Sincronizando</h2>
                  <p className="text-[#F5F1E8]/50 text-sm mt-1">
                    Puxando seu histórico de conversas
                  </p>
                </div>
                <div className="w-full flex flex-col gap-3">
                  <div className="flex justify-between text-sm">
                    <span className="text-[#F5F1E8]/50 font-medium">Importando conversas...</span>
                    <span className="text-[#D4B77D] font-bold tabular-nums">{syncProgress}%</span>
                  </div>
                  <Progress
                    value={syncProgress}
                    className="h-1.5 bg-[#F5F1E8]/10 [&>div]:bg-[#D4B77D] [&>div]:transition-all"
                  />
                </div>
                <p className="text-center text-xs text-[#F5F1E8]/30 leading-relaxed">
                  Você será redirecionado automaticamente assim que terminar.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Esqueci minha senha — envia o e-mail de redefinição via PocketBase */}
      <Dialog open={forgotOpen} onOpenChange={setForgotOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Esqueci minha senha</DialogTitle>
            <DialogDescription>
              Informe o e-mail da sua conta e enviaremos um link para você criar uma nova senha.
            </DialogDescription>
          </DialogHeader>

          {forgotSent ? (
            <div className="flex flex-col items-center gap-3 py-6 text-center">
              <CheckCircle2 className="w-12 h-12 text-green-500" aria-hidden="true" />
              <p className="font-medium">E-mail enviado!</p>
              <p className="text-sm text-muted-foreground">
                Se <span className="font-medium">{forgotEmail}</span> estiver cadastrado, você
                receberá um link de redefinição em instantes. Não esqueça de verificar a caixa de
                spam.
              </p>
              <Button variant="outline" onClick={() => setForgotOpen(false)}>
                Fechar
              </Button>
            </div>
          ) : (
            <form onSubmit={handleForgotSubmit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="forgot-email">E-mail</Label>
                <Input
                  id="forgot-email"
                  type="email"
                  autoComplete="email"
                  required
                  aria-invalid={Boolean(forgotError) || undefined}
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="voce@consultorio.com.br"
                  className={forgotError ? 'border-destructive' : undefined}
                />
                {forgotError && <p className="text-sm text-destructive">{forgotError}</p>}
              </div>
              <DialogFooter className="gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setForgotOpen(false)}
                  disabled={forgotLoading}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={forgotLoading}>
                  {forgotLoading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                      Enviando…
                    </>
                  ) : (
                    'Enviar link de redefinição'
                  )}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <style>{`
        @keyframes fadeInUp {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }

        @media (prefers-reduced-motion: reduce) {
          .animate-blob, .animate-spin, .animate-pulse {
            animation: none !important;
          }
        }

        /* Inputs escuros com texto claro — override confiável via CSS */
        .dark-inputs input {
          background-color: rgba(11, 31, 23, 0.85) !important;
          color: rgba(245, 241, 232, 0.92) !important;
          border-color: rgba(245, 241, 232, 0.15) !important;
        }
        .dark-inputs input::placeholder {
          color: rgba(245, 241, 232, 0.28) !important;
        }
        /* Override do autofill do browser (Chrome/Safari) */
        .dark-inputs input:-webkit-autofill,
        .dark-inputs input:-webkit-autofill:hover,
        .dark-inputs input:-webkit-autofill:focus {
          -webkit-text-fill-color: rgba(245, 241, 232, 0.92) !important;
          -webkit-box-shadow: 0 0 0 1000px #0b1f17 inset !important;
          transition: background-color 5000s ease-in-out 0s;
        }
      `}</style>
    </div>
  )
}
