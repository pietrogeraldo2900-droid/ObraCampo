import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Loader2, Send, Trash2 } from 'lucide-react';
import {
  ChatMessageItem,
  ChatModelId,
  FieldWorkspaceState,
} from '../types/field';
import {
  computeGlobalMetrics,
  formatCurrencyBRL,
  formatDateBR,
  formatNumberBR,
} from '../utils/calculations';
import { sendEngineeringChatMessage } from '../lib/api';

interface AssistantViewProps {
  workspace: FieldWorkspaceState;
  messages: ChatMessageItem[];
  onAppendTurn: (userMsg: ChatMessageItem, modelMsg: ChatMessageItem) => void;
  onClearHistory: () => void;
  authToken: string | null;
  isSignedIn: boolean;
}

function buildDynamicPromptStarters(workspace: FieldWorkspaceState): string[] {
  const openRnc = workspace.rncs.find((r) => r.status !== 'Encerrada') ?? workspace.rncs[0];
  const primaryService = workspace.services[0];

  return [
    `Analise o avanço físico atual de "${workspace.config.nomeObra}" frente à Curva S e recomende ações para recuperar eventuais desvios.`,
    openRnc
      ? `Redija uma notificação técnica formal de fiscalização para a ${openRnc.codigo} (${openRnc.localExato}) citando ${openRnc.normaReferencia}.`
      : `Monte um modelo de notificação técnica formal de não conformidade (RNC) pronto para uso em fiscalização de obra.`,
    primaryService
      ? `Monte um checklist técnico de campo para conferência do serviço "${primaryService.descricao}" (${primaryService.codigo}).`
      : `Monte um checklist técnico de recebimento de serviços e conferência de diário de obra para iniciar esta fiscalização.`,
    `Resuma os pontos críticos do ${workspace.config.boletimAtual} para apresentar na reunião com a coordenação.`,
  ];
}

function buildLiveWorkspaceContext(workspace: FieldWorkspaceState): string {
  const metrics = computeGlobalMetrics(workspace);
  const openRncs = workspace.rncs.filter((r) => r.status !== 'Encerrada');

  const lines = [
    `Obra: ${workspace.config.nomeObra}`,
    `Contrato: ${workspace.config.numeroContrato} | Boletim: ${workspace.config.boletimAtual} | Local: ${workspace.config.localizacao}`,
    `Responsável técnico: ${workspace.config.responsavelTecnico} (${workspace.config.cargoResponsavel})`,
    `Avanço físico global: ${formatNumberBR(metrics.avancoFisicoGlobal, 1)}% (Previsto na Curva S: ${formatNumberBR(metrics.previstoAtual, 1)}%, desvio: ${formatNumberBR(metrics.desvioCurvaS, 1)} p.p.)`,
    `Medição acumulada: ${formatCurrencyBRL(metrics.valorTotalMedido)} de ${formatCurrencyBRL(metrics.valorTotalContrato)}`,
    `Apontamentos registrados: ${workspace.logs.length} (${metrics.apontamentosPendentes} pendentes de conferência)`,
    '',
    'Desempenho por núcleo:',
    ...metrics.nucleoSummaries.map(
      (n) =>
        `- ${n.nucleo}: ${formatNumberBR(n.percentualAvanco, 1)}% (${formatCurrencyBRL(n.valorMedido)} / ${formatCurrencyBRL(n.valorContratado)}), ${n.rncsAbertas} RNCs abertas`
    ),
    '',
    'Principais itens de medição:',
    ...metrics.serviceSummaries.map(
      (s) =>
        `- ${s.service.codigo} (${s.service.nucleo}): ${s.service.descricao} | Acumulado ${formatNumberBR(s.qtdAcumulada, 1)}/${formatNumberBR(s.service.qtdContratada, 1)} ${s.service.unidade} (${formatNumberBR(s.percentualAvanco, 1)}%)`
    ),
    '',
    'RNCs abertas ou em tratativa:',
    ...(openRncs.length > 0
      ? openRncs.map(
          (r) =>
            `- ${r.codigo} [${r.severidade} / ${r.status}] (${r.nucleo}, prazo ${formatDateBR(r.prazo)}): ${r.localExato} — Norma: ${r.normaReferencia}. Constatação: ${r.descricao}. Ação: ${r.acaoCorretiva}`
        )
      : ['- Nenhuma RNC aberta.']),
  ];

  return lines.join('\n');
}

export function AssistantView({
  workspace,
  messages,
  onAppendTurn,
  onClearHistory,
  authToken,
  isSignedIn,
}: AssistantViewProps) {
  const [model, setModel] = useState<ChatModelId>('gemini-4-hydrogen');
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const workspaceContext = useMemo(() => buildLiveWorkspaceContext(workspace), [workspace]);
  const promptStarters = useMemo(() => buildDynamicPromptStarters(workspace), [workspace]);

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleSend = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || sending) return;

    if (!isSignedIn || !authToken) {
      setErrorText(
        'Entre com sua conta Google no menu lateral para utilizar o Consultor Técnico de Obra.'
      );
      return;
    }

    setSending(true);
    setErrorText(null);
    if (!textOverride) setInput('');

    const historyPayload = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    try {
      const response = await sendEngineeringChatMessage({
        token: authToken,
        projectId: workspace.projectId,
        message: trimmed,
        model,
        history: historyPayload,
        workspaceContext,
      });

      const nowIso = new Date().toISOString();
      const userMsg: ChatMessageItem = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: trimmed,
        modelUsed: response.model,
        createdAt: nowIso,
      };
      const modelMsg: ChatMessageItem = {
        id: `m-${Date.now() + 1}`,
        role: 'model',
        content: response.reply,
        modelUsed: response.model,
        createdAt: nowIso,
      };
      onAppendTurn(userMsg, modelMsg);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'Não foi possível obter resposta do assistente técnico.'
      );
      if (!textOverride) {
        setInput(trimmed);
      }
    } finally {
      setSending(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked gracefully
    }
  };

  return (
    <div className="flex flex-col h-[calc(100vh-8rem)] max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-slate-200 shrink-0">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Consultor Técnico de Obra (Gemini)
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Converse com contexto vivo da sua medição, Curva S, normas ABNT, NRs e RNCs abertas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          {/* Model Selector Segmented Control */}
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-md">
            <button
              type="button"
              onClick={() => setModel('gemini-4-hydrogen')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                model === 'gemini-4-hydrogen'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Análise Técnica (Hydrogen)
            </button>
            <button
              type="button"
              onClick={() => setModel('gemini-3.1-flash-lite')}
              className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                model === 'gemini-3.1-flash-lite'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Consulta Rápida (Flash-Lite)
            </button>
          </div>

          {messages.length > 0 && (
            confirmClear ? (
              <div className="inline-flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onClearHistory();
                    setConfirmClear(false);
                  }}
                  className="font-medium text-red-700 hover:underline"
                >
                  Confirmar limpeza
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="text-slate-500 hover:text-slate-800"
                >
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar conversa
              </button>
            )
          )}
        </div>
      </div>

      {/* Scrollable Conversation Thread */}
      <div className="flex-1 overflow-y-auto py-5 space-y-5 min-h-0">
        {messages.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 lg:p-8 space-y-5">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                Como posso apoiar sua fiscalização hoje?
              </h2>
              <p className="text-sm text-slate-600">
                O assistente já recebe automaticamente os indicadores de{' '}
                <span className="font-medium text-slate-800">{workspace.config.numeroContrato}</span>
                {isSignedIn
                  ? ' e salva seu histórico na sua conta.'
                  : '. Faça login com sua conta Google no menu lateral para habilitar o consultor técnico.'}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {promptStarters.map((starter) => (
                <button
                  key={starter}
                  type="button"
                  disabled={sending || !isSignedIn}
                  onClick={() => handleSend(starter)}
                  className="text-left p-4 text-sm text-slate-700 bg-slate-50 border border-slate-200 rounded-md hover:bg-white hover:border-[#0F4C81] disabled:opacity-60 disabled:cursor-not-allowed transition-colors leading-snug"
                >
                  {starter}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`bg-white border rounded-lg p-5 space-y-2 ${
                    isUser ? 'border-slate-200 bg-slate-50/70' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-slate-500 pb-2 border-b border-slate-100">
                    <span className="font-semibold text-slate-800">
                      {isUser
                        ? workspace.config.responsavelTecnico
                        : 'Consultor Técnico ObraCampo'}
                      {!isUser && (
                        <span className="font-normal text-slate-500 ml-2 font-mono">
                          · {msg.modelUsed}
                        </span>
                      )}
                    </span>

                    {!isUser && (
                      <button
                        type="button"
                        onClick={() => handleCopy(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-[#0F4C81] transition-colors"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-700" />
                            Copiado
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copiar texto
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  <div className="text-sm text-slate-800 whitespace-pre-wrap leading-relaxed">
                    {msg.content}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="bg-white border border-slate-200 rounded-lg p-5 flex items-center gap-3 text-sm text-slate-600">
                <Loader2 className="w-4 h-4 animate-spin text-[#0F4C81]" />
                <span>Analisando dados da obra e elaborando resposta técnica...</span>
              </div>
            )}
          </div>
        )}
        <div ref={threadEndRef} />
      </div>

      {/* Error feedback */}
      {errorText && (
        <div className="mb-3 px-4 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md shrink-0">
          {errorText}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSend();
        }}
        className="pt-3 border-t border-slate-200 shrink-0"
      >
        <div className="flex items-end gap-2.5">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSend();
              }
            }}
            placeholder="Pergunte sobre Curva S, normas NR/ABNT/IT, minutas de notificação ou medições... (Enter para enviar)"
            className="flex-1 px-3.5 py-2.5 text-sm bg-white border border-slate-300 rounded-md resize-none focus:outline-none focus:ring-2 focus:ring-[#0F4C81]/20 focus:border-[#0F4C81]"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="inline-flex items-center gap-2 px-4 py-3 text-sm font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Enviar
          </button>
        </div>
      </form>
    </div>
  );
}
