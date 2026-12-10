import { useState, useMemo, useEffect } from 'react';
import {
    Dices,
    Save,
    Check,
    ExternalLink,
    Copy,
    Eye,
    EyeOff,
    ChevronDown,
    ChevronUp,
    PlusSquare,
    Trash2,
    Users,
} from 'lucide-react';
import { LatexRenderer } from '../ui/LatexRenderer';
import { formatRoulettePlainText } from '../../core/prompts/chatRouletteBridge';
import { toast } from '../ui/Toast';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

const DIFF_META = {
    'Fácil': {
        label: 'Fácil',
        pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        activeBtn: 'bg-emerald-600 text-white border-emerald-600',
        dot: 'bg-emerald-500',
    },
    'Média': {
        label: 'Média',
        pill: 'bg-amber-50 text-amber-800 border-amber-200',
        activeBtn: 'bg-amber-600 text-white border-amber-600',
        dot: 'bg-amber-500',
    },
    'Difícil': {
        label: 'Difícil',
        pill: 'bg-rose-50 text-rose-800 border-rose-200',
        activeBtn: 'bg-rose-600 text-white border-rose-600',
        dot: 'bg-rose-500',
    },
};

const hasLatex = (str) => typeof str === 'string' && (str.includes('$') || str.includes('\\'));

const RenderMathOrText = ({ text }) => {
    if (!text) return null;
    if (hasLatex(text)) {
        return <LatexRenderer content={text} />;
    }
    return <span>{text}</span>;
};

export const ChatRoulettePreview = ({
    rouletteBundle,
    classes = [],
    defaultClassId = '',
    hasExistingRouletteTab = false,
    isSynced = false,
    onSaveRoulette,
}) => {
    const [showAnswers, setShowAnswers] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [diffFilter, setDiffFilter] = useState('all'); // 'all' | 'Fácil' | 'Média' | 'Difícil'
    const [selectedClassId, setSelectedClassId] = useState(defaultClassId || '');
    const [justSaved, setJustSaved] = useState(false);
    const [copied, setCopied] = useState(false);

    useEffect(() => {
        if (!selectedClassId && defaultClassId) {
            setSelectedClassId(defaultClassId);
        }
    }, [defaultClassId, selectedClassId]);

    const questions = useMemo(
        () => (Array.isArray(rouletteBundle?.questions) ? rouletteBundle.questions : []),
        [rouletteBundle]
    );
    const removeIndexes = useMemo(
        () => (Array.isArray(rouletteBundle?.removeIndexes) ? rouletteBundle.removeIndexes : []),
        [rouletteBundle]
    );

    const diffCounts = useMemo(() => {
        const counts = { 'Fácil': 0, 'Média': 0, 'Difícil': 0 };
        questions.forEach((q) => {
            const key = q.difficulty === 'Fácil' || q.difficulty === 'Difícil' ? q.difficulty : 'Média';
            counts[key] += 1;
        });
        return counts;
    }, [questions]);

    const filteredQuestions = useMemo(() => {
        const indexed = questions.map((q, idx) => ({ q, originalIdx: idx }));
        if (diffFilter === 'all') return indexed;
        return indexed.filter(({ q }) => (q.difficulty || 'Média') === diffFilter);
    }, [questions, diffFilter]);

    if (!rouletteBundle) return null;

    const { action = 'create_roulette', title = '', topic = '', format = 'oral' } = rouletteBundle;
    const isRemoval = action === 'remove_questions';
    const isIncremental = action === 'append_questions' || action === 'update_questions' || isRemoval;

    if (!isRemoval && questions.length === 0) return null;
    if (isRemoval && removeIndexes.length === 0) return null;

    const saved = justSaved || isSynced;
    const hasOptionsInAny =
        format === 'multiple_choice' ||
        questions.some((q) => Array.isArray(q.options) && q.options.length >= 2);

    const headerLabel = {
        create_roulette: `Roleta Criada (${questions.length} ${questions.length === 1 ? 'pergunta' : 'perguntas'})`,
        replace_roulette: `Roleta Refeita (${questions.length} ${questions.length === 1 ? 'pergunta' : 'perguntas'})`,
        append_questions: `+${questions.length} ${questions.length === 1 ? 'Pergunta Adicionada' : 'Perguntas Adicionadas'}`,
        update_questions: `${questions.length} ${questions.length === 1 ? 'Pergunta Atualizada' : 'Perguntas Atualizadas'}`,
        remove_questions: `Remover ${removeIndexes.length} ${removeIndexes.length === 1 ? 'Pergunta' : 'Perguntas'}`,
    }[action] || `Roleta (${questions.length} perguntas)`;

    const handleSync = ({ openTab = false, createNewTab = false } = {}) => {
        if (!onSaveRoulette) return;
        onSaveRoulette(rouletteBundle, {
            openTab,
            createNewTab,
            classId: selectedClassId || defaultClassId || '',
        });
        setJustSaved(true);
    };

    const handleCopy = () => {
        const text = formatRoulettePlainText(questions, title || topic || 'Roleta Pedagógica');
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopied(true);
        toast('Perguntas e gabarito da Roleta copiados!');
        setTimeout(() => setCopied(false), 2000);
    };

    const previewLimit = 4;
    const visibleItems = isExpanded ? filteredQuestions : filteredQuestions.slice(0, previewLimit);
    const hiddenCount = Math.max(0, filteredQuestions.length - visibleItems.length);

    return (
        <div className="mt-3.5 rounded-2xl border-2 border-orange-200/90 bg-gradient-to-br from-orange-50/75 via-white to-amber-50/55 p-3.5 shadow-sm">
            {/* Cabeçalho */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-orange-200/70">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-orange-100 text-orange-950 text-[11px] font-black border border-orange-300/80 shrink-0">
                        <Dices className="w-3.5 h-3.5 text-orange-700" />
                        {headerLabel}
                    </span>
                    {(title || topic) && (
                        <span className="text-xs font-extrabold text-brown-900 truncate max-w-[260px]">
                            {title || `Roleta: ${topic}`}
                        </span>
                    )}
                    {!isRemoval && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-stone-100 text-brown-700 text-[10px] font-black border border-stone-200">
                            {hasOptionsInAny ? 'Com A–D' : 'Oral / Aberta'}
                        </span>
                    )}
                    {saved && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black border border-emerald-200">
                            <Check className="w-3 h-3" />
                            Salvo na Roleta
                        </span>
                    )}
                </div>

                {/* Distribuição de Dificuldades */}
                {!isRemoval && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {diffCounts['Fácil'] > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-emerald-50 text-emerald-800 border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {diffCounts['Fácil']} Fácil
                            </span>
                        )}
                        {diffCounts['Média'] > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-amber-50 text-amber-800 border-amber-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                {diffCounts['Média']} Média
                            </span>
                        )}
                        {diffCounts['Difícil'] > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-rose-50 text-rose-800 border-rose-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                {diffCounts['Difícil']} Difícil
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Seletor rápido de Turma (se houver turmas cadastradas) */}
            {!isIncremental && (
                <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                    {classes.length > 0 ? (
                        <label className="inline-flex items-center gap-1.5 bg-white/90 border border-orange-200/90 rounded-xl px-2.5 py-1 text-brown-800 font-bold">
                            <Users className="w-3.5 h-3.5 text-orange-600 shrink-0" />
                            <span className="text-[11px] font-black text-brown-700">Turma:</span>
                            <select
                                value={selectedClassId}
                                onChange={(e) => setSelectedClassId(e.target.value)}
                                className="bg-transparent text-xs font-extrabold text-brown-950 focus:outline-none cursor-pointer pr-1"
                            >
                                {classes.map((cls) => (
                                    <option key={cls.id} value={cls.id}>
                                        {cls.name} ({cls.students?.length || 0} alunos)
                                    </option>
                                ))}
                            </select>
                        </label>
                    ) : (
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-brown-600 bg-orange-50/70 border border-orange-200/60 rounded-xl px-2.5 py-1">
                            <Users className="w-3.5 h-3.5 text-orange-500 shrink-0" />
                            Nenhuma turma cadastrada ainda — a Roleta abrirá com uma turma de demonstração editável.
                        </span>
                    )}
                </div>
            )}

            {/* Barra de Ações */}
            <div className="flex flex-wrap items-center gap-2 mb-3">
                <button
                    type="button"
                    onClick={() => handleSync({ openTab: true, createNewTab: false })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-gradient-to-r from-orange-500 to-rose-500 hover:from-orange-600 hover:to-rose-600 text-white shadow-xs transition-all cursor-pointer active:scale-95"
                    title="Salvar e abrir na Roleta Pedagógica pronta para sortear"
                >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isIncremental ? 'Aplicar e Abrir Roleta' : 'Abrir na Roleta'}</span>
                </button>

                <button
                    type="button"
                    onClick={() => handleSync({ openTab: false, createNewTab: false })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all cursor-pointer active:scale-95"
                    title="Salvar/atualizar na aba da Roleta sem sair da conversa"
                >
                    {saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                    <span>
                        {isIncremental
                            ? saved
                                ? 'Alteração Aplicada'
                                : 'Aplicar na Roleta'
                            : saved
                                ? 'Atualizar na Roleta'
                                : 'Salvar na Roleta'}
                    </span>
                </button>

                {hasExistingRouletteTab && !isIncremental && (
                    <button
                        type="button"
                        onClick={() => handleSync({ openTab: true, createNewTab: true })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black bg-white hover:bg-orange-50 text-orange-800 border border-orange-200 transition-all cursor-pointer active:scale-95"
                        title="Criar uma nova aba de Roleta separada, mantendo a anterior"
                    >
                        <PlusSquare className="w-3.5 h-3.5" />
                        <span>Nova Roleta</span>
                    </button>
                )}

                {!isRemoval && (
                    <>
                        <button
                            type="button"
                            onClick={() => setShowAnswers((v) => !v)}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black border transition-all cursor-pointer active:scale-95 ${
                                showAnswers
                                    ? 'bg-amber-100 text-amber-950 border-amber-300'
                                    : 'bg-white hover:bg-stone-50 text-brown-800 border-brown-200'
                            }`}
                            title="Mostrar ou ocultar as respostas esperadas"
                        >
                            {showAnswers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>{showAnswers ? 'Ocultar Respostas' : 'Ver Respostas'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleCopy}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black bg-white hover:bg-stone-50 text-brown-800 border border-brown-200 transition-all cursor-pointer active:scale-95"
                            title="Copiar todas as perguntas e respostas esperadas"
                        >
                            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                    </>
                )}
            </div>

            {/* Filtro rápido por dificuldade (quando houver mais de 4 perguntas) */}
            {!isRemoval && questions.length > 4 && (
                <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
                    {[
                        { key: 'all', label: `Todas (${questions.length})` },
                        ...(diffCounts['Fácil'] > 0 ? [{ key: 'Fácil', label: `Fácil (${diffCounts['Fácil']})` }] : []),
                        ...(diffCounts['Média'] > 0 ? [{ key: 'Média', label: `Média (${diffCounts['Média']})` }] : []),
                        ...(diffCounts['Difícil'] > 0 ? [{ key: 'Difícil', label: `Difícil (${diffCounts['Difícil']})` }] : []),
                    ].map((tab) => {
                        const isActive = diffFilter === tab.key;
                        return (
                            <button
                                key={tab.key}
                                type="button"
                                onClick={() => setDiffFilter(tab.key)}
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-black border transition-all cursor-pointer ${
                                    isActive
                                        ? tab.key === 'all'
                                            ? 'bg-orange-600 text-white border-orange-600'
                                            : DIFF_META[tab.key]?.activeBtn || 'bg-orange-600 text-white border-orange-600'
                                        : 'bg-white/90 text-brown-700 border-stone-200 hover:bg-orange-50'
                                }`}
                            >
                                {tab.label}
                            </button>
                        );
                    })}
                </div>
            )}

            {/* Corpo: Remoção ou Lista de Perguntas */}
            {isRemoval ? (
                <div className="rounded-xl bg-rose-50/80 border border-rose-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-rose-900">
                    <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                        Pronto para remover {removeIndexes.length === 1 ? 'a pergunta' : 'as perguntas'}{' '}
                        <strong>{removeIndexes.map((n) => `#${n}`).join(', ')}</strong> do banco atual da Roleta.
                        Clique em <strong>Aplicar na Roleta</strong> acima para confirmar.
                    </span>
                </div>
            ) : (
                <div className="space-y-2">
                    {visibleItems.map(({ q, originalIdx }) => {
                        const displayNumber =
                            action === 'update_questions' && Number.isInteger(q.targetIndex)
                                ? q.targetIndex
                                : originalIdx + 1;
                        const diff = DIFF_META[q.difficulty] || DIFF_META['Média'];

                        return (
                            <div
                                key={q.id || `${displayNumber}-${originalIdx}`}
                                className="rounded-xl bg-white/90 border border-orange-100 p-3 shadow-2xs"
                            >
                                <div className="flex items-start justify-between gap-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                        <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                            {displayNumber}
                                        </span>
                                        <p className="text-[13px] font-bold text-brown-950 leading-snug">
                                            <RenderMathOrText text={q.question} />
                                        </p>
                                    </div>
                                    <span
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${diff.pill}`}
                                    >
                                        {diff.label}
                                    </span>
                                </div>

                                {/* Alternativas opcionais (A–D) */}
                                {Array.isArray(q.options) && q.options.length >= 2 && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-8 mt-2">
                                        {q.options.slice(0, 5).map((opt, oi) => {
                                            const isCorrect =
                                                showAnswers &&
                                                q.answer &&
                                                String(opt).trim().toLowerCase() === String(q.answer).trim().toLowerCase();
                                            return (
                                                <div
                                                    key={oi}
                                                    className={`flex items-start gap-1.5 px-2.5 py-1 rounded-lg text-xs border ${
                                                        isCorrect
                                                            ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold'
                                                            : 'bg-stone-50/70 border-stone-200/80 text-brown-800'
                                                    }`}
                                                >
                                                    <span
                                                        className={`w-4 h-4 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5 ${
                                                            isCorrect
                                                                ? 'bg-emerald-500 text-white'
                                                                : 'bg-orange-100 text-orange-800'
                                                        }`}
                                                    >
                                                        {LETTERS[oi] || oi + 1}
                                                    </span>
                                                    <span className="leading-snug flex-1 min-w-0">
                                                        <RenderMathOrText text={opt} />
                                                    </span>
                                                    {isCorrect && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />}
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}

                                {/* Resposta esperada */}
                                {showAnswers && q.answer && (
                                    <div className="mt-2 ml-8 px-2.5 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200 text-xs text-emerald-950 flex items-baseline gap-1.5">
                                        <span className="text-[10px] font-black uppercase tracking-wide text-emerald-700 shrink-0">
                                            ✓ Resposta:
                                        </span>
                                        <span className="font-semibold leading-snug">
                                            <RenderMathOrText text={q.answer} />
                                        </span>
                                    </div>
                                )}
                            </div>
                        );
                    })}

                    {filteredQuestions.length > previewLimit && (
                        <button
                            type="button"
                            onClick={() => setIsExpanded((v) => !v)}
                            className="w-full py-2 px-3 rounded-xl bg-orange-50/80 hover:bg-orange-100/80 border border-orange-200 text-orange-900 text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                            {isExpanded ? (
                                <>
                                    <ChevronUp className="w-4 h-4" />
                                    <span>Recolher prévia das perguntas</span>
                                </>
                            ) : (
                                <>
                                    <ChevronDown className="w-4 h-4" />
                                    <span>
                                        Ver mais {hiddenCount} {hiddenCount === 1 ? 'pergunta' : 'perguntas'} (todas as {filteredQuestions.length})
                                    </span>
                                </>
                            )}
                        </button>
                    )}
                </div>
            )}

            {/* Dica de Ajuste pelo Chat */}
            <p className="mt-3 text-[11px] text-brown-600 leading-snug bg-amber-50/70 border border-amber-200/60 rounded-xl px-2.5 py-1.5">
                💡 <strong>Dica:</strong> Você pode ajustar este banco conversando aqui mesmo (ex.:{' '}
                <em>"adicione mais 5 perguntas difíceis para a roleta"</em>,{' '}
                <em>"troque a pergunta 3"</em> ou{' '}
                <em>"coloque alternativas A–D nessas perguntas"</em>).
            </p>
        </div>
    );
};

export default ChatRoulettePreview;
