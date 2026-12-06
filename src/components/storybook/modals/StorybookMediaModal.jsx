import React, { useState, useEffect } from 'react';
import { Link, X, Check, Sparkles, Loader2 } from 'lucide-react';
import { useGemini } from '../../../contexts/GeminiContext';
import { toast } from '../../ui/Toast';

export const StorybookMediaModal = ({
    isOpen,
    onClose,
    editingTarget,
    inputMediaUrl,
    setInputMediaUrl,
    suggestedPrompt = '',
    onSave
}) => {
    const { geminiService, apiKey } = useGemini();
    const [aiPrompt, setAiPrompt] = useState(suggestedPrompt || '');
    const [isColoringPage, setIsColoringPage] = useState(true);
    const [isGeneratingImage, setIsGeneratingImage] = useState(false);

    useEffect(() => {
        if (isOpen) {
            setAiPrompt(suggestedPrompt || '');
        }
    }, [isOpen, suggestedPrompt, editingTarget]);

    if (!isOpen) return null;

    const handleGenerateAIImage = async () => {
        if (!geminiService || !apiKey) {
            toast('Configure sua Chave de API Gemini nas configurações para gerar ilustrações.');
            return;
        }
        const promptToUse = aiPrompt.trim() || 'Cute friendly brown dragon Drácker teaching students in a magical forest classroom';
        setIsGeneratingImage(true);
        try {
            const dataUrl = await geminiService.generateImageWithImagen(promptToUse, {
                isColoringPage,
                aspectRatio: '1:1',
                imageSize: '1K',
            });
            setInputMediaUrl(dataUrl);
            const used = geminiService.lastUsedModel || 'gemini-nano-banana-2.1';
            const msg = used === 'gemini-nano-banana-2.1'
                ? 'Ilustração gerada com Gemini Nano Banana 2.1! Clique em Salvar para aplicar.'
                : used === 'pollinations-free'
                    ? 'Ilustração criada via fallback gratuito! Clique em Salvar para aplicar.'
                    : `Ilustração vetorial criada com ${used} (Free Tier)! Clique em Salvar para aplicar.`;
            toast(msg);
        } catch (err) {
            console.error('Erro ao gerar ilustração com Nano Banana 2.1:', err);
            toast(err.message || 'Não foi possível gerar a ilustração.');
        } finally {
            setIsGeneratingImage(false);
        }
    };

    return (
        <div className="fixed inset-0 z-60 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-5 shadow-2xl border border-stone-200 animate-in fade-in zoom-in-95 duration-150">
                <div className="flex items-center justify-between pb-3 border-b border-stone-200">
                    <div className="flex items-center gap-2">
                        <div className="p-2 rounded-lg bg-amber-100 text-amber-900">
                            <Link className="w-4 h-4" />
                        </div>
                        <h3 className="text-sm font-black text-stone-900">
                            {editingTarget === 'cover' 
                                ? 'Mídia da Capa' 
                                : editingTarget === 'backcover' 
                                    ? 'Imagem / Logo da Contracapa' 
                                    : `Mídia da Página ${editingTarget}`}
                        </h3>
                    </div>
                    <button 
                        onClick={onClose}
                        className="p-1 text-stone-400 hover:text-stone-700 rounded-lg cursor-pointer"
                    >
                        <X className="w-4 h-4" />
                    </button>
                </div>

                <form onSubmit={onSave} className="mt-4 flex flex-col gap-3">
                    {editingTarget === 'backcover' && (
                        <div className="bg-amber-50/70 border border-amber-200/80 p-3 rounded-xl">
                            <span className="text-[11px] font-black uppercase text-amber-900 block mb-2">
                                ⚡ Escolha Rápida de Imagem / Logo:
                            </span>
                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={() => setInputMediaUrl('/dracker_e_seus_amigos.png')}
                                    className="px-2.5 py-1 text-xs font-bold bg-white hover:bg-amber-100 text-stone-800 rounded-lg border border-amber-300 transition-colors cursor-pointer shadow-2xs"
                                >
                                    🐾 Drácker e Amigos (Floresta)
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setInputMediaUrl('/dracker_character.png')}
                                    className="px-2.5 py-1 text-xs font-bold bg-white hover:bg-amber-100 text-stone-800 rounded-lg border border-amber-300 transition-colors cursor-pointer shadow-2xs"
                                >
                                    🐲 Drácker Clássico
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setInputMediaUrl('')}
                                    className="px-2.5 py-1 text-xs font-bold bg-white hover:bg-red-50 text-red-700 rounded-lg border border-red-300 transition-colors cursor-pointer shadow-2xs"
                                >
                                    🚫 Não Mostrar Imagem
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Gerador de Ilustração com Gemini Nano Banana 2.1 */}
                    <div className="bg-indigo-50/70 border border-indigo-200/80 p-3 rounded-xl space-y-2">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-black uppercase text-indigo-900 flex items-center gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                                Ilustração IA (Nano Banana 2.1)
                            </span>
                            <label className="flex items-center gap-1.5 text-[10px] font-bold text-indigo-800 cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={isColoringPage}
                                    onChange={(e) => setIsColoringPage(e.target.checked)}
                                    className="rounded accent-indigo-600"
                                />
                                Traço p/ colorir
                            </label>
                        </div>
                        <textarea
                            rows={2}
                            value={aiPrompt}
                            onChange={(e) => setAiPrompt(e.target.value)}
                            placeholder="Descreva a cena que deseja ilustrar..."
                            className="w-full text-xs px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-400 resize-none"
                        />
                        <button
                            type="button"
                            onClick={handleGenerateAIImage}
                            disabled={isGeneratingImage || !apiKey}
                            className="w-full py-1.5 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                            {isGeneratingImage ? (
                                <>
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    <span>Ilustrando com Nano Banana 2.1...</span>
                                </>
                            ) : (
                                <>
                                    <Sparkles className="w-3.5 h-3.5" />
                                    <span>Gerar Ilustração com IA</span>
                                </>
                            )}
                        </button>
                    </div>

                    <div>
                        <label className="block text-xs font-bold text-stone-700 mb-1">
                            {editingTarget === 'backcover' 
                                ? 'Cole o Link da Imagem no Google Drive ou URL Web:' 
                                : 'URL da Imagem ou Link do YouTube:'}
                        </label>
                        <input
                            type="text"
                            value={inputMediaUrl}
                            onChange={(e) => setInputMediaUrl(e.target.value)}
                            placeholder={editingTarget === 'backcover' ? 'https://drive.google.com/file/d/... ou deixe vazio' : 'https://... ou https://www.youtube.com/watch?v=...'}
                            className="w-full text-xs px-3 py-2.5 rounded-xl border border-stone-300 focus:outline-none focus:ring-2 focus:ring-amber-500 bg-stone-50 focus:bg-white transition-all font-mono"
                            autoFocus
                        />
                        <p className="text-[11px] text-stone-500 mt-1.5 leading-snug">
                            {editingTarget === 'backcover' 
                                ? '💡 Dica: Se não colocar link ou clicar em "Não Mostrar Imagem", nenhuma imagem aparecerá na contracapa!' 
                                : '💡 Dica: Aceita links do Google Drive (compartilhados ou de visualização), imagens diretas da web, ilustrações geradas por IA ou links do YouTube!'}
                        </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 mt-2 pt-3 border-t border-stone-100">
                        <button
                            type="button"
                            onClick={() => {
                                setInputMediaUrl('');
                                onSave();
                            }}
                            className="px-3 py-1.5 text-xs font-semibold text-stone-500 hover:text-red-600 rounded-lg cursor-pointer transition-colors"
                        >
                            Remover Mídia
                        </button>
                        <button
                            type="submit"
                            className="px-4 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                            <Check className="w-3.5 h-3.5" />
                            <span>Salvar</span>
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
};
