const STORAGE_FAVORITES = 'lectorTextos.favoriteVoices';
const STORAGE_PREFERRED = 'preferredVoiceURI';
const STORAGE_HISTORY = 'lectorTextos.history';
const STORAGE_THEME = 'lectorTextos.theme';

function getVoiceId(voice) {
    return voice.voiceURI || `${voice.name}__${voice.lang}`;
}

function getFavorites() {
    try {
        const raw = localStorage.getItem(STORAGE_FAVORITES);
        return raw ? JSON.parse(raw) : [];
    } catch {
        return [];
    }
}

function setFavorites(ids) {
    try {
        localStorage.setItem(STORAGE_FAVORITES, JSON.stringify(ids));
    } catch (_) {}
}

const EDGE_TTS_VOICES = [
    { name: 'Dalia',    lang: 'es-MX', id: 'es-MX-DaliaNeural' },
    { name: 'Jorge',    lang: 'es-MX', id: 'es-MX-JorgeNeural' },
    { name: 'Elvira',   lang: 'es-ES', id: 'es-ES-ElviraNeural' },
    { name: 'Álvaro',   lang: 'es-ES', id: 'es-ES-AlvaroNeural' },
    { name: 'Elena',    lang: 'es-AR', id: 'es-AR-ElenaNeural' },
    { name: 'Tomás',    lang: 'es-AR', id: 'es-AR-TomasNeural' },
    { name: 'Salomé',   lang: 'es-CO', id: 'es-CO-SalomeNeural' },
    { name: 'Gonzalo',  lang: 'es-CO', id: 'es-CO-GonzaloNeural' },
    { name: 'Catalina', lang: 'es-CL', id: 'es-CL-CatalinaNeural' },
    { name: 'Lorenzo',  lang: 'es-CL', id: 'es-CL-LorenzoNeural' },
    { name: 'Lucía',    lang: 'es-US', id: 'es-US-PalomaNeural' },
    { name: 'Aria',     lang: 'en-US', id: 'en-US-AriaNeural' },
    { name: 'Guy',      lang: 'en-US', id: 'en-US-GuyNeural' },
    { name: 'Sonia',    lang: 'en-GB', id: 'en-GB-SoniaNeural' },
    { name: 'Ryan',     lang: 'en-GB', id: 'en-GB-RyanNeural' },
];

const DEFAULT_NEURAL_VOICE_ID = 'es-MX-DaliaNeural';
const STORAGE_PREFERRED_NEURAL = 'preferredNeuralVoiceID';
const STORAGE_ENGINE = 'lectorTextos.engine';

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
        .replace(/[xy]/g, (c) => {
            const r = Math.random() * 16 | 0;
            const v = c === 'x' ? r : (r & 0x3 | 0x8);
            return v.toString(16);
        })
        .replace(/-/g, '');
}

function escapeXml(text) {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function splitIntoChunks(text, maxLength = 1200) {
    const paragraphs = text.split(/\n\n+/);
    const chunks = [];

    for (const para of paragraphs) {
        const trimmed = para.trim();
        if (!trimmed) continue;

        if (trimmed.length <= maxLength) {
            chunks.push(trimmed);
            continue;
        }

        const parts = trimmed.split(/(?<=[.!?…])\s+/);
        let current = '';
        for (const part of parts) {
            if (!current) {
                current = part;
            } else if (current.length + 1 + part.length <= maxLength) {
                current += ' ' + part;
            } else {
                chunks.push(current);
                current = part;
            }
        }
        if (current) chunks.push(current);
    }

    return chunks.filter(c => c.length > 0);
}

function synthesizeEdgeTTS(text, voiceId, ratePercent) {
    return new Promise((resolve, reject) => {
        const token = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
        const connId = generateUUID();
        const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?trustedclienttoken=${token}&ConnectionId=${connId}`;

        let ws;
        try {
            ws = new WebSocket(url);
        } catch (e) {
            reject(new Error('No se pudo conectar al servicio de voz.'));
            return;
        }

        ws.binaryType = 'arraybuffer';
        const audioChunks = [];
        let finished = false;

        const timeout = setTimeout(() => {
            if (!finished) {
                ws.close();
                reject(new Error('Tiempo de espera agotado para la síntesis de voz.'));
            }
        }, 20000);

        ws.onopen = () => {
            const ts = new Date().toISOString();

            ws.send([
                `X-Timestamp:${ts}`,
                'Content-Type:application/json; charset=utf-8',
                'Path:speech.config',
                '',
                JSON.stringify({
                    context: {
                        synthesis: {
                            audio: {
                                metadataoptions: {
                                    sentenceBoundaryEnabled: 'false',
                                    wordBoundaryEnabled: 'false',
                                },
                                outputFormat: 'audio-24khz-48kbitrate-mono-mp3',
                            },
                        },
                    },
                }),
            ].join('\r\n'));

            const langCode = voiceId.substring(0, 5);
            const rateStr = (ratePercent >= 0 ? '+' : '') + ratePercent + '%';
            const ssml = `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='${langCode}'><voice name='${voiceId}'><prosody rate='${rateStr}'>${escapeXml(text)}</prosody></voice></speak>`;

            ws.send([
                `X-RequestId:${generateUUID()}`,
                'Content-Type:application/ssml+xml',
                `X-Timestamp:${ts}`,
                'Path:ssml',
                '',
                ssml,
            ].join('\r\n'));
        };

        ws.onmessage = (event) => {
            if (event.data instanceof ArrayBuffer) {
                const data = new Uint8Array(event.data);
                const headerLen = (data[0] << 8) | data[1];
                const header = new TextDecoder().decode(data.slice(2, 2 + headerLen));

                if (header.includes('Path:audio')) {
                    const audio = data.slice(2 + headerLen);
                    if (audio.length > 0) audioChunks.push(audio);
                }
            } else if (typeof event.data === 'string' && event.data.includes('Path:turn.end')) {
                finished = true;
                clearTimeout(timeout);
                ws.close();

                const totalLen = audioChunks.reduce((n, c) => n + c.length, 0);
                const combined = new Uint8Array(totalLen);
                let offset = 0;
                for (const chunk of audioChunks) {
                    combined.set(chunk, offset);
                    offset += chunk.length;
                }

                resolve(new Blob([combined], { type: 'audio/mpeg' }));
            }
        };

        ws.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('Error de conexión con el servidor de síntesis.'));
        };

        ws.onclose = () => {
            clearTimeout(timeout);
            if (!finished && audioChunks.length === 0) {
                reject(new Error('Conexión cerrada prematuramente sin audio de retorno.'));
            }
        };
    });
}

class TextReader {
    constructor() {
        this.synth = window.speechSynthesis;
        this.utterance = null;
        this.isPaused = false;
        this.currentText = '';
        this.voices = [];
        this.selectedVoiceId = null;
        this.currentPlayingText = '';
        this.audioContext = null;
        this.silentAudio = null;

        // Neural engine variables (from hopeful-fermi branch)
        this.engine = localStorage.getItem(STORAGE_ENGINE) || 'local';
        this.audio = null;
        this.chunks = [];
        this.currentChunkIndex = 0;
        this.currentBlobUrl = null;
        this.stopRequested = false;

        this.initElements();
        this.initAudioElement();
        this.initTheme();
        this.initTabs();
        this.initEventListeners();
        this.checkSpeechSupport();
        this.initVoices();
        this.initMediaSession();
        this.initAudioRouting();
        this.initHistory();
        this.updateStats();
    }

    initElements() {
        // Core Inputs
        this.textInput = document.getElementById('textInput');
        this.urlInput = document.getElementById('urlInput');
        this.extractionStatus = document.getElementById('extractionStatus');
        
        // Tabs Elements
        this.tabEditBtn = document.getElementById('tabEditBtn');
        this.tabReadBtn = document.getElementById('tabReadBtn');
        this.paneEdit = document.getElementById('paneEdit');
        this.paneRead = document.getElementById('paneRead');
        this.readerCanvas = document.getElementById('readerCanvas');
        
        // Upload Elements
        this.dropZone = document.getElementById('dropZone');
        this.fileInput = document.getElementById('fileInput');
        
        // Playback controls
        this.playBtn = document.getElementById('playBtn');
        this.pauseBtn = document.getElementById('pauseBtn');
        this.stopBtn = document.getElementById('stopBtn');
        this.clearBtn = document.getElementById('clearBtn');
        this.saveTextBtn = document.getElementById('saveTextBtn');
        
        // Voice Panel controls
        this.voiceTrigger = document.getElementById('voiceTrigger');
        this.voiceTriggerLabel = document.getElementById('voiceTriggerLabel');
        this.voicePanel = document.getElementById('voicePanel');
        this.voiceSearch = document.getElementById('voiceSearch');
        this.voiceListFavorites = document.getElementById('voiceListFavorites');
        this.voiceListAll = document.getElementById('voiceListAll');
        
        // Parameters
        this.speedRange = document.getElementById('speedRange');
        this.speedValue = document.getElementById('speedValue');
        this.pitchRange = document.getElementById('pitchRange');
        this.pitchValue = document.getElementById('pitchValue');
        
        // Stats
        this.wordCountVal = document.getElementById('wordCountVal');
        this.charCountVal = document.getElementById('charCountVal');
        this.readingTimeVal = document.getElementById('readingTimeVal');
        
        // History List
        this.historyList = document.getElementById('historyList');
        
        // Theme & Miscellaneous
        this.themeToggleBtn = document.getElementById('themeToggleBtn');
        this.themeIcon = document.getElementById('themeIcon');
        this.visualizer = document.getElementById('visualizer');
        this.visualizerLabel = document.getElementById('visualizerLabel');
        this.status = document.getElementById('status');
        this.errorMessage = document.getElementById('errorMessage');
        this.openSafariBtn = document.getElementById('openSafariBtn');
        this.dismissErrorBtn = document.getElementById('dismissErrorBtn');

        // Engine Selectors
        this.engineLocalBtn = document.getElementById('engineLocalBtn');
        this.engineNeuralBtn = document.getElementById('engineNeuralBtn');
    }

    initAudioElement() {
        this.audio = document.getElementById('audioPlayer') || document.createElement('audio');
        this.audio.addEventListener('ended', () => this.onChunkEnded());
        this.audio.addEventListener('error', () => {
            if (!this.stopRequested && (this.engine === 'neural')) {
                this.showStatus('Error al reproducir el audio de red.', 'error');
                this.resetState();
            }
        });
    }

    // Theme logic
    initTheme() {
        const savedTheme = localStorage.getItem(STORAGE_THEME) || 'dark';
        if (savedTheme === 'light') {
            document.body.classList.add('theme-light');
            this.updateThemeIcon('light');
        } else {
            document.body.classList.remove('theme-light');
            this.updateThemeIcon('dark');
        }
    }

    toggleTheme() {
        const isLight = document.body.classList.toggle('theme-light');
        const nextTheme = isLight ? 'light' : 'dark';
        localStorage.setItem(STORAGE_THEME, nextTheme);
        this.updateThemeIcon(nextTheme);
        this.showStatus(`Modo ${nextTheme === 'light' ? 'claro' : 'oscuro'} activado.`, 'success');
    }

    updateThemeIcon(theme) {
        if (!this.themeIcon) return;
        if (theme === 'light') {
            // Moon icon for switching back to dark
            this.themeIcon.innerHTML = `
                <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
            `;
        } else {
            // Sun icon for switching to light
            this.themeIcon.innerHTML = `
                <circle cx="12" cy="12" r="5"></circle>
                <line x1="12" y1="1" x2="12" y2="3"></line>
                <line x1="12" y1="21" x2="12" y2="23"></line>
                <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
                <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
                <line x1="1" y1="12" x2="3" y2="12"></line>
                <line x1="21" y1="12" x2="23" y2="12"></line>
                <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
                <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
            `;
        }
    }

    // Tabs Nav logic
    initTabs() {
        if (!this.tabEditBtn || !this.tabReadBtn) return;
        
        const switchTab = (tabName) => {
            if (tabName === 'edit') {
                this.tabEditBtn.classList.add('active');
                this.tabReadBtn.classList.remove('active');
                this.paneEdit.classList.add('active');
                this.paneRead.classList.remove('active');
            } else {
                this.tabEditBtn.classList.remove('active');
                this.tabReadBtn.classList.add('active');
                this.paneEdit.classList.remove('active');
                this.paneRead.classList.add('active');
                this.renderReaderCanvas();
            }
        };

        this.tabEditBtn.addEventListener('click', () => switchTab('edit'));
        this.tabReadBtn.addEventListener('click', () => switchTab('read'));
    }

    initEventListeners() {
        // Engine controls toggle ( hopefull-fermi integration )
        if (this.engineLocalBtn && this.engineNeuralBtn) {
            const setEngine = (eng) => {
                this.stop();
                this.engine = eng;
                localStorage.setItem(STORAGE_ENGINE, eng);
                
                if (eng === 'local') {
                    this.engineLocalBtn.classList.add('active');
                    this.engineNeuralBtn.classList.remove('active');
                    this.pitchRange.disabled = false;
                } else {
                    this.engineLocalBtn.classList.remove('active');
                    this.engineNeuralBtn.classList.add('active');
                    this.pitchRange.disabled = true;
                }
                this.initVoices();
                this.renderReaderCanvas();
            };

            this.engineLocalBtn.addEventListener('click', () => setEngine('local'));
            this.engineNeuralBtn.addEventListener('click', () => setEngine('neural'));

            // Initial UI state setup for the active engine
            if (this.engine === 'neural') {
                this.engineLocalBtn.classList.remove('active');
                this.engineNeuralBtn.classList.add('active');
                this.pitchRange.disabled = true;
            }
        }

        this.playBtn.addEventListener('click', () => this.play());
        this.pauseBtn.addEventListener('click', () => this.pause());
        this.stopBtn.addEventListener('click', () => this.stop());
        this.clearBtn.addEventListener('click', () => this.clear());
        this.saveTextBtn.addEventListener('click', () => this.handleSaveText());
        
        // Text changes
        this.textInput.addEventListener('input', () => {
            this.updateStats();
            this.renderReaderCanvas();
        });
        
        // Extractor events
        this.urlInput.addEventListener('paste', (e) => this.handleUrlPaste(e));
        this.urlInput.addEventListener('input', (e) => this.handleUrlInput(e));
        this.openSafariBtn.addEventListener('click', () => this.openInSafari());
        this.dismissErrorBtn.addEventListener('click', () => this.dismissError());
        
        // Sliders events
        this.speedRange.addEventListener('input', (e) => {
            const speed = parseFloat(e.target.value);
            this.speedValue.textContent = speed.toFixed(1) + 'x';
            if (this.utterance) {
                this.utterance.rate = speed;
            }
        });
        this.pitchRange.addEventListener('input', (e) => {
            const pitch = parseFloat(e.target.value);
            this.pitchValue.textContent = pitch.toFixed(1) + 'x';
            if (this.utterance) {
                this.utterance.pitch = pitch;
            }
        });
        
        // Theme toggle
        this.themeToggleBtn.addEventListener('click', () => this.toggleTheme());

        // File drag and drop
        if (this.dropZone && this.fileInput) {
            this.dropZone.addEventListener('click', () => this.fileInput.click());
            this.fileInput.addEventListener('change', (e) => this.handleFileSelect(e));
            
            this.dropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                this.dropZone.classList.add('dragover');
            });
            this.dropZone.addEventListener('dragleave', () => {
                this.dropZone.classList.remove('dragover');
            });
            this.dropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                this.dropZone.classList.remove('dragover');
                if (e.dataTransfer.files.length) {
                    this.handleFile(e.dataTransfer.files[0]);
                }
            });
        }

        // Voice search filter
        if (this.voiceSearch) {
            this.voiceSearch.addEventListener('input', (e) => this.handleVoiceSearch(e));
        }

        // Dropdown toggle
        if (this.voiceTrigger && this.voicePanel) {
            this.voiceTrigger.addEventListener('click', (e) => {
                e.stopPropagation();
                this.toggleVoicePanel();
            });
            document.addEventListener('click', (e) => {
                if (this.voicePanel.hidden) return;
                if (!this.voiceTrigger.contains(e.target) && !this.voicePanel.contains(e.target)) {
                    this.closeVoicePanel();
                }
            });
        }

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && document.activeElement !== this.textInput && document.activeElement !== this.urlInput && document.activeElement !== this.voiceSearch) {
                e.preventDefault();
                if (this.isPaused) {
                    this.play();
                } else if (this.synth.speaking && !this.synth.paused) {
                    this.pause();
                }
            }
        });
    }

    // Drag-and-Drop file uploads
    handleFileSelect(e) {
        if (e.target.files.length) {
            this.handleFile(e.target.files[0]);
        }
    }

    handleFile(file) {
        const extension = file.name.split('.').pop().toLowerCase();
        
        if (extension === 'txt') {
            const reader = new FileReader();
            reader.onload = (e) => {
                this.textInput.value = e.target.result;
                this.updateStats();
                this.renderReaderCanvas();
                this.showStatus('Archivo de texto cargado.', 'success');
            };
            reader.readAsText(file);
        } else if (extension === 'pdf') {
            const reader = new FileReader();
            reader.onload = async (e) => {
                const arrayBuffer = e.target.result;
                try {
                    this.setExtracting(true);
                    const extractedText = await this.extractPdfFromBuffer(arrayBuffer);
                    if (extractedText && extractedText.trim()) {
                        this.textInput.value = extractedText;
                        this.updateStats();
                        this.renderReaderCanvas();
                        this.showStatus('Documento PDF cargado exitosamente.', 'success');
                    } else {
                        this.showStatus('No se pudo extraer texto de este archivo PDF.', 'error');
                    }
                } catch (err) {
                    console.error(err);
                    this.showStatus(`Error al procesar el PDF: ${err.message}`, 'error');
                } finally {
                    this.setExtracting(false);
                }
            };
            reader.readAsArrayBuffer(file);
        } else {
            this.showStatus('Formato no soportado. Por favor, sube un archivo PDF o TXT.', 'error');
        }
    }

    async extractPdfFromBuffer(arrayBuffer) {
        try {
            if (typeof pdfjsLib !== 'undefined') {
                pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            } else {
                throw new Error('PDF.js no está disponible');
            }

            const loadingTask = pdfjsLib.getDocument({
                data: arrayBuffer,
                cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
                cMapPacked: true
            });

            const pdf = await loadingTask.promise;
            let fullText = '';

            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                const page = await pdf.getPage(pageNum);
                const textContent = await page.getTextContent();

                const pageText = textContent.items
                    .map(item => item.str)
                    .join(' ')
                    .replace(/\s+/g, ' ');

                fullText += pageText + '\n\n';
            }

            return fullText.trim();
        } catch (error) {
            throw new Error(`Error al procesar PDF local: ${error.message}`);
        }
    }

    // Interactive Mode Highlighting Logic
    tokenizeText(text) {
        const tokens = [];
        let lastIndex = 0;
        // Accents, ñ, u umlaut, and letters/numbers
        const wordRegex = /[\wáéíóúÁÉÍÓÚñÑüÜ]+/g;
        let match;
        
        while ((match = wordRegex.exec(text)) !== null) {
            if (match.index > lastIndex) {
                tokens.push({
                    isWord: false,
                    text: text.substring(lastIndex, match.index)
                });
            }
            tokens.push({
                isWord: true,
                text: match[0],
                startIndex: match.index,
                endIndex: match.index + match[0].length
            });
            lastIndex = wordRegex.lastIndex;
        }
        
        if (lastIndex < text.length) {
            tokens.push({
                isWord: false,
                text: text.substring(lastIndex)
            });
        }
        return tokens;
    }

    renderReaderCanvas() {
        const text = this.textInput.value.trim();
        if (!text) {
            this.readerCanvas.innerHTML = `
                <div class="reader-empty">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="12" cy="12" r="10"></circle>
                        <polygon points="10 8 16 12 10 16 10 8"></polygon>
                    </svg>
                    <p>Escribe texto y presiona "Reproducir" para activar el Modo Enfoque.</p>
                </div>
            `;
            return;
        }

        if (this.engine === 'local') {
            const tokens = this.tokenizeText(text);
            const html = tokens.map(token => {
                if (token.isWord) {
                    return `<span class="reader-word" id="word-${token.startIndex}" data-start="${token.startIndex}" data-end="${token.endIndex}">${token.text}</span>`;
                } else {
                    return token.text
                        .replace(/&/g, '&amp;')
                        .replace(/</g, '&lt;')
                        .replace(/>/g, '&gt;')
                        .replace(/\n/g, '<br>');
                }
            }).join('');
            
            this.readerCanvas.innerHTML = html;
        } else {
            // Neural Engine formatting: pre-split by sentence chunks
            this.chunks = splitIntoChunks(text);
            const html = this.chunks.map((chunk, index) => {
                return `<span class="reader-word" id="chunk-${index}">${chunk.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span>`;
            }).join('<br><br>');
            
            this.readerCanvas.innerHTML = html;
        }
    }

    highlightWord(charIndex) {
        if (!this.readerCanvas) return;
        
        // Exact position lookup
        let activeSpan = document.getElementById(`word-${charIndex}`);
        
        // Range position search fallback
        if (!activeSpan) {
            const spans = this.readerCanvas.querySelectorAll('.reader-word');
            for (const span of spans) {
                const start = parseInt(span.getAttribute('data-start'));
                const end = parseInt(span.getAttribute('data-end'));
                if (charIndex >= start && charIndex < end) {
                    activeSpan = span;
                    break;
                }
            }
        }
        
        if (activeSpan) {
            this.readerCanvas.querySelectorAll('.reader-word.active').forEach(el => el.classList.remove('active'));
            activeSpan.classList.add('active');
            
            // Smoothly center the active word
            activeSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    // History log logic
    initHistory() {
        this.renderHistory();
    }

    handleSaveText() {
        const text = this.textInput.value.trim();
        if (!text) {
            this.showStatus('No hay texto para guardar.', 'error');
            return;
        }
        
        const title = text.split('\n')[0].substring(0, 30) + (text.length > 30 ? '...' : '');
        const id = Date.now().toString();
        const timestamp = new Date().toLocaleDateString();
        
        const item = { id, title, text, timestamp };
        
        try {
            const history = this.getHistoryArray();
            const filtered = history.filter(h => h.text !== text);
            filtered.unshift(item);
            if (filtered.length > 10) filtered.pop();
            localStorage.setItem(STORAGE_HISTORY, JSON.stringify(filtered));
            
            this.renderHistory();
            this.showStatus('Texto guardado en el historial.', 'success');
        } catch (e) {
            this.showStatus('No se pudo guardar el texto.', 'error');
        }
    }

    getHistoryArray() {
        try {
            const raw = localStorage.getItem(STORAGE_HISTORY);
            return raw ? JSON.parse(raw) : [];
        } catch {
            return [];
        }
    }

    renderHistory() {
        if (!this.historyList) return;
        
        const history = this.getHistoryArray();
        
        if (history.length === 0) {
            this.historyList.innerHTML = '<div class="history-empty">No hay textos guardados todavía</div>';
            return;
        }
        
        this.historyList.innerHTML = '';
        
        history.forEach(item => {
            const element = document.createElement('div');
            element.className = 'history-item';
            element.addEventListener('click', (e) => {
                if (e.target.closest('.history-item-delete')) return;
                this.loadHistoryItem(item);
            });
            
            const details = document.createElement('div');
            details.className = 'history-item-details';
            
            const title = document.createElement('span');
            title.className = 'history-item-title';
            title.textContent = item.title;
            
            const meta = document.createElement('span');
            meta.className = 'history-item-meta';
            meta.textContent = `${item.timestamp} • ${item.text.split(/\s+/).length} pal`;
            
            details.appendChild(title);
            details.appendChild(meta);
            
            const delBtn = document.createElement('button');
            delBtn.className = 'history-item-delete';
            delBtn.setAttribute('aria-label', 'Eliminar texto');
            delBtn.innerHTML = `
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
            `;
            delBtn.addEventListener('click', () => this.deleteHistoryItem(item.id));
            
            element.appendChild(details);
            element.appendChild(delBtn);
            
            this.historyList.appendChild(element);
        });
    }

    loadHistoryItem(item) {
        this.textInput.value = item.text;
        this.updateStats();
        this.renderReaderCanvas();
        this.showStatus('Texto cargado del historial.', 'success');
        
        // Auto navigate to Editor tab
        if (this.tabEditBtn) {
            this.tabEditBtn.click();
        }
    }

    deleteHistoryItem(id) {
        try {
            let history = this.getHistoryArray();
            history = history.filter(h => h.id !== id);
            localStorage.setItem(STORAGE_HISTORY, JSON.stringify(history));
            this.renderHistory();
            this.showStatus('Texto eliminado del historial.', 'success');
        } catch (_) {}
    }

    // Voice search and panel controls
    toggleVoicePanel() {
        if (this.voicePanel.hidden) {
            this.voicePanel.hidden = false;
            this.voiceTrigger.setAttribute('aria-expanded', 'true');
            if (this.voiceSearch) {
                this.voiceSearch.value = '';
                this.voiceSearch.focus();
                this.handleVoiceSearch({ target: { value: '' } });
            }
        } else {
            this.closeVoicePanel();
        }
    }

    closeVoicePanel() {
        this.voicePanel.hidden = true;
        this.voiceTrigger.setAttribute('aria-expanded', 'false');
    }

    handleVoiceSearch(e) {
        const query = e.target.value.toLowerCase().trim();
        const items = this.voicePanel.querySelectorAll('.voice-item');
        
        items.forEach(item => {
            const label = item.querySelector('.voice-item-label').textContent.toLowerCase();
            if (label.includes(query)) {
                item.style.display = 'flex';
            } else {
                item.style.display = 'none';
            }
        });

        // Hide titles of sections if empty
        const favoritesList = this.voiceListFavorites;
        const allList = this.voiceListAll;
        
        const hasVisibleFavorites = Array.from(favoritesList.children).some(child => child.style.display !== 'none');
        const hasVisibleAll = Array.from(allList.children).some(child => child.style.display !== 'none');
        
        const favoritesSection = favoritesList.closest('.voice-section');
        const allSection = allList.closest('.voice-section');
        
        if (favoritesSection) {
            favoritesSection.style.display = hasVisibleFavorites ? 'block' : 'none';
        }
        if (allSection) {
            allSection.style.display = hasVisibleAll ? 'block' : 'none';
        }
    }

    checkSpeechSupport() {
        if (!('speechSynthesis' in window)) {
            this.showStatus('Tu navegador no soporta la síntesis de voz.', 'error');
            this.playBtn.disabled = true;
            return false;
        }
        return true;
    }

    initVoices() {
        if (this.engine === 'local') {
            if (!this.checkSpeechSupport() || !this.voiceTriggerLabel) return;

            const populateVoices = () => {
                const voices = this.synth.getVoices();
                if (!voices || voices.length === 0) {
                    this.voiceTriggerLabel.textContent = 'Cargando voces...';
                    return;
                }

                this.voices = voices
                    .slice()
                    .sort((a, b) => a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));

                const favorites = getFavorites();
                this.selectedVoiceId = localStorage.getItem(STORAGE_PREFERRED) || null;

                const favoriteVoices = this.voices.filter((v) => favorites.includes(getVoiceId(v)));
                const hasFavorites = favoriteVoices.length > 0;

                if (!this.selectedVoiceId && favoriteVoices.length) {
                    this.selectedVoiceId = getVoiceId(favoriteVoices[0]);
                    localStorage.setItem(STORAGE_PREFERRED, this.selectedVoiceId);
                }
                if (!this.selectedVoiceId) {
                    const firstEs = this.voices.find((v) => v.lang.toLowerCase().startsWith('es'));
                    this.selectedVoiceId = firstEs ? getVoiceId(firstEs) : getVoiceId(this.voices[0]);
                    localStorage.setItem(STORAGE_PREFERRED, this.selectedVoiceId);
                }

                this.updateVoiceTriggerLabel();

                const favoritesSection = this.voiceListFavorites.closest('.voice-section');
                if (favoritesSection) {
                    if (hasFavorites) {
                        favoritesSection.classList.remove('voice-section-empty');
                        favoritesSection.style.display = 'block';
                    } else {
                        favoritesSection.classList.add('voice-section-empty');
                        favoritesSection.style.display = 'none';
                    }
                }

                this.voiceListFavorites.innerHTML = '';
                this.voiceListAll.innerHTML = '';

                favoriteVoices.forEach((voice) => {
                    this.voiceListFavorites.appendChild(
                        this.createVoiceItem(voice, true)
                    );
                });

                this.voices.forEach((voice) => {
                    this.voiceListAll.appendChild(
                        this.createVoiceItem(voice, favorites.includes(getVoiceId(voice)))
                    );
                });
            };

            populateVoices();
            if (typeof this.synth.onvoiceschanged !== 'undefined') {
                this.synth.onvoiceschanged = populateVoices;
            }
        } else {
            // Neural Engine voices initialization
            const saved = localStorage.getItem(STORAGE_PREFERRED_NEURAL);
            const isValidVoice = EDGE_TTS_VOICES.some(v => v.id === saved);
            this.selectedVoiceId = isValidVoice ? saved : DEFAULT_NEURAL_VOICE_ID;

            const favorites = getFavorites();
            const favoriteVoices = EDGE_TTS_VOICES.filter(v => favorites.includes(v.id));
            const hasFavorites = favoriteVoices.length > 0;

            const favoritesSection = this.voiceListFavorites.closest('.voice-section');
            if (favoritesSection) {
                if (hasFavorites) {
                    favoritesSection.classList.remove('voice-section-empty');
                    favoritesSection.style.display = 'block';
                } else {
                    favoritesSection.classList.add('voice-section-empty');
                    favoritesSection.style.display = 'none';
                }
            }

            this.voiceListFavorites.innerHTML = '';
            this.voiceListAll.innerHTML = '';

            favoriteVoices.forEach(v => {
                this.voiceListFavorites.appendChild(this.createVoiceItem(v, true));
            });

            EDGE_TTS_VOICES.forEach(v => {
                this.voiceListAll.appendChild(this.createVoiceItem(v, favorites.includes(v.id)));
            });

            this.updateVoiceTriggerLabel();
        }
    }

    createVoiceItem(voice, isFavorite) {
        const id = (this.engine === 'local') ? getVoiceId(voice) : voice.id;
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'voice-item';
        item.setAttribute('data-voice-id', id);

        const star = document.createElement('span');
        star.className = 'voice-item-star' + (isFavorite ? ' is-favorite' : '');
        star.setAttribute('role', 'button');
        star.setAttribute('aria-label', isFavorite ? 'Quitar de favoritas' : 'Agregar a favoritas');
        star.textContent = isFavorite ? '★' : '☆';
        star.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.toggleFavorite(id);
        });

        const label = document.createElement('span');
        label.className = 'voice-item-label';
        label.textContent = (this.engine === 'local') ? `${voice.name} (${voice.lang})` : `${voice.name} (${voice.lang})`;

        item.appendChild(star);
        item.appendChild(label);

        item.addEventListener('click', (e) => {
            if (e.target.classList.contains('voice-item-star')) return;
            this.selectVoice(id);
            this.closeVoicePanel();
        });

        return item;
    }

    toggleFavorite(voiceId) {
        let fav = getFavorites();
        if (fav.includes(voiceId)) {
            fav = fav.filter((id) => id !== voiceId);
        } else {
            fav = [...fav, voiceId];
        }
        setFavorites(fav);
        this.initVoices();
    }

    selectVoice(voiceId) {
        this.selectedVoiceId = voiceId;
        if (this.engine === 'local') {
            localStorage.setItem(STORAGE_PREFERRED, voiceId);
        } else {
            localStorage.setItem(STORAGE_PREFERRED_NEURAL, voiceId);
        }
        this.updateVoiceTriggerLabel();
        this.showStatus('Voz seleccionada.', 'success');
    }

    updateVoiceTriggerLabel() {
        if (!this.voiceTriggerLabel) return;
        
        if (this.engine === 'local') {
            if (!this.selectedVoiceId || !this.voices.length) {
                this.voiceTriggerLabel.textContent = 'Elegir voz';
                return;
            }
            const voice = this.voices.find((v) => getVoiceId(v) === this.selectedVoiceId);
            this.voiceTriggerLabel.textContent = voice
                ? `${voice.name} (${voice.lang})`
                : 'Elegir voz';
        } else {
            if (!this.selectedVoiceId) {
                this.voiceTriggerLabel.textContent = 'Elegir voz';
                return;
            }
            const voice = EDGE_TTS_VOICES.find(v => v.id === this.selectedVoiceId);
            this.voiceTriggerLabel.textContent = voice 
                ? `${voice.name} (${voice.lang})` 
                : 'Elegir voz';
        }
    }

    initMediaSession() {
        if (!('mediaSession' in navigator)) {
            console.log('MediaSession API no disponible');
            return;
        }

        const mediaSession = navigator.mediaSession;
        try {
            mediaSession.setActionHandler('play', () => this.play());
            mediaSession.setActionHandler('pause', () => this.pause());
            mediaSession.setActionHandler('stop', () => this.stop());
            mediaSession.setActionHandler('seekbackward', null);
            mediaSession.setActionHandler('seekforward', null);
            mediaSession.setActionHandler('seekto', null);
            mediaSession.setActionHandler('previoustrack', null);
            mediaSession.setActionHandler('nexttrack', null);
        } catch (error) {
            console.log('Error al configurar MediaSession:', error);
        }
    }

    updateMediaSessionMetadata(text = null) {
        if (!('mediaSession' in navigator)) return;

        const displayText = text || this.currentPlayingText || 'Lector de Textos';
        const voice = this.voices.find((v) => getVoiceId(v) === this.selectedVoiceId);
        const voiceName = voice ? voice.name : 'Voz del sistema';

        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: displayText.length > 100 ? displayText.substring(0, 97) + '...' : displayText,
                artist: voiceName,
                album: 'Lector de Textos Pro',
                artwork: [
                    { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: './icon-512.png', sizes: '512x512', type: 'image/png' }
                ]
            });
        } catch (error) {
            console.log('Error al actualizar metadatos de MediaSession:', error);
        }
    }

    updateMediaSessionState(state) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.playbackState = state;
        } catch (error) {
            console.log('Error al actualizar estado de MediaSession:', error);
        }
    }

    initAudioRouting() {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) {
                this.audioContext = new AudioContext();
                const oscillator = this.audioContext.createOscillator();
                const gainNode = this.audioContext.createGain();
                oscillator.frequency.value = 0;
                gainNode.gain.value = 0;
                oscillator.connect(gainNode);
                gainNode.connect(this.audioContext.destination);
                this.silentAudio = { oscillator, gainNode };
            }
        } catch (error) {
            console.log('No se pudo inicializar el contexto de audio:', error);
        }
    }

    activateAudioContext() {
        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume().catch(err => {
                console.log('Error al reactivar contexto de audio:', err);
            });
        }
        if (this.silentAudio && this.audioContext) {
            try {
                if (this.audioContext.state !== 'closed') {
                    this.silentAudio.oscillator.start(0);
                }
            } catch (e) {}
        }
    }

    deactivateAudioContext() {
        if (this.silentAudio && this.silentAudio.oscillator) {
            try {
                this.silentAudio.oscillator.stop();
                this.initAudioRouting();
            } catch (e) {}
        }
    }

    showStatus(message, type = '') {
        if (!this.status) return;
        this.status.textContent = message;
        this.status.className = 'status' + (type ? ' ' + type : '') + (message ? ' active' : '');
        
        if (message) {
            clearTimeout(this.statusTimeout);
            this.statusTimeout = setTimeout(() => {
                if (this.status.textContent === message) {
                    this.status.textContent = '';
                    this.status.className = 'status';
                }
            }, 3000);
        }
    }

    setVisualizerActive(active, labelText = '') {
        if (!this.visualizer) return;
        if (active) {
            this.visualizer.classList.add('playing');
        } else {
            this.visualizer.classList.remove('playing');
        }
        if (labelText && this.visualizerLabel) {
            this.visualizerLabel.textContent = labelText;
        }
    }

    updateStats() {
        const text = this.textInput.value.trim();
        const charCount = text.length;
        const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;
        
        // Reading speed: 200 words per minute
        const readingTime = Math.ceil(wordCount / 200);
        
        if (this.charCountVal) this.charCountVal.textContent = charCount;
        if (this.wordCountVal) this.wordCountVal.textContent = wordCount;
        if (this.readingTimeVal) this.readingTimeVal.textContent = readingTime + ' min';
    }

    play() {
        const text = this.textInput.value.trim();
        
        if (!text) {
            this.showStatus('Por favor, ingresa algún texto para leer.', 'error');
            return;
        }

        // Auto navigate to Focus Reader Mode
        if (this.tabReadBtn) {
            this.tabReadBtn.click();
        }

        // Engine 2: Neural (Microsoft Edge TTS WebSocket Stream)
        if (this.engine === 'neural') {
            if (this.isPaused) {
                this.audio.play();
                this.isPaused = false;
                this.updateButtons();
                this.updateMediaSessionState('playing');
                this.setVisualizerActive(true, 'Leyendo (Neural)...');
                this.showStatus('Reanudando lectura...', 'info');
                return;
            }

            this.resetState();
            this.chunks = splitIntoChunks(text);

            if (this.chunks.length === 0) {
                this.showStatus('No hay texto para leer.', 'error');
                return;
            }

            // Save state
            this.currentPlayingText = text;
            this.currentText = text;

            // Render Reader Canvas (sentence chunks in neural mode)
            this.renderReaderCanvas();

            this.isPlaying = true;
            this.stopRequested = false;
            this.updateButtons();
            this.updateMediaSessionMetadata(text);
            this.updateMediaSessionState('playing');

            this.playChunk(0);
            return;
        }

        // Engine 1: Local (Native System SpeechSynthesis)
        if (this.isPaused && this.utterance) {
            this.synth.resume();
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('playing');
            this.setVisualizerActive(true, 'Leyendo (Local)...');
            this.showStatus('Reanudando lectura...', 'info');
            return;
        }

        // Stop any previous reading
        this.synth.cancel();

        // Save state
        this.currentPlayingText = text;
        this.currentText = text;

        // Render Reader Spans (individual word spans in local mode)
        this.renderReaderCanvas();

        // Create utterance
        this.utterance = new SpeechSynthesisUtterance(text);
        
        // Set voice
        const voices = this.voices.length ? this.voices : this.synth.getVoices();
        let selectedVoice = null;

        if (voices && voices.length && this.selectedVoiceId) {
            selectedVoice = voices.find((v) => getVoiceId(v) === this.selectedVoiceId);
        }
        if (!selectedVoice && voices && voices.length) {
            selectedVoice = voices.find((v) => v.lang.toLowerCase().startsWith('es')) || voices[0];
        }

        if (selectedVoice) {
            this.utterance.voice = selectedVoice;
            this.utterance.lang = selectedVoice.lang;
        } else {
            this.utterance.lang = 'es-ES';
        }

        // Set properties
        this.utterance.rate = parseFloat(this.speedRange.value);
        this.utterance.pitch = parseFloat(this.pitchRange.value);
        this.utterance.volume = 1;

        // Audio activation
        this.activateAudioContext();

        // Metadata Session
        this.updateMediaSessionMetadata(text);
        this.updateMediaSessionState('playing');

        // Events listeners
        this.utterance.onstart = () => {
            this.showStatus('Leyendo (Local)...', 'info');
            this.updateButtons();
            this.updateMediaSessionState('playing');
            this.setVisualizerActive(true, 'Leyendo (Local)...');
            this.activateAudioContext();
        };

        this.utterance.onboundary = (event) => {
            if (event.name === 'word') {
                this.highlightWord(event.charIndex);
            }
        };

        this.utterance.onend = () => {
            this.showStatus('Lectura completada.', 'success');
            this.utterance = null;
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('none');
            this.setVisualizerActive(false, 'Listo para leer');
            
            // Clear highlights
            if (this.readerCanvas) {
                this.readerCanvas.querySelectorAll('.reader-word.active').forEach(el => el.classList.remove('active'));
            }

            setTimeout(() => {
                if (!this.synth.speaking) {
                    this.deactivateAudioContext();
                }
            }, 500);
        };

        this.utterance.onerror = (event) => {
            // "interrupted" is raised on manual stops, don't flag as error
            if (event.error !== 'interrupted') {
                this.showStatus('Error al leer el texto: ' + event.error, 'error');
            }
            this.utterance = null;
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('none');
            this.setVisualizerActive(false, 'Lectura detenida');
            this.deactivateAudioContext();
        };

        // Start Speech
        this.synth.speak(this.utterance);
        this.updateButtons();
    }

    async playChunk(index) {
        if (this.stopRequested || index >= this.chunks.length) {
            if (!this.stopRequested) {
                this.showStatus('Lectura completada.', 'success');
                this.resetState();
            }
            return;
        }

        this.currentChunkIndex = index;
        const total = this.chunks.length;
        this.setVisualizerActive(true, `Generando audio (${index + 1}/${total})...`);
        this.showStatus(
            total > 1 ? `Generando audio... (${index + 1}/${total})` : 'Generando audio...',
            'info'
        );

        try {
            // Speed factor: speed range 0.5 to 2.0. Web Speech matches Edge speech percent nicely.
            const ratePercent = Math.round((parseFloat(this.speedRange.value) - 1) * 100);
            
            const blob = await synthesizeEdgeTTS(
                this.chunks[index],
                this.selectedVoiceId,
                ratePercent
            );

            if (this.stopRequested) return;

            if (this.currentBlobUrl) {
                URL.revokeObjectURL(this.currentBlobUrl);
            }
            this.currentBlobUrl = URL.createObjectURL(blob);
            this.audio.src = this.currentBlobUrl;

            this.showStatus(
                total > 1 ? `Leyendo... (${index + 1}/${total})` : 'Leyendo...',
                'info'
            );
            this.setVisualizerActive(true, `Leyendo (${index + 1}/${total})...`);
            
            // Highlight current chunk
            this.highlightChunk(index);

            await this.audio.play();
        } catch (err) {
            if (this.stopRequested) return;
            console.error('Edge TTS error:', err);
            this.showStatus('Error: ' + err.message, 'error');
            this.resetState();
        }
    }

    onChunkEnded() {
        if (this.stopRequested || !this.isPlaying) return;
        const next = this.currentChunkIndex + 1;
        if (next < this.chunks.length) {
            this.playChunk(next);
        } else {
            this.showStatus('Lectura completada.', 'success');
            this.resetState();
        }
    }

    highlightChunk(index) {
        if (!this.readerCanvas) return;
        const activeSpan = document.getElementById(`chunk-${index}`);
        if (activeSpan) {
            this.readerCanvas.querySelectorAll('.reader-word.active').forEach(el => el.classList.remove('active'));
            activeSpan.classList.add('active');
            activeSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }

    pause() {
        if (this.engine === 'local') {
            if (this.synth.speaking && !this.synth.paused) {
                this.synth.pause();
                this.isPaused = true;
                this.showStatus('Pausado', 'info');
                this.updateButtons();
                this.updateMediaSessionState('paused');
                this.setVisualizerActive(false, 'Pausado');
            }
        } else {
            if (this.isPlaying && !this.isPaused) {
                this.audio.pause();
                this.isPaused = true;
                this.updateButtons();
                this.updateMediaSessionState('paused');
                this.setVisualizerActive(false, 'Pausado');
                this.showStatus('Pausado', 'info');
            }
        }
    }

    stop() {
        if (this.engine === 'local') {
            this.synth.cancel();
            this.utterance = null;
            this.isPaused = false;
            this.currentPlayingText = '';
            this.showStatus('Lectura detenida.', 'info');
            this.updateButtons();
            this.updateMediaSessionState('none');
            this.setVisualizerActive(false, 'Listo para leer');
            this.deactivateAudioContext();
            
            if (this.readerCanvas) {
                this.readerCanvas.querySelectorAll('.reader-word.active').forEach(el => el.classList.remove('active'));
            }
        } else {
            this.stopRequested = true;
            this.resetState();
            this.showStatus('Lectura detenida.', 'info');
        }
    }

    resetState() {
        this.isPlaying = false;
        this.isPaused = false;
        this.chunks = [];
        this.currentChunkIndex = 0;

        if (this.audio) {
            this.audio.pause();
            this.audio.src = '';
        }

        if (this.currentBlobUrl) {
            URL.revokeObjectURL(this.currentBlobUrl);
            this.currentBlobUrl = null;
        }

        this.updateButtons();
        this.updateMediaSessionState('none');
        this.setVisualizerActive(false, 'Listo para leer');
        
        if (this.readerCanvas) {
            this.readerCanvas.querySelectorAll('.reader-word.active').forEach(el => el.classList.remove('active'));
        }
    }

    clear() {
        this.stop();
        this.textInput.value = '';
        this.urlInput.value = '';
        this.speedRange.value = '1';
        this.speedValue.textContent = '1.0x';
        this.pitchRange.value = '1';
        this.pitchValue.textContent = '1.0x';
        this.dismissError();
        this.updateStats();
        this.renderReaderCanvas();
        this.showStatus('Todo limpio.', 'success');
        
        // Go back to edit pane on clearing
        if (this.tabEditBtn) {
            this.tabEditBtn.click();
        }
    }

    handleUrlPaste(e) {
        setTimeout(() => {
            this.checkAndExtractUrl();
        }, 100);
    }

    handleUrlInput(e) {
        clearTimeout(this.urlInputTimeout);
        this.urlInputTimeout = setTimeout(() => {
            this.checkAndExtractUrl();
        }, 1000);
    }

    checkAndExtractUrl() {
        const url = this.urlInput.value.trim();
        if (!url) return;

        if (this.isValidUrl(url)) {
            this.extractText();
        } else {
            this.showStatus('URL inválida. Debe empezar con http:// o https://', 'error');
        }
    }

    async extractText() {
        const url = this.urlInput.value.trim();

        if (!url) {
            this.showStatus('Por favor, ingresa una URL.', 'error');
            return;
        }

        if (!this.isValidUrl(url)) {
            this.showStatus('URL inválida. Asegúrate de incluir http:// o https://', 'error');
            return;
        }

        this.setExtracting(true);

        try {
            let extractedText = '';

            if (this.isPdfUrl(url)) {
                extractedText = await this.extractPdfText(url);
            } else {
                extractedText = await this.extractWebText(url);
            }

            if (extractedText && extractedText.trim()) {
                this.textInput.value = extractedText.trim();
                this.updateStats();
                this.renderReaderCanvas();
                this.showStatus('Texto extraído correctamente.', 'success');
            } else {
                this.showStatus('No se pudo extraer texto de la URL.', 'error');
            }
        } catch (error) {
            console.error('Error al extraer texto:', error);

            if (this.isBlockingError(error)) {
                this.showExtractionError();
            } else {
                this.showStatus(`Error al extraer texto: ${error.message}`, 'error');
            }
        } finally {
            this.setExtracting(false);
        }
    }

    isValidUrl(string) {
        try {
            const url = new URL(string);
            return url.protocol === 'http:' || url.protocol === 'https:';
        } catch (_) {
            return false;
        }
    }

    isPdfUrl(url) {
        return url.toLowerCase().includes('.pdf') || url.toLowerCase().endsWith('.pdf');
    }

    async extractWebText(url) {
        const jinaUrl = `https://r.jina.ai/${url}`;

        const response = await fetch(jinaUrl, {
            method: 'GET',
            headers: {
                'User-Agent': 'Mozilla/5.0 (compatible; LectorTextos/1.0)',
            }
        });

        if (!response.ok) {
            throw new Error(`Error HTTP: ${response.status}`);
        }

        const text = await response.text();
        return text;
    }

    async extractPdfText(url) {
        try {
            if (typeof pdfjsLib !== 'undefined') {
                pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
            } else {
                throw new Error('PDF.js no está disponible');
            }

            const loadingTask = pdfjsLib.getDocument({
                url: url,
                cMapUrl: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/cmaps/',
                cMapPacked: true
            });

            const pdf = await loadingTask.promise;
            let fullText = '';

            for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                const page = await pdf.getPage(pageNum);
                const textContent = await page.getTextContent();

                const pageText = textContent.items
                    .map(item => item.str)
                    .join(' ')
                    .replace(/\s+/g, ' ');

                fullText += pageText + '\n\n';
            }

            return fullText.trim();
        } catch (error) {
            throw new Error(`Error al procesar PDF: ${error.message}`);
        }
    }

    setExtracting(isExtracting) {
        this.urlInput.disabled = isExtracting;

        if (isExtracting) {
            this.extractionStatus.hidden = false;
            this.showStatus('Extrayendo texto...', 'info');
        } else {
            this.extractionStatus.hidden = true;
        }
    }

    isBlockingError(error) {
        const errorMessage = error.message.toLowerCase();
        return (
            errorMessage.includes('403') ||
            errorMessage.includes('forbidden') ||
            errorMessage.includes('429') ||
            errorMessage.includes('too many requests') ||
            errorMessage.includes('blocked') ||
            errorMessage.includes('network') ||
            errorMessage.includes('failed to fetch')
        );
    }

    showExtractionError() {
        this.dismissError();
        this.errorMessage.hidden = false;
        this.showStatus('', '');
    }

    dismissError() {
        if (this.errorMessage) {
            this.errorMessage.hidden = true;
        }
    }

    openInSafari() {
        const url = this.urlInput.value.trim();
        if (url && this.isValidUrl(url)) {
            window.open(url, '_blank');
        }
    }

    updateButtons() {
        const isSpeaking = this.synth.speaking && !this.synth.paused;
        const isPaused = this.synth.speaking && this.synth.paused;

        this.playBtn.disabled = isSpeaking;
        this.pauseBtn.disabled = !isSpeaking && !isPaused;
        this.stopBtn.disabled = !this.synth.speaking;
        
        if (isSpeaking) {
            this.playBtn.querySelector('span').textContent = 'Leyendo';
        } else if (isPaused) {
            this.playBtn.querySelector('span').textContent = 'Reanudar';
            this.playBtn.disabled = false;
        } else {
            this.playBtn.querySelector('span').textContent = 'Leer';
        }
    }
}

// Initialize when DOM is fully loaded
document.addEventListener('DOMContentLoaded', () => {
    new TextReader();
});
