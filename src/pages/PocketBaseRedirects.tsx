import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router-dom'
import RedefinirSenha from './RedefinirSenha'

/**
 * O link nativo do PocketBase de redefinição de senha é
 *   {APP_URL}/_/#/auth/confirm-password-reset/{TOKEN}
 * e no SPA o caminho "/_/" não existe — sem esta rota dá 404 (ou cai na home).
 * Aqui extraímos o token do fragmento (#/auth/.../{TOKEN}) e redirecionamos
 * para a página de redefinição do app, que aceita token via query (?token=...)
 * ou fragmento (#token=...).
 */
export function PocketBaseConfirmFallback() {
  useEffect(() => {
    const hash = window.location.hash || ''
    const m = hash.match(/confirm-password-reset\/(.+)$/)
    const token = m ? m[1] : ''
    if (token) {
      window.location.replace(
        window.location.origin + '/redefinir-senha?token=' + encodeURIComponent(token),
      )
    }
  }, [])

  // Sem token no fragmento: volta para a landing (login) em vez de 404.
  return <Navigate to="/" replace />
}

/**
 * Fallback caso o token venha como segmento de path
 * (/auth/confirm-password-reset/{TOKEN}) em vez de query/fragmento:
 * renderiza a mesma página de redefinição.
 */
export function RedefinirSenhaFromPath() {
  const { token } = useParams<{ token: string }>()

  useEffect(() => {
    if (token) {
      window.location.replace(
        window.location.origin + '/redefinir-senha?token=' + encodeURIComponent(token),
      )
    }
  }, [token])

  if (!token) return <Navigate to="/" replace />
  return <RedefinirSenha />
}
