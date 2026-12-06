import { useState } from 'react';
import {
    Sparkles,
    Loader2,
    Save,
    Check,
    ExternalLink,
    Download,
    Layers,
    Wand2,
    RefreshCw,
} from 'lucide-react';
import { TradingCard } from '../trading-cards/TradingCard';
import { exportElementToPng } from '../../utils/imageExportHelper';
import { toast } from '../ui/Toast';

const DEFAULT_CARD_ART_SUFFIX =
    'vibrant collectible trading card game illustration, rich colors, clean educational details, centered subject, no text, no watermark, no border frame';

export const ChatTradingCardPreview = ({
    cardBundle,
    messageIndex,
    geminiService,
    apiKey,
    onOpenSettings,
    savedCardIds,
    onSaveCards,
    onUpdateCardImage,
}) => {
    const [generatingIds, setGeneratingIds] = useState({});
    const [batchProgress, setBatchProgress] = useState(null); // { current, total } | null
    const [justSavedIds, setJustSavedIds] = useState({});
    const [exportingCard, setExportingCard] = useState(null);

    if (!cardBundle || !Array.isArray(cardBundle.cards) || cardBundle.cards.length === 0) {
        return null;
    }

    const { cards, action, targetCardTitle, deckTitle } = cardBundle;
    const isDeck = cards.length > 1;

    const isCardSaved = (cardId) =>
        Boolean(justSavedIds[cardId] || (savedCardIds && savedCardIds.has(cardId)));

    const handleGenerateArtForCard = async (card) => {
        if (!apiKey || !geminiService) {
            toast('Configure sua Chave de API nas configurações para gerar ilustrações IA.');
            if (onOpenSettings) onOpenSettings();
            return false;
        }

        setGeneratingIds((prev) => ({ ...prev, [card.id]: true }));
        try {
            const basePrompt =
                (card.imagePrompt && card.imagePrompt.trim()) ||
                `${card.title || 'educational character'}, ${card.description || 'school learning theme'}`;
            const fullPrompt = `${basePrompt}. ${DEFAULT_CARD_ART_SUFFIX}`;

            const imageUrl = await geminiService.generateImageWithImagen(fullPrompt, {
                aspectRatio: '4:3',
                isColoringPage: false,
            });

            if (imageUrl && onUpdateCardImage) {
                onUpdateCardImage(messageIndex, card.id, imageUrl);
                toast(`Arte gerada para "${card.title}"!`);
                return true;
            }
            return false;
        } catch (err) {
            console.error('[ChatTradingCardPreview] Erro ao gerar arte IA:', err);
            toast(err.message || 'Não foi possível gerar a ilustração agora. Tente novamente.');
            return false;
        } finally {
            setGeneratingIds((prev) => {
                const next = { ...prev };
                delete next[card.id];
                return next;
            });
        }
    };

    const handleGenerateAllArts = async () => {
        if (!apiKey || !geminiService) {
            toast('Configure sua Chave de API nas configurações para gerar ilustrações IA.');
            if (onOpenSettings) onOpenSettings();
            return;
        }
        const pending = cards.filter((c) => !c.imageUrl);
        const targets = pending.length > 0 ? pending : cards;

        setBatchProgress({ current: 0, total: targets.length });
        try {
            for (let i = 0; i < targets.length; i++) {
                setBatchProgress({ current: i + 1, total: targets.length });
                await handleGenerateArtForCard(targets[i]);
            }
            toast(`Ilustrações do baralho finalizadas (${targets.length}/${targets.length})!`);
        } finally {
            setBatchProgress(null);
        }
    };

    const handleSave = (targetCards, { openTab = false } = {}) => {
        if (!onSaveCards) return;
        onSaveCards(targetCards, {
            action,
            targetCardTitle,
            deckTitle,
            openTab,
        });
        const mark = {};
        targetCards.forEach((c) => {
            mark[c.id] = true;
        });
        setJustSavedIds((prev) => ({ ...prev, ...mark }));
    };

    const handleDownloadPng = async (card) => {
        setExportingCard(card);
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const anchorId = `chat-card-png-export-${messageIndex}`;
        const el = document.getElementById(anchorId);
        if (el) {
            const filename = card.title ? `Card_${card.title}` : 'Trading_Card';
            await exportElementToPng(el, filename, { scale: 3, width: 320, height: 440 });
        }
        setExportingCard(null);
    };

    const headerLabel =
        action === 'update_card'
            ? 'Card Atualizado pelo Drácker'
            : isDeck
                ? `Baralho Criado (${cards.length} cards)`
                : 'Card Criado pelo Drácker';

    return (
        <div className="mt-3.5 rounded-2xl border-2 border-amber-200/90 bg-gradient-to-br from-amber-50/75 via-white to-indigo-50/50 p-3.5 shadow-sm">
            {/* Cabeçalho do Bloco de Cards */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-amber-200/70">
                <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 text-[11px] font-black border border-amber-300/80 shrink-0">
                        <Layers className="w-3.5 h-3.5 text-amber-700" />
                        {headerLabel}
                    </span>
                    {deckTitle && (
                        <span className="text-xs font-extrabold text-brown-800 truncate">
                            {deckTitle}
                        </span>
                    )}
                </div>

                {isDeck && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={handleGenerateAllArts}
                            disabled={Boolean(batchProgress)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-black bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-all cursor-pointer disabled:opacity-50"
                            title="Gerar ilustrações IA para todos os cards do baralho"
                        >
                            {batchProgress ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Ilustrando {batchProgress.current}/{batchProgress.total}...</span>
                                </>
                            ) : (
                                <>
                                    <Wand2 className="w-3.5 h-3.5" />
                                    <span>Ilustrar Todos</span>
                                </>
                            )}
                        </button>
                        <button
                            type="button"
                            onClick={() => handleSave(cards, { openTab: false })}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-black bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all cursor-pointer"
                            title="Salvar todo o baralho na aba do Criador de Cards sem sair do chat"
                        >
                            <Save className="w-3.5 h-3.5" />
                            <span>Salvar Baralho</span>
                        </button>
                        <button
                            type="button"
                            onClick={() => handleSave(cards, { openTab: true })}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-[11px] font-black bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-xs transition-all cursor-pointer active:scale-95"
                            title="Abrir este baralho completo no Criador de Cards para editar e imprimir em A4"
                        >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>Abrir no Criador</span>
                        </button>
                    </div>
                )}
            </div>

            {/* Corpo: Card Único ou Carrossel de Baralho */}
            {!isDeck ? (
                (() => {
                    const card = cards[0];
                    const isGen = Boolean(generatingIds[card.id]);
                    const saved = isCardSaved(card.id);

                    return (
                        <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4">
                            {/* Prévia real escalada (320x440 * 0.72 = 230.4 x 316.8) */}
                            <div
                                className="relative shrink-0 overflow-hidden rounded-2xl shadow-md bg-white/40"
                                style={{ width: '231px', height: '317px' }}
                            >
                                <div
                                    style={{
                                        transform: 'scale(0.72)',
                                        transformOrigin: 'top left',
                                        width: '320px',
                                        height: '440px',
                                    }}
                                >
                                    <TradingCard data={card} noHoverScale={true} isPrint={true} />
                                </div>
                                {isGen && (
                                    <div className="absolute inset-0 bg-white/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 z-20">
                                        <Loader2 className="w-7 h-7 text-indigo-600 animate-spin" />
                                        <span className="text-xs font-black text-indigo-900">Criando arte IA...</span>
                                    </div>
                                )}
                            </div>

                            {/* Painel de Ações do Card Único */}
                            <div className="flex-1 flex flex-col justify-between gap-2.5 w-full min-w-0">
                                <div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <h4 className="font-black text-brown-950 text-sm">{card.title}</h4>
                                        {saved && (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black border border-emerald-200">
                                                <Check className="w-3 h-3" />
                                                Salvo na coleção
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-xs text-brown-600 mt-1">
                                        HP <strong className="text-brown-900">{card.hp}</strong> •{' '}
                                        {card.skills?.length || 0} habilidade(s)
                                    </p>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        onClick={() => handleGenerateArtForCard(card)}
                                        disabled={isGen}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white shadow-xs transition-all cursor-pointer active:scale-95 disabled:opacity-50"
                                    >
                                        {isGen ? (
                                            <>
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                <span>Gerando Arte...</span>
                                            </>
                                        ) : card.imageUrl ? (
                                            <>
                                                <RefreshCw className="w-3.5 h-3.5" />
                                                <span>Nova Arte IA</span>
                                            </>
                                        ) : (
                                            <>
                                                <Sparkles className="w-3.5 h-3.5" />
                                                <span>Gerar Arte IA</span>
                                            </>
                                        )}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => handleSave([card], { openTab: true })}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-xs transition-all cursor-pointer active:scale-95"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                        <span>Abrir no Criador</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => handleSave([card], { openTab: false })}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all cursor-pointer active:scale-95"
                                    >
                                        {saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                                        <span>{saved ? 'Atualizar na Coleção' : 'Salvar na Coleção'}</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => handleDownloadPng(card)}
                                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-white hover:bg-stone-50 text-brown-800 border border-brown-200 transition-all cursor-pointer active:scale-95"
                                    >
                                        <Download className="w-3.5 h-3.5" />
                                        <span>Baixar PNG</span>
                                    </button>
                                </div>

                                <p className="text-[11px] text-brown-500 leading-snug bg-amber-50/70 border border-amber-200/60 rounded-xl px-2.5 py-1.5">
                                    💡 <strong>Dica:</strong> Você pode pedir ajustes aqui mesmo na conversa (ex.: <em>"aumenta o HP para 150"</em>, <em>"muda as cores para azul e dourado"</em> ou <em>"cria mais 3 cards combinando com este"</em>).
                                </p>
                            </div>
                        </div>
                    );
                })()
            ) : (
                <div className="flex gap-3.5 overflow-x-auto pb-2 custom-scrollbar">
                    {cards.map((card) => {
                        const isGen = Boolean(generatingIds[card.id]);
                        const saved = isCardSaved(card.id);
                        return (
                            <div
                                key={card.id}
                                className="flex flex-col items-center gap-2 shrink-0 bg-white/80 rounded-2xl p-2 border border-amber-200/70 shadow-2xs"
                            >
                                {/* Prévia escalada (320x440 * 0.62 = 198.4 x 272.8) */}
                                <div
                                    className="relative overflow-hidden rounded-xl shadow-sm"
                                    style={{ width: '199px', height: '273px' }}
                                >
                                    <div
                                        style={{
                                            transform: 'scale(0.62)',
                                            transformOrigin: 'top left',
                                            width: '320px',
                                            height: '440px',
                                        }}
                                    >
                                        <TradingCard data={card} noHoverScale={true} isPrint={true} />
                                    </div>
                                    {isGen && (
                                        <div className="absolute inset-0 bg-white/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-1.5 z-20">
                                            <Loader2 className="w-6 h-6 text-indigo-600 animate-spin" />
                                            <span className="text-[11px] font-black text-indigo-900">Criando arte...</span>
                                        </div>
                                    )}
                                    {saved && (
                                        <span className="absolute top-1.5 right-1.5 z-10 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[9px] font-black shadow">
                                            <Check className="w-2.5 h-2.5" />
                                            Salvo
                                        </span>
                                    )}
                                </div>

                                {/* Mini-ações por card do baralho */}
                                <div className="flex items-center gap-1 w-full">
                                    <button
                                        type="button"
                                        onClick={() => handleGenerateArtForCard(card)}
                                        disabled={isGen || Boolean(batchProgress)}
                                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-lg text-[10px] font-black bg-amber-500 hover:bg-amber-600 text-white transition-all cursor-pointer disabled:opacity-50"
                                        title={`Gerar arte IA para ${card.title}`}
                                    >
                                        {isGen ? <Loader2 className="w-3 h-3 animate-spin" /> : <Sparkles className="w-3 h-3" />}
                                        <span>{card.imageUrl ? 'Nova Arte' : 'Arte IA'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleSave([card], { openTab: true })}
                                        className="px-2 py-1.5 rounded-lg text-[10px] font-black bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition-all cursor-pointer"
                                        title={`Abrir "${card.title}" no Criador de Cards`}
                                    >
                                        <ExternalLink className="w-3 h-3" />
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => handleDownloadPng(card)}
                                        className="px-2 py-1.5 rounded-lg text-[10px] font-black bg-stone-50 hover:bg-stone-100 text-brown-800 border border-stone-200 transition-all cursor-pointer"
                                        title={`Baixar "${card.title}" em PNG`}
                                    >
                                        <Download className="w-3 h-3" />
                                    </button>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {/* Âncora oculta para captura PNG cristalina (320x440) direto do Chat */}
            {exportingCard && (
                <div
                    data-export-anchor-wrapper="true"
                    style={{ position: 'fixed', left: 0, top: 0, opacity: 0, pointerEvents: 'none', zIndex: -50 }}
                    aria-hidden="true"
                >
                    <div
                        id={`chat-card-png-export-${messageIndex}`}
                        style={{ width: '320px', height: '440px', overflow: 'hidden' }}
                    >
                        <TradingCard data={exportingCard} noHoverScale={true} isPrint={true} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default ChatTradingCardPreview;
