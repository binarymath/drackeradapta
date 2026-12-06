/**
 * imageExportHelper.js – Motor de exportação de imagens em alta resolução (PNG)
 * 
 * Permite salvar cards colecionáveis individuais ou conjuntos em formato PNG cristalino (3x / 300 DPI),
 * ideal para impressão fotográfica, envio no WhatsApp e uso em redes sociais.
 */

import { toast } from '../components/ui/Toast';
import {
    waitForExportAssets,
    withHtml2CanvasFontMetricsFix,
    captureLiveImageMetrics,
    applyTradingCardCloneFixes,
} from './html2canvasFix';

/**
 * Exporta qualquer elemento DOM para um arquivo PNG em alta resolução.
 * 
 * @param {HTMLElement|string} elementOrId - Elemento DOM ou ID do elemento
 * @param {string} filename - Nome do arquivo desejado
 * @param {Object} options - Opções adicionais (scale, backgroundColor, etc.)
 */
export const exportElementToPng = async (elementOrId, filename = 'card', options = {}) => {
    const rawElement = typeof elementOrId === 'string' ? document.getElementById(elementOrId) : elementOrId;
    if (!rawElement) {
        toast('Erro: Card não encontrado para gerar imagem.');
        return;
    }

    const safeTitle = (filename || 'card')
        .replace(/[/\\?%*:|"<>]/g, '-')
        .replace(/\s+/g, '_')
        .trim();
    const cleanFilename = safeTitle.toLowerCase().endsWith('.png') ? safeTitle : `${safeTitle}.png`;

    toast('Gerando imagem PNG em alta resolução...');

    rawElement.setAttribute('data-h2c-capture-target', 'true');
    try {
        // Aguarda fontes web, decodificação de imagens e estabilidade de layout
        await waitForExportAssets(rawElement);

        const rect = rawElement.getBoundingClientRect();
        const captureWidth = options.width || Math.round(rect.width) || rawElement.offsetWidth || 320;
        const captureHeight = options.height || Math.round(rect.height) || rawElement.offsetHeight || 440;
        const liveImageMetrics = captureLiveImageMetrics(rawElement);

        const html2canvas = (await import('html2canvas')).default || (await import('html2canvas'));

        // Escala padrão 3x para nitidez 300 DPI cristalina
        const scale = options.scale || 3;

        const canvas = await withHtml2CanvasFontMetricsFix(() =>
            html2canvas(rawElement, {
                scale,
                useCORS: true,
                logging: false,
                backgroundColor: options.backgroundColor !== undefined ? options.backgroundColor : null, // transparente por padrão
                width: captureWidth,
                height: captureHeight,
                scrollX: 0,
                scrollY: 0,
                onclone: (clonedDoc) => {
                    applyTradingCardCloneFixes(clonedDoc, rawElement.id, liveImageMetrics);
                },
            })
        );

        // Cria o link de download
        const dataUrl = canvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = cleanFilename;
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        toast('Imagem PNG salva com sucesso!');
    } catch (err) {
        console.error('[exportElementToPng] Erro ao salvar PNG:', err);
        toast('Erro ao gerar imagem PNG. Tente novamente.');
    } finally {
        rawElement.removeAttribute('data-h2c-capture-target');
    }
};
