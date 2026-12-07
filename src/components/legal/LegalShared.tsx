// Componentes compartilhados das páginas públicas legais (LGPD) da DRCLINIC CONNECT.
// Identidade e avisos pendentes de aprovação da responsável (Dra. Daniele Rocha).

export const SITE_NAME = 'DRCLINIC CONNECT'
export const RESPONSIBLE_NAME = 'Dra. Daniele Rocha'
export const RESPONSIBLE_CREDENTIAL = 'Médica, CRM-SP 250175'
export const CONTACT_EMAIL = 'dra.danyrocha@gmail.com'

/**
 * PONTOS PENDENTES DE APROVAÇÃO DA RESPONSÁVEL (não inventar):
 *  - responsável pelo tratamento / encarregado (DPO) — não definido;
 *  - prazo de retenção de dados — não definido;
 *  - base legal para dados de saúde — ainda a confirmar;
 *  - número comercial do WhatsApp definitivo — a confirmar.
 * Os textos marcam esses pontos com <PendingItem />.
 */

export function PendingItem({ children }: { children: React.ReactNode }) {
  return (
    <li className="rounded-lg border border-[#193C32]/15 bg-[#193C32]/[0.04] px-4 py-3">
      <span className="mb-1 inline-block rounded-full border border-[#B08A2E]/50 bg-[#B08A2E]/10 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wider text-[#7A5E1C]">
        Aprovação pendente
      </span>
      <p className="text-sm leading-relaxed text-[#193C32]/80">{children}</p>
    </li>
  )
}

export function PendingNote({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-[#B08A2E]/40 bg-[#B08A2E]/10 px-4 py-3">
      <p className="text-sm leading-relaxed text-[#7A5E1C]">{children}</p>
    </div>
  )
}

export function IdentityFooter() {
  return (
    <footer className="mt-16 border-t border-[#193C32]/10 pt-8 pb-12 text-sm text-[#193C32]/70">
      <div className="flex flex-col gap-1">
        <p className="font-semibold text-[#193C32]">{RESPONSIBLE_NAME}</p>
        <p>{RESPONSIBLE_CREDENTIAL}</p>
        <p>
          <a
            href={`mailto:${CONTACT_EMAIL}`}
            className="underline underline-offset-4 hover:text-[#193C32]"
          >
            {CONTACT_EMAIL}
          </a>
        </p>
        <p className="mt-2 text-[#193C32]/60">{SITE_NAME} — Atendimento via WhatsApp com IA</p>
      </div>
    </footer>
  )
}

/** Cabeçalho leve das páginas públicas (mesma identidade da landing). */
export function PublicHeader() {
  return (
    <header className="border-b border-[#193C32]/10 bg-[#F5F1E8]">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-6 py-4">
        <span className="font-serif font-bold text-lg tracking-tight text-[#193C32]">
          DRCLINIC <span className="text-[#B08A2E]">CONNECT</span>
        </span>
        <a
          href="/"
          className="text-sm font-semibold text-[#193C32] underline underline-offset-4 hover:text-[#B08A2E]"
        >
          Voltar à página inicial
        </a>
      </div>
    </header>
  )
}

export function LegalPageShell({
  title,
  updated,
  children,
}: {
  title: string
  updated: string
  children: React.ReactNode
}) {
  return (
    <div className="min-h-dvh bg-[#F5F1E8] text-[#193C32]">
      <PublicHeader />
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-3xl px-6 py-10 focus:outline-none sm:py-12"
      >
        <h1 className="font-serif text-3xl font-bold tracking-tight text-[#193C32] sm:text-4xl">
          {title}
        </h1>
        <p className="mt-2 text-sm text-[#193C32]/60">{updated}</p>
        <div className="mt-8 flex flex-col gap-8">{children}</div>
        <IdentityFooter />
      </main>
    </div>
  )
}

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={undefined} className="flex flex-col gap-3">
      <h2 className="font-serif text-xl font-bold text-[#193C32] sm:text-2xl">{title}</h2>
      {children}
    </section>
  )
}

export function BulletList({ items }: { items: React.ReactNode[] }) {
  return (
    <ul
      role="list"
      className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[#193C32]/85 sm:text-base"
    >
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  )
}
