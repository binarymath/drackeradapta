import { useState, useMemo } from 'react';
import {
    BrainCircuit,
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
} from 'lucide-react';
import { LatexRenderer } from '../ui/LatexRenderer';
import { formatQuizPlainText } from '../../core/prompts/chatQuizBridge';
import { toast } from '../ui/Toast';

const LETTERS = ['A', 'B', 'C', 'D', 'E'];

const DIFF_META = {
    easy: {
        label: 'Fácil',
        pill: 'bg-emerald-50 text-emerald-800 border-emerald-200',
        dot: 'bg-emerald-500',
    },
    medium: {
        label: 'Médio',
        pill: 'bg-amber-50 text-amber-800 border-amber-200',
        dot: 'bg-amber-500',
    },
    hard: {
        label: 'Difícil',
        pill: 'bg-rose-50 text-rose-800 border-rose-200',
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

export const ChatQuizPreview = ({
    quizBundle,
    hasExistingQuizTab = false,
    isSynced = false,
    onSaveQuiz,
}) => {
    const [showAnswers, setShowAnswers] = useState(false);
    const [isExpanded, setIsExpanded] = useState(false);
    const [justSaved, setJustSaved] = useState(false);
    const [copied, setCopied] = useState(false);

    const questions = useMemo(
        () => (Array.isArray(quizBundle?.questions) ? quizBundle.questions : []),
        [quizBundle]
    );
    const removeIndexes = useMemo(
        () => (Array.isArray(quizBundle?.removeIndexes) ? quizBundle.removeIndexes : []),
        [quizBundle]
    );

    const diffCounts = useMemo(() => {
        const counts = { easy: 0, medium: 0, hard: 0 };
        questions.forEach((q) => {
            const key = q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'medium';
            counts[key] += 1;
        });
        return counts;
    }, [questions]);

    if (!quizBundle) return null;

    const { action = 'create_quiz', title = '', intro_text: introText = '' } = quizBundle;
    const isRemoval = action === 'remove_questions';
    const isIncremental = action === 'append_questions' || action === 'update_questions' || isRemoval;

    if (!isRemoval && questions.length === 0) return null;
    if (isRemoval && removeIndexes.length === 0) return null;

    const saved = justSaved || isSynced;

    const headerLabel = {
        create_quiz: `Quiz Criado (${questions.length} ${questions.length === 1 ? 'questão' : 'questões'})`,
        replace_quiz: `Quiz Refeito (${questions.length} ${questions.length === 1 ? 'questão' : 'questões'})`,
        append_questions: `+${questions.length} ${questions.length === 1 ? 'Questão Adicionada' : 'Questões Adicionadas'}`,
        update_questions: `${questions.length} ${questions.length === 1 ? 'Questão Atualizada' : 'Questões Atualizadas'}`,
        remove_questions: `Remover ${removeIndexes.length} ${removeIndexes.length === 1 ? 'Questão' : 'Questões'}`,
    }[action] || `Quiz (${questions.length} questões)`;

    const handleSync = ({ openTab = false, createNewTab = false } = {}) => {
        if (!onSaveQuiz) return;
        onSaveQuiz(quizBundle, { openTab, createNewTab });
        setJustSaved(true);
    };

    const handleCopyQuiz = () => {
        const text = formatQuizPlainText(
            { intro_text: introText, questions },
            title || 'Quiz do Drácker'
        );
        if (!text) return;
        navigator.clipboard.writeText(text);
        setCopied(true);
        toast('Quiz e gabarito copiados para a área de transferência!');
        setTimeout(() => setCopied(false), 2000);
    };

    const previewLimit = 3;
    const visibleQuestions = isExpanded ? questions : questions.slice(0, previewLimit);
    const hiddenCount = Math.max(0, questions.length - visibleQuestions.length);

    return (
        <div className="mt-3.5 rounded-2xl border-2 border-indigo-200/90 bg-gradient-to-br from-indigo-50/75 via-white to-amber-50/50 p-3.5 shadow-sm">
            {/* Cabeçalho */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 mb-3 border-b border-indigo-200/70">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-indigo-100 text-indigo-950 text-[11px] font-black border border-indigo-300/80 shrink-0">
                        <BrainCircuit className="w-3.5 h-3.5 text-indigo-700" />
                        {headerLabel}
                    </span>
                    {title && (
                        <span className="text-xs font-extrabold text-brown-900 truncate max-w-[260px]">
                            {title}
                        </span>
                    )}
                    {saved && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-black border border-emerald-200">
                            <Check className="w-3 h-3" />
                            Salvo no Estúdio
                        </span>
                    )}
                </div>

                {/* Distribuição de Dificuldades */}
                {!isRemoval && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {diffCounts.easy > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-emerald-50 text-emerald-800 border-emerald-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                {diffCounts.easy} Fácil
                            </span>
                        )}
                        {diffCounts.medium > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-amber-50 text-amber-800 border-amber-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                                {diffCounts.medium} Médio
                            </span>
                        )}
                        {diffCounts.hard > 0 && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border bg-rose-50 text-rose-800 border-rose-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-rose-500" />
                                {diffCounts.hard} Difícil
                            </span>
                        )}
                    </div>
                )}
            </div>

            {/* Intro (se houver) */}
            {introText && !isIncremental && (
                <p className="text-xs italic text-brown-700 bg-amber-50/70 border-l-3 border-amber-400 rounded-r-xl px-3 py-1.5 mb-3">
                    {introText}
                </p>
            )}

            {/* Barra de Ações Principais */}
            <div className="flex flex-wrap items-center gap-2 mb-3">
                <button
                    type="button"
                    onClick={() => handleSync({ openTab: true, createNewTab: false })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white shadow-xs transition-all cursor-pointer active:scale-95"
                    title="Salvar e abrir no Estúdio de Quiz para imprimir A4, jogar ou editar"
                >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isIncremental ? 'Aplicar e Abrir Quiz' : 'Abrir no Estúdio de Quiz'}</span>
                </button>

                <button
                    type="button"
                    onClick={() => handleSync({ openTab: false, createNewTab: false })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-black bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition-all cursor-pointer active:scale-95"
                    title="Salvar/atualizar na aba de Quiz sem sair da conversa"
                >
                    {saved ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                    <span>
                        {isIncremental
                            ? saved
                                ? 'Alteração Aplicada'
                                : 'Aplicar no Quiz'
                            : saved
                                ? 'Atualizar na Aba Quiz'
                                : 'Salvar na Aba Quiz'}
                    </span>
                </button>

                {hasExistingQuizTab && !isIncremental && (
                    <button
                        type="button"
                        onClick={() => handleSync({ openTab: true, createNewTab: true })}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black bg-white hover:bg-indigo-50 text-indigo-800 border border-indigo-200 transition-all cursor-pointer active:scale-95"
                        title="Criar este quiz em uma nova aba separada, mantendo o quiz anterior"
                    >
                        <PlusSquare className="w-3.5 h-3.5" />
                        <span>Nova Aba</span>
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
                            title="Exibir ou ocultar as alternativas corretas na prévia"
                        >
                            {showAnswers ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>{showAnswers ? 'Ocultar Gabarito' : 'Ver Gabarito'}</span>
                        </button>

                        <button
                            type="button"
                            onClick={handleCopyQuiz}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-black bg-white hover:bg-stone-50 text-brown-800 border border-brown-200 transition-all cursor-pointer active:scale-95"
                            title="Copiar enunciados, alternativas e gabarito"
                        >
                            {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            <span>{copied ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                    </>
                )}
            </div>

            {/* Corpo: Remoção ou Lista de Questões */}
            {isRemoval ? (
                <div className="rounded-xl bg-rose-50/80 border border-rose-200 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-rose-900">
                    <Trash2 className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>
                        Pronto para remover {removeIndexes.length === 1 ? 'a questão' : 'as questões'}{' '}
                        <strong>{removeIndexes.map((n) => `#${n}`).join(', ')}</strong> do Quiz atual.
                        Clique em <strong>Aplicar no Quiz</strong> acima para confirmar na aba.
                    </span>
                </div>
            ) : (
                <div className="space-y-2.5">
                    {visibleQuestions.map((q, idx) => {
                        const displayNumber =
                            action === 'update_questions' && Number.isInteger(q.targetIndex)
                                ? q.targetIndex
                                : idx + 1;
                        const diff = DIFF_META[q.difficulty] || DIFF_META.medium;
                        const options =
                            Array.isArray(q.ordered_options) && q.ordered_options.length > 0
                                ? q.ordered_options.slice(0, 5)
                                : [q.correct_answer, ...(q.distractors || [])].slice(0, 5);

                        return (
                            <div
                                key={`${displayNumber}-${idx}`}
                                className="rounded-xl bg-white/90 border border-indigo-100 p-3 shadow-2xs"
                            >
                                <div className="flex items-start justify-between gap-2 mb-2">
                                    <div className="flex items-start gap-2 min-w-0">
                                        <span className="w-6 h-6 rounded-full bg-indigo-600 text-white text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                                            {displayNumber}
                                        </span>
                                        <p className="text-[13px] font-bold text-brown-950 leading-snug">
                                            <RenderMathOrText text={q.statement} />
                                        </p>
                                    </div>
                                    <span
                                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${diff.pill}`}
                                    >
                                        {diff.label}
                                    </span>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pl-8">
                                    {options.map((opt, oIdx) => {
                                        const isCorrect = showAnswers && opt === q.correct_answer;
                                        return (
                                            <div
                                                key={oIdx}
                                                className={`flex items-start gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors ${
                                                    isCorrect
                                                        ? 'bg-emerald-50 border-emerald-400 text-emerald-950 font-bold'
                                                        : 'bg-stone-50/70 border-stone-200/80 text-brown-800'
                                                }`}
                                            >
                                                <span
                                                    className={`w-4 h-4 rounded-full text-[10px] font-black flex items-center justify-center shrink-0 mt-0.5 ${
                                                        isCorrect
                                                            ? 'bg-emerald-500 text-white'
                                                            : 'bg-indigo-100 text-indigo-800'
                                                    }`}
                                                >
                                                    {LETTERS[oIdx] || oIdx + 1}
                                                </span>
                                                <span className="leading-snug flex-1 min-w-0">
                                                    <RenderMathOrText text={opt} />
                                                </span>
                                                {isCorrect && (
                                                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>

                                {showAnswers && q.explanation && (
                                    <p className="mt-2 ml-8 text-[11px] text-emerald-900 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-2.5 py-1">
                                        <strong>Comentário:</strong> {q.explanation}
                                    </p>
                                )}
                            </div>
                        );
                    })}

                    {questions.length > previewLimit && (
                        <button
                            type="button"
                            onClick={() => setIsExpanded((v) => !v)}
                            className="w-full py-2 px-3 rounded-xl bg-indigo-50/80 hover:bg-indigo-100/80 border border-indigo-200 text-indigo-800 text-xs font-black flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                        >
                            {isExpanded ? (
                                <>
                                    <ChevronUp className="w-4 h-4" />
                                    <span>Recolher prévia das questões</span>
                                </>
                            ) : (
                                <>
                                    <ChevronDown className="w-4 h-4" />
                                    <span>
                                        Ver mais {hiddenCount} {hiddenCount === 1 ? 'questão' : 'questões'} (todas as {questions.length})
                                    </span>
                                </>
                            )}
                        </button>
                    )}
                </div>
            )}

            {/* Dica de Ajuste pelo Chat */}
            <p className="mt-3 text-[11px] text-brown-600 leading-snug bg-amber-50/70 border border-amber-200/60 rounded-xl px-2.5 py-1.5">
                💡 <strong>Dica:</strong> Você pode ajustar este quiz conversando aqui mesmo (ex.:{' '}
                <em>"troque a questão 2 por uma mais fácil"</em>,{' '}
                <em>"adicione mais 3 questões difíceis"</em> ou{' '}
                <em>"adapte a linguagem para o 5º ano"</em>).
            </p>
        </div>
    );
};

export default ChatQuizPreview;
