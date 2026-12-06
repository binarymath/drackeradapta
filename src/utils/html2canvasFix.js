/**
 * html2canvasFix.js – Utilitários de normalização para exportação fiel (PNG e PDF)
 *
 * Resolve três limitações conhecidas do html2canvas 1.4.x em apps com Tailwind CSS:
 * 1. Tailwind Preflight define `img { display: block }`, o que quebra o cálculo de
 *    baseline tipográfica do FontMetrics do html2canvas (que insere um <img> 1x1 em
 *    `document.body`), deslocando todos os textos para baixo.
 * 2. html2canvas 1.4.x não suporta CSS `object-fit: cover | contain`, esticando
 *    imagens com proporção diferente do quadro.
 * 3. Fontes web e imagens podem ainda não estar decodificadas no instante da captura.
 */

const METRICS_STYLE_ID = 'dracker-html2canvas-metrics-fix';

/**
 * Aguarda carregamento de fontes web, imagens internas e dois frames de pintura.
 */
export const waitForExportAssets = async (rootElement) => {
    // 1. Aguarda fontes web (timeout de segurança de 2s)
    if (document.fonts && document.fonts.ready) {
        await Promise.race([
            document.fonts.ready.catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 2000)),
        ]);
    }

    // 2. Aguarda carregamento e decodificação de todas as imagens internas
    if (rootElement) {
        const images = Array.from(rootElement.querySelectorAll('img'));
        if (images.length > 0) {
            await Promise.all(
                images.map(
                    (img) =>
                        new Promise((resolve) => {
                            const finish = () => resolve();
                            const timer = setTimeout(finish, 1500);

                            const done = () => {
                                clearTimeout(timer);
                                finish();
                            };

                            if (img.complete) {
                                if (typeof img.decode === 'function') {
                                    img.decode().then(done).catch(done);
                                } else {
                                    done();
                                }
                                return;
                            }

                            img.addEventListener('load', () => {
                                if (typeof img.decode === 'function') {
                                    img.decode().then(done).catch(done);
                                } else {
                                    done();
                                }
                            }, { once: true });
                            img.addEventListener('error', done, { once: true });
                        })
                )
            );
        }
    }

    // 3. Aguarda dois frames de layout/pintura estáveis
    await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))
    );
};

/**
 * Injeta temporariamente a regra CSS no document principal para corrigir
 * o cálculo de baseline do FontMetrics do html2canvas com Tailwind Preflight.
 */
export const withHtml2CanvasFontMetricsFix = async (fn) => {
    let styleEl = document.getElementById(METRICS_STYLE_ID);
    let created = false;

    if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = METRICS_STYLE_ID;
        styleEl.textContent = `
            body > div:not(#root) > img {
                display: inline !important;
                vertical-align: baseline !important;
            }
        `;
        document.head.appendChild(styleEl);
        created = true;
    }

    try {
        return await fn();
    } finally {
        if (created && styleEl && styleEl.parentNode) {
            styleEl.parentNode.removeChild(styleEl);
        }
    }
};

/**
 * Extrai a proporção intrínseca real de um data:image/svg+xml quando disponível.
 */
const parseSvgIntrinsicSize = (src) => {
    if (!src || !src.startsWith('data:image/svg+xml')) return null;
    try {
        const commaIdx = src.indexOf(',');
        if (commaIdx === -1) return null;
        const header = src.slice(0, commaIdx);
        const payload = src.slice(commaIdx + 1);
        const svgText = header.includes(';base64')
            ? atob(payload)
            : decodeURIComponent(payload);

        const viewBoxMatch = svgText.match(/viewBox\s*=\s*["']\s*[\d.-]+[\s,]+[\d.-]+[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i);
        if (viewBoxMatch) {
            const vbW = parseFloat(viewBoxMatch[1]);
            const vbH = parseFloat(viewBoxMatch[2]);
            if (vbW > 0 && vbH > 0) {
                return { width: vbW, height: vbH };
            }
        }

        const wMatch = svgText.match(/<svg[^>]*\bwidth\s*=\s*["']([\d.]+)(?:px)?["']/i);
        const hMatch = svgText.match(/<svg[^>]*\bheight\s*=\s*["']([\d.]+)(?:px)?["']/i);
        if (wMatch && hMatch) {
            const w = parseFloat(wMatch[1]);
            const h = parseFloat(hMatch[1]);
            if (w > 0 && h > 0) {
                return { width: w, height: h };
            }
        }
    } catch {
        return null;
    }
    return null;
};

/**
 * Captura as dimensões reais das imagens com `data-image-fit` no DOM vivo
 * antes da clonagem do html2canvas.
 */
export const captureLiveImageMetrics = (rootElement) => {
    if (!rootElement) return [];
    const imgs = Array.from(rootElement.querySelectorAll('img[data-image-fit]'));

    return imgs.map((img) => {
        const fit = img.getAttribute('data-image-fit') || 'cover';
        const frame = img.parentElement;
        const frameRect = frame ? frame.getBoundingClientRect() : img.getBoundingClientRect();
        const boxWidth = frame?.clientWidth || frameRect.width || 0;
        const boxHeight = frame?.clientHeight || frameRect.height || 0;

        let naturalWidth = img.naturalWidth || 0;
        let naturalHeight = img.naturalHeight || 0;

        // Para SVG inline em data URL, prefere o viewBox real para evitar distorção 300x150
        const svgSize = parseSvgIntrinsicSize(img.currentSrc || img.src || '');
        if (svgSize) {
            naturalWidth = svgSize.width;
            naturalHeight = svgSize.height;
        }

        return {
            fit,
            naturalWidth,
            naturalHeight,
            boxWidth,
            boxHeight,
        };
    });
};

/**
 * Aplica normalizações no documento clonado pelo html2canvas:
 * - Revela wrappers de exportação ocultos (opacity: 0 -> 1 apenas no clone)
 * - Simula `object-fit: cover | contain` com posicionamento absoluto exato
 * - Remove sombras/transições externas que borram cantos arredondados
 */
export const applyTradingCardCloneFixes = (clonedDoc, targetSelectorOrId, liveImageMetrics = []) => {
    if (!clonedDoc) return;

    // 1. Garante que qualquer wrapper de âncora oculta fique 100% visível apenas no clone
    clonedDoc.querySelectorAll('[data-export-anchor-wrapper="true"]').forEach((wrapper) => {
        wrapper.style.opacity = '1';
        wrapper.style.visibility = 'visible';
    });

    // 2. Localiza a raiz clonada exata marcada para captura
    let clonedRoot = clonedDoc.querySelector('[data-h2c-capture-target="true"]');
    if (!clonedRoot && typeof targetSelectorOrId === 'string' && targetSelectorOrId) {
        clonedRoot =
            clonedDoc.getElementById(targetSelectorOrId) ||
            clonedDoc.querySelector(targetSelectorOrId);
    }
    if (!clonedRoot) {
        clonedRoot = clonedDoc.body;
    }

    // 3. Injeta estilos defensivos no documento clonado
    const cloneStyle = clonedDoc.createElement('style');
    cloneStyle.textContent = `
        .tc-card, .tc-card * {
            transition: none !important;
            animation: none !important;
            box-sizing: border-box !important;
        }
        .tc-card {
            box-shadow: none !important;
            transform: none !important;
            overflow: hidden !important;
        }
        .tc-hp-badge {
            filter: none !important;
            box-shadow: none !important;
        }
    `;
    clonedDoc.head.appendChild(cloneStyle);

    // 4. Emula object-fit (cover / contain) nas imagens de cards dentro do clone
    const clonedImgs = Array.from(clonedRoot.querySelectorAll('img[data-image-fit]'));
    clonedImgs.forEach((clonedImg, idx) => {
        const meta = liveImageMetrics[idx];
        if (!meta) return;

        const { fit, naturalWidth, naturalHeight, boxWidth, boxHeight } = meta;
        if (fit === 'fill' || !naturalWidth || !naturalHeight || !boxWidth || !boxHeight) {
            return;
        }

        const scale =
            fit === 'contain'
                ? Math.min(boxWidth / naturalWidth, boxHeight / naturalHeight)
                : Math.max(boxWidth / naturalWidth, boxHeight / naturalHeight);

        const drawW = naturalWidth * scale;
        const drawH = naturalHeight * scale;
        const left = (boxWidth - drawW) / 2;
        const top = (boxHeight - drawH) / 2;

        const frame = clonedImg.parentElement;
        if (frame) {
            frame.style.position = 'relative';
            frame.style.overflow = 'hidden';
        }

        clonedImg.style.position = 'absolute';
        clonedImg.style.left = `${left}px`;
        clonedImg.style.top = `${top}px`;
        clonedImg.style.width = `${drawW}px`;
        clonedImg.style.height = `${drawH}px`;
        clonedImg.style.maxWidth = 'none';
        clonedImg.style.maxHeight = 'none';
        clonedImg.style.objectFit = 'fill';
        clonedImg.style.margin = '0';
    });
};
