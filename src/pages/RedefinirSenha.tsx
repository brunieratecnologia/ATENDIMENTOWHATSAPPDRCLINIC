import { useEffect, useId, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { z } from 'zod'
import { toast } from 'sonner'
import { CheckCircle2, KeyRound, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/use-auth'

const resetSchema = z
  .object({
    password: z.string().min(8, 'A nova senha deve ter no mínimo 8 caracteres'),
    passwordConfirm: z.string(),
  })
  .refine((data) => data.password === data.passwordConfirm, {
    message: 'As senhas não coincidem',
    path: ['passwordConfirm'],
  })

export default function RedefinirSenha() {
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { confirmPasswordReset } = useAuth()

  // O token chega de três formas, conforme o link do e-mail:
  // 1) ?token=... (template customizado do app — /redefinir-senha?token={TOKEN})
  // 2) #token=... (fragmento simples)
  // 3) #/auth/confirm-password-reset/{TOKEN} (formato do link nativo PocketBase)
  const token = useMemo(() => {
    const fromQuery = searchParams.get('token')
    if (fromQuery) return fromQuery
    const hash = window.location.hash || ''
    const match = hash.match(/^#token=(.+)$/) || hash.match(/confirm-password-reset\/([^/?#]+)$/)
    return match ? decodeURIComponent(match[1]) : ''
  }, [searchParams])

  const uid = useId()
  const idPassword = `${uid}-password`
  const idConfirm = `${uid}-confirm`

  const [password, setPassword] = useState('')
  const [passwordConfirm, setPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<{ password?: string; passwordConfirm?: string }>({})
  const [isLoading, setIsLoading] = useState(false)
  const [success, setSuccess] = useState(false)

  useEffect(() => {
    if (!token) {
      toast.error('Link inválido', {
        description: 'Este link de redefinição não contém o token necessário.',
      })
    }
  }, [token])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = resetSchema.safeParse({ password, passwordConfirm })
    if (!parsed.success) {
      const fieldErrors: { password?: string; passwordConfirm?: string } = {}
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as 'password' | 'passwordConfirm'
        if (!fieldErrors[key]) fieldErrors[key] = issue.message
      }
      setErrors(fieldErrors)
      return
    }
    setErrors({})

    if (!token) {
      toast.error('Link inválido', {
        description: 'Solicite uma nova redefinição de senha na tela de login.',
      })
      return
    }

    setIsLoading(true)
    try {
      const { error } = await confirmPasswordReset(token, parsed.data.password)
      if (error) {
        toast.error('Não foi possível redefinir a senha', {
          description:
            'O link pode ter expirado ou já foi utilizado. Solicite um novo e-mail de redefinição.',
        })
        return
      }
      setSuccess(true)
      toast.success('Senha redefinida com sucesso!', {
        description: 'Faça login com a nova senha.',
      })
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <div className="min-h-dvh bg-[#193C32] text-[#F5F1E8] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#D4B77D]/25 bg-[#12291F]/85 backdrop-blur-xl p-8 shadow-2xl shadow-black/50">
        {success ? (
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="w-14 h-14 rounded-2xl bg-[#D4B77D]/10 border border-[#D4B77D]/30 flex items-center justify-center">
              <CheckCircle2 className="w-7 h-7 text-[#D4B77D]" />
            </div>
            <h1 className="font-serif text-2xl font-bold">Senha redefinida!</h1>
            <p className="text-sm text-[#F5F1E8]/60">
              Sua senha foi alterada. Faça login com a nova senha para acessar a plataforma.
            </p>
            <Button
              onClick={() => navigate('/', { replace: true })}
              className="w-full h-11 rounded-xl bg-[#D4B77D] hover:bg-[#C7A96C] text-[#193C32] font-semibold"
            >
              Ir para o login
            </Button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 bg-[#D4B77D]/10 rounded-xl border border-[#D4B77D]/30 flex items-center justify-center shrink-0">
                <KeyRound className="w-5 h-5 text-[#D4B77D]" />
              </div>
              <div>
                <h1 className="font-serif text-2xl font-bold">Definir nova senha</h1>
                <p className="text-[#F5F1E8]/50 text-sm mt-0.5">
                  Escolha uma senha com pelo menos 8 caracteres.
                </p>
              </div>
            </div>

            <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 dark-inputs">
              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor={idPassword}
                  className="text-[#F5F1E8]/60 text-xs font-semibold uppercase tracking-wider"
                >
                  Nova senha
                </Label>
                <Input
                  id={idPassword}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  aria-invalid={Boolean(errors.password) || undefined}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="border-[#F5F1E8]/15 focus-visible:ring-[#D4B77D]/40 focus-visible:border-[#D4B77D]/50 h-11 rounded-xl"
                />
                {errors.password && <p className="text-sm text-red-300">{errors.password}</p>}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label
                  htmlFor={idConfirm}
                  className="text-[#F5F1E8]/60 text-xs font-semibold uppercase tracking-wider"
                >
                  Confirmar nova senha
                </Label>
                <Input
                  id={idConfirm}
                  name="passwordConfirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  aria-invalid={Boolean(errors.passwordConfirm) || undefined}
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  className="border-[#F5F1E8]/15 focus-visible:ring-[#D4B77D]/40 focus-visible:border-[#D4B77D]/50 h-11 rounded-xl"
                />
                {errors.passwordConfirm && (
                  <p className="text-sm text-red-300">{errors.passwordConfirm}</p>
                )}
              </div>

              <label className="flex items-center gap-2 text-xs text-[#F5F1E8]/50 select-none">
                <input
                  type="checkbox"
                  checked={showPassword}
                  onChange={(e) => setShowPassword(e.target.checked)}
                  className="accent-[#D4B77D]"
                />
                Mostrar senhas
              </label>

              <Button
                type="submit"
                disabled={isLoading}
                className="w-full h-11 rounded-xl bg-[#D4B77D] hover:bg-[#C7A96C] text-[#193C32] font-semibold mt-1 shadow-lg shadow-black/30"
              >
                {isLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Redefinir senha'}
              </Button>
            </form>

            <button
              type="button"
              onClick={() => navigate('/', { replace: true })}
              className="mt-6 text-center text-sm text-[#F5F1E8]/40 hover:text-[#F5F1E8]/70 transition-colors"
            >
              Voltar para o início
            </button>
          </>
        )}
      </div>
    </div>
  )
}
