import { useState } from 'react';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstallNative, isIOS, isInstalled, promptInstall } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const handleClick = async () => {
    if (canInstallNative) {
      await promptInstall();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#0F4C81] bg-[#0F4C81]/8 border border-[#0F4C81]/20 rounded-md hover:bg-[#0F4C81]/14 transition-colors whitespace-nowrap"
      >
        {canInstallNative ? (
          <Download className="w-3.5 h-3.5 shrink-0" />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        )}
        Instalar no Celular
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-guide-title"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-lg max-w-md w-full p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="pwa-guide-title" className="text-base font-semibold text-slate-900">
                  Instalar ObraCampo na Tela Inicial
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Use em campo como aplicativo nativo com acesso offline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Fechar instruções"
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="text-sm text-slate-700 space-y-2.5 list-decimal list-inside">
                <li>
                  No Safari, toque no botão{' '}
                  <span className="inline-flex items-center gap-1 font-medium text-slate-900">
                    Compartilhar <Share className="w-3.5 h-3.5 inline text-[#0F4C81]" />
                  </span>{' '}
                  na barra inferior.
                </li>
                <li>
                  Role a lista e toque em{' '}
                  <strong className="text-slate-900">Adicionar à Tela de Início</strong>.
                </li>
                <li>
                  Toque em <strong className="text-slate-900">Adicionar</strong> para criar o atalho do ObraCampo.
                </li>
              </ol>
            ) : (
              <ol className="text-sm text-slate-700 space-y-2.5 list-decimal list-inside">
                <li>
                  Abra o ObraCampo no navegador (Chrome ou Edge) fora do modo incorporado.
                </li>
                <li>
                  Toque no menu do navegador (<strong className="text-slate-900">⋮</strong>) ou no ícone de instalação na barra de endereço.
                </li>
                <li>
                  Selecione <strong className="text-slate-900">Instalar aplicativo</strong> ou{' '}
                  <strong className="text-slate-900">Adicionar à tela inicial</strong>.
                </li>
              </ol>
            )}

            <div className="pt-2 border-t border-slate-100 flex justify-end">
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0F4C81] rounded-md hover:bg-[#0B3B65]"
              >
                Entendi
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
