// Página pública — Exclusão de Dados (LGPD), DRCLINIC CONNECT v0.0.16.
// Sem autenticação; orienta a solicitação de exclusão pelo e-mail da responsável.
import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import {
  LegalPageShell,
  Section,
  BulletList,
  PendingNote,
  SITE_NAME,
  RESPONSIBLE_NAME,
  RESPONSIBLE_CREDENTIAL,
  CONTACT_EMAIL,
} from '@/components/legal/LegalShared'

export default function ExclusaoDeDados() {
  useEffect(() => {
    document.title = 'Exclusão de Dados | DRCLINIC CONNECT'
  }, [])

  return (
    <LegalPageShell
      title="Exclusão de Dados"
      updated={`Última atualização: dezembro de 2026 · ${SITE_NAME}`}
    >
      <Section title="Como solicitar a exclusão dos seus dados">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Você pode solicitar a exclusão dos seus dados pessoais tratados no {SITE_NAME} a qualquer
          momento, enviando um e-mail para:
        </p>
        <div className="my-2 rounded-xl border border-[#193C32]/15 bg-white/60 px-5 py-4">
          <p className="text-sm font-semibold uppercase tracking-wider text-[#193C32]/60">
            E-mail para solicitações
          </p>
          <a
            href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('Solicitação de exclusão de dados — DRCLINIC CONNECT')}`}
            className="mt-1 inline-block text-lg font-bold underline underline-offset-4 break-all text-[#193C32] hover:text-[#B08A2E]"
          >
            {CONTACT_EMAIL}
          </a>
        </div>
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          A exclusão é feita manualmente pela equipe do consultório, a partir da sua solicitação
          escrita. Não há um formulário automatizado de exclusão nesta plataforma.
        </p>
      </Section>

      <Section title="O que incluir na solicitação">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Para que possamos localizar os seus dados, inclua no e-mail:
        </p>
        <BulletList
          items={[
            'O número de WhatsApp que você usou para falar com o consultório;',
            'O nome pelo qual você se identificou na conversa;',
            'Se possível, o período aproximado em que falou com o consultório.',
          ]}
        />
      </Section>

      <Section title="O que será excluído">
        <BulletList
          items={[
            'As mensagens trocadas com o assistente no WhatsApp, registradas no sistema;',
            'O estado da conversa mantido para o atendimento (nome informado, horários propostos etc.);',
            'Seus dados de contato no sistema (ex.: registro no CRM do consultório, se houver);',
            'Outros dados pessoais que estejam vinculados ao seu número no sistema.',
          ]}
        />
      </Section>

      <Section title="O que pode precisar ser mantido">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Alguns registros podem precisar ser conservados quando houver obrigação legal ou quando
          forem necessários para a organização da agenda (por exemplo, o registro de uma consulta já
          agendada ou realizada). Se algum dado não puder ser excluído imediatamente, você receberá
          uma resposta explicando o motivo e o que foi mantido.
        </p>
        <PendingNote>
          Prazos de retenção por tipo de dado ainda não foram definidos pela responsável (
          {RESPONSIBLE_NAME}, {RESPONSIBLE_CREDENTIAL}); até lá, cada solicitação é avaliada
          individualmente.
        </PendingNote>
      </Section>

      <Section title="Prazo e confirmação">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Após receber sua solicitação, a equipe confirma os dados, realiza a exclusão e responde
          pelo mesmo e-mail informando o resultado. Como a exclusão é manual, o tempo de resposta
          pode variar; você será mantido(a) informado(a) durante o processo.
        </p>
      </Section>

      <Section title="Outros direitos do titular">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          Além da exclusão, a LGPD garante acesso, correção, portabilidade e outros direitos sobre
          os seus dados. Essas solicitações também podem ser feitas pelo e-mail{' '}
          <a href={`mailto:${CONTACT_EMAIL}`} className="underline underline-offset-4">
            {CONTACT_EMAIL}
          </a>
          . Detalhes em{' '}
          <Link to="/privacidade" className="underline underline-offset-4">
            Política de Privacidade
          </Link>{' '}
          e{' '}
          <Link to="/termos-de-uso" className="underline underline-offset-4">
            Termos de Uso
          </Link>
          .
        </p>
      </Section>

      <Section title="Atendimento não clínico — lembrete">
        <p className="text-sm leading-relaxed text-[#193C32]/85 sm:text-base">
          O atendimento pelo WhatsApp com IA é administrativo:{' '}
          <strong>não substitui consulta médica</strong>, não presta orientação clínica e não atende
          emergências. Em emergências, procure atendimento presencial imediatamente ou ligue 192
          (SAMU).
        </p>
      </Section>
    </LegalPageShell>
  )
}
