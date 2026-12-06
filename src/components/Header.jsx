import React, { useState } from 'react';
import {
    Radio,
    Key,
    CheckCircle,
    Loader2,
    Menu,
    X,
    FolderTree,
    LayoutGrid
} from 'lucide-react';

import { Button } from './ui/Button';
import { OfficialClassHeaderButton } from './header/OfficialClassHeaderButton';
import { StudentActivityHeaderButton } from './header/StudentActivityHeaderButton';

export const Header = ({
    className,
    apiKeyStatus,
    showSettings,
    setShowSettings,
    onBackup,
    onOpenBackupCenter,
    openLiveVoice,
    isLiveVoiceActive,
    onOpenDashboard,
    hideAtividadesButton
}) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    const LiveVoiceButton = ({ fullWidth = false }) => (
        <button
            type="button"
            onClick={() => {
                if (openLiveVoice) openLiveVoice();
                setIsMenuOpen(false);
            }}
            className={`flex items-center justify-center gap-1.5 px-3 lg:px-3.5 py-2 rounded-xl text-xs lg:text-sm font-black transition-all cursor-pointer whitespace-nowrap shrink-0 active:scale-95 ${
                fullWidth ? 'w-full' : ''
            } ${
                isLiveVoiceActive
                    ? 'bg-gradient-to-r from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/30 border border-emerald-400 animate-pulse'
                    : 'bg-gradient-to-r from-indigo-50 to-purple-50 hover:from-indigo-100 hover:to-purple-100 text-indigo-800 border border-indigo-200 hover:border-indigo-300 shadow-xs'
            }`}
            title="Conversa de Voz ao Vivo com o Drácker (Pergunta e Resposta)"
        >
            <Radio className={`w-4 h-4 shrink-0 ${isLiveVoiceActive ? 'text-white' : 'text-indigo-600'}`} />
            <span>{isLiveVoiceActive ? 'Drácker ao Vivo' : 'Voz ao Vivo'}</span>
            {isLiveVoiceActive && (
                <span className="w-2 h-2 rounded-full bg-white animate-ping ml-0.5" />
            )}
        </button>
    );

    return (
        <header className={`sticky top-4 z-50 no-print ${className || ''}`}>
            <div className="mx-2 sm:mx-4 md:mx-6 px-3 sm:px-4 md:px-6 h-16 flex flex-row items-center justify-between bg-white/95 backdrop-blur-md shadow-md border-2 border-slate-100 rounded-[2rem] gap-2 flex-nowrap">

                {/* Left Side: Logo & Mobile API Status */}
                <div className="flex items-center justify-between w-full md:w-auto gap-2 sm:gap-3">
                    {/* Logo Section */}
                    <div className="flex items-center gap-2.5 sm:gap-3 text-brown-900 min-w-0">
                        <img src="/dracker_character.png" alt="Drácker Logo" className="w-10 h-10 sm:w-12 sm:h-12 md:w-14 md:h-14 object-contain drop-shadow-md hover:scale-110 transition-transform duration-300 shrink-0" />
                        <div className="min-w-0">
                            <div className="flex items-center gap-2 sm:gap-2.5 flex-nowrap">
                                <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight leading-none font-handwritten truncate whitespace-nowrap">Dracker AdaptAI</h1>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <OfficialClassHeaderButton />
                                    <StudentActivityHeaderButton />
                                </div>
                            </div>
                            {/* API Status Badge - Mobile Compact */}
                            <div className="flex md:hidden mt-0.5">
                                {apiKeyStatus === 'valid' ? (
                                    <button 
                                        onClick={() => setShowSettings(true)}
                                        className="text-[10px] font-bold text-green-700 bg-green-100/70 px-2 py-0.5 rounded-full flex items-center gap-1 border border-green-300 cursor-pointer"
                                        title="Chave de API Gemini configurada"
                                    >
                                        <CheckCircle className="w-3 h-3 text-green-600" /> API OK
                                    </button>
                                ) : apiKeyStatus === 'validating' ? (
                                    <span className="text-[10px] font-bold text-yellow-700 bg-yellow-100/70 px-2 py-0.5 rounded-full flex items-center gap-1 border border-yellow-300">
                                        <Loader2 className="w-3 h-3 animate-spin text-yellow-600" /> Verificando...
                                    </span>
                                ) : (
                                    <button 
                                        onClick={() => setShowSettings(true)}
                                        className="text-[10px] font-black text-white bg-gradient-to-r from-rose-600 to-amber-600 px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-xs animate-pulse border border-rose-700 cursor-pointer active:scale-95 transition-transform"
                                        title="Clique para inserir sua Chave API Gemini"
                                    >
                                        <Key className="w-3 h-3 text-amber-200" /> Inserir Chave API
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Em telas menores/tablet portrait: Ação direta de Inserir API ao lado do Menu */}
                    <div className="flex md:hidden items-center gap-1.5 sm:gap-2">
                        {(!apiKeyStatus || apiKeyStatus === 'empty' || apiKeyStatus === 'invalid') && (
                            <button 
                                onClick={() => setShowSettings(true)}
                                className="flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-gradient-to-r from-rose-600 via-rose-500 to-amber-500 text-white font-black text-xs shadow-md shadow-rose-500/30 animate-pulse active:scale-95 transition-all border border-rose-600 cursor-pointer"
                                title="Inserir Chave de API Gemini"
                            >
                                <Key className="w-3.5 h-3.5 text-amber-200" />
                                <span>Inserir API</span>
                            </button>
                        )}
                        <button
                            className="p-2 text-brown-600 hover:bg-brown-50 rounded-lg transition-colors"
                            onClick={() => setIsMenuOpen(!isMenuOpen)}
                        >
                            {isMenuOpen ? <X size={26} /> : <Menu size={26} />}
                        </button>
                    </div>
                </div>

                {/* Right Side: Desktop & Tablet Controls & Action Buttons */}
                <div className="hidden md:flex items-center gap-1.5 lg:gap-2.5 shrink-0 flex-nowrap">
                    {/* Botão de API Key em Destaque */}
                    <button 
                        onClick={() => setShowSettings(true)}
                        className="flex items-center group relative cursor-pointer shrink-0"
                        title="Configurar Chave API Gemini"
                    >
                        {apiKeyStatus === 'valid' ? (
                            <div className="flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-full bg-green-100/60 border border-green-300 text-green-800 text-xs font-bold transition-all group-hover:bg-green-100 group-hover:border-green-400 group-hover:shadow-sm">
                                <CheckCircle className="w-3.5 h-3.5 text-green-600 shrink-0" />
                                <span className="hidden xl:inline">API OK</span>
                            </div>
                        ) : apiKeyStatus === 'validating' ? (
                            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-yellow-100/80 border border-yellow-300 text-yellow-800 text-xs font-bold shadow-xs">
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-yellow-600 shrink-0" />
                                <span className="hidden xl:inline">Verificando...</span>
                            </div>
                        ) : (
                            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-2xl bg-gradient-to-r from-rose-600 via-rose-500 to-amber-500 text-white border border-rose-400 text-xs font-black shadow-md shadow-rose-500/20 animate-pulse group-hover:animate-none group-hover:brightness-110 transition-all">
                                <Key className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                                <span className="tracking-wide hidden lg:inline">Inserir Chave API</span>
                                <span className="tracking-wide lg:hidden">API</span>
                            </div>
                        )}
                    </button>

                    {/* Conversa de Voz ao Vivo com Gemini (Pergunta e Resposta) */}
                    <div className="shrink-0">
                        <LiveVoiceButton />
                    </div>

                    <div className="w-px h-6 bg-brown-200 mx-0.5 shrink-0"></div>

                    {/* Botão Workspace sempre em linha */}
                    <Button
                        onClick={() => onOpenBackupCenter ? onOpenBackupCenter('timeline') : onBackup()}
                        variant="ghost"
                        className="group flex items-center px-3 lg:px-4 py-2 rounded-xl text-xs lg:text-sm font-black bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-sm shadow-indigo-500/20 border-b-2 border-indigo-800 hover:-translate-y-0.5 hover:shadow-md transition-all active:translate-y-0 active:border-b-0 whitespace-nowrap shrink-0"
                        title="Gerenciador de Workspace e Histórico"
                    >
                        <FolderTree className="w-4 h-4 mr-1 lg:mr-1.5 text-indigo-200 group-hover:text-white transition-all shrink-0" /> 
                        <span className="hidden sm:inline">Workspace</span>
                    </Button>

                    {!hideAtividadesButton && (
                        <button
                            onClick={onOpenDashboard}
                            className="flex items-center justify-center gap-1.5 px-3 lg:px-4 py-2 rounded-xl bg-brown-900 hover:bg-brown-950 text-white text-xs lg:text-sm font-extrabold shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all border border-brown-800 shrink-0 whitespace-nowrap group cursor-pointer"
                            title="Ver Minhas Atividades"
                        >
                            <LayoutGrid className="w-4 h-4 text-amber-300 group-hover:scale-110 transition-transform shrink-0" />
                            <span className="tracking-wide hidden xl:inline">Minhas Atividades</span>
                            <span className="tracking-wide xl:hidden">Atividades</span>
                        </button>
                    )}
                </div>

                {/* Mobile Toolbar (Collapsible Hamburger) */}
                {isMenuOpen && (
                    <div className="md:hidden w-full mt-4 flex flex-col gap-3 animate-in fade-in slide-in-from-top-4 duration-300">

                        {/* Botão Conversa de Voz ao Vivo */}
                        <div className="flex justify-center">
                            <LiveVoiceButton fullWidth />
                        </div>

                        {/* Quick Actions Grid */}
                        <div className="grid grid-cols-2 gap-2">
                            <Button 
                                variant="ghost" 
                                onClick={() => setShowSettings(!showSettings)} 
                                className={`flex-col h-auto py-2 gap-1 bg-white border shadow-sm hover:bg-brown-50 hover:border-brown-300 ${
                                    (!apiKeyStatus || apiKeyStatus === 'empty' || apiKeyStatus === 'invalid')
                                        ? 'text-rose-700 border-rose-300 bg-rose-50/70 animate-pulse'
                                        : 'text-brown-700 border-brown-100'
                                }`}
                            >
                                <Key className={`w-5 h-5 ${(!apiKeyStatus || apiKeyStatus === 'empty' || apiKeyStatus === 'invalid') ? 'text-rose-600' : 'text-amber-600'}`} />
                                <span className="text-[10px] font-black">
                                    {(!apiKeyStatus || apiKeyStatus === 'empty' || apiKeyStatus === 'invalid') ? 'Inserir API' : 'Config / API'}
                                </span>
                            </Button>

                            <Button variant="ghost" onClick={() => onOpenBackupCenter ? onOpenBackupCenter('timeline') : onBackup()} className="flex-col h-auto py-2 gap-1 text-brown-700 bg-white border border-brown-100 shadow-sm hover:bg-brown-50 hover:border-brown-300">
                                <FolderTree className="w-5 h-5 text-indigo-600" />
                                <span className="text-[10px] font-bold">Workspace</span>
                            </Button>
                        </div>
                    </div>
                )}
            </div>
        </header>
    );
};
