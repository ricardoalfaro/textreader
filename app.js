const STORAGE_FAVORITES = 'lectorTextos.favoriteVoices';
const STORAGE_PREFERRED = 'preferredVoiceURI';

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

const DEFAULT_VOICE_ID = 'es-MX-DaliaNeural';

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

function generateUUID() {
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'
        .replace(/[xy]/g, (c) => {
            const r = Math.random() * 16 | 0;
            return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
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

// Splits text into chunks that Edge TTS can handle comfortably.
function splitIntoChunks(text, maxLength = 1500) {
    const paragraphs = text.split(/\n\n+/);
    const chunks = [];

    for (const para of paragraphs) {
        const trimmed = para.trim();
        if (!trimmed) continue;

        if (trimmed.length <= maxLength) {
            chunks.push(trimmed);
            continue;
        }

        // Split long paragraphs by sentence boundaries.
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

// Calls Edge TTS via WebSocket and resolves with an MP3 Blob.
// No API key required — uses the same token the Edge browser uses internally.
function synthesizeEdgeTTS(text, voiceId, ratePercent) {
    return new Promise((resolve, reject) => {
        const token = '6A5AA1D4EAFF4E9FB37E23D68491D6F4';
        const connId = generateUUID();
        const url = `wss://speech.platform.bing.com/consumer/speech/synthesize/readaloud/edge/v1?trustedclienttoken=${token}&ConnectionId=${connId}`;

        let ws;
        try {
            ws = new WebSocket(url);
        } catch (e) {
            reject(new Error('No se pudo conectar al servicio de voz'));
            return;
        }

        ws.binaryType = 'arraybuffer';
        const audioChunks = [];
        let finished = false;

        const timeout = setTimeout(() => {
            if (!finished) {
                ws.close();
                reject(new Error('Tiempo de espera agotado'));
            }
        }, 30000);

        ws.onopen = () => {
            const ts = new Date().toISOString();

            // 1. Speech config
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

            // 2. SSML payload
            const langCode = voiceId.substring(0, 5); // e.g. "es-MX"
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
            reject(new Error('Error de conexión con el servicio de voz'));
        };

        ws.onclose = () => {
            clearTimeout(timeout);
            if (!finished && audioChunks.length === 0) {
                reject(new Error('Conexión cerrada sin datos de audio'));
            }
        };
    });
}

class TextReader {
    constructor() {
        this.isPlaying = false;
        this.isPaused = false;
        this.stopRequested = false;
        this.selectedVoiceId = null;
        this.chunks = [];
        this.currentChunkIndex = 0;
        this.currentBlobUrl = null;

        this.initElements();
        this.initAudioElement();
        this.initEventListeners();
        this.initVoices();
        this.initMediaSession();
    }

    initElements() {
        this.textInput = document.getElementById('textInput');
        this.playBtn = document.getElementById('playBtn');
        this.pauseBtn = document.getElementById('pauseBtn');
        this.stopBtn = document.getElementById('stopBtn');
        this.voiceTrigger = document.getElementById('voiceTrigger');
        this.voiceTriggerLabel = document.getElementById('voiceTriggerLabel');
        this.voicePanel = document.getElementById('voicePanel');
        this.voiceListFavorites = document.getElementById('voiceListFavorites');
        this.voiceListAll = document.getElementById('voiceListAll');
        this.speedRange = document.getElementById('speedRange');
        this.speedValue = document.getElementById('speedValue');
        this.status = document.getElementById('status');
    }

    initAudioElement() {
        this.audio = document.getElementById('audioPlayer');
        this.audio.addEventListener('ended', () => this.onChunkEnded());
        this.audio.addEventListener('error', () => {
            if (!this.stopRequested && this.isPlaying) {
                this.showStatus('Error al reproducir el audio.', 'error');
                this.resetState();
            }
        });
    }

    initEventListeners() {
        this.playBtn.addEventListener('click', () => this.play());
        this.pauseBtn.addEventListener('click', () => this.pause());
        this.stopBtn.addEventListener('click', () => this.stop());

        this.speedRange.addEventListener('input', (e) => {
            this.speedValue.textContent = parseFloat(e.target.value).toFixed(1) + 'x';
        });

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

        document.addEventListener('keydown', (e) => {
            if (e.code === 'Space' && document.activeElement !== this.textInput) {
                e.preventDefault();
                if (this.isPaused) {
                    this.play();
                } else if (this.isPlaying) {
                    this.pause();
                }
            }
        });
    }

    toggleVoicePanel() {
        if (this.voicePanel.hidden) {
            this.voicePanel.hidden = false;
            this.voiceTrigger.setAttribute('aria-expanded', 'true');
        } else {
            this.closeVoicePanel();
        }
    }

    closeVoicePanel() {
        this.voicePanel.hidden = true;
        this.voiceTrigger.setAttribute('aria-expanded', 'false');
    }

    initVoices() {
        const saved = localStorage.getItem(STORAGE_PREFERRED);
        const isValidVoice = EDGE_TTS_VOICES.some(v => v.id === saved);
        this.selectedVoiceId = isValidVoice ? saved : DEFAULT_VOICE_ID;

        const favorites = getFavorites();
        const favoriteVoices = EDGE_TTS_VOICES.filter(v => favorites.includes(v.id));
        const hasFavorites = favoriteVoices.length > 0;

        const favoritesSection = this.voiceListFavorites.closest('.voice-section');
        favoritesSection.classList.toggle('voice-section-empty', !hasFavorites);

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

    createVoiceItem(voice, isFavorite) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'voice-item';
        item.setAttribute('data-voice-id', voice.id);

        const star = document.createElement('span');
        star.className = 'voice-item-star' + (isFavorite ? ' is-favorite' : '');
        star.setAttribute('role', 'button');
        star.setAttribute('aria-label', isFavorite ? 'Quitar de favoritas' : 'Agregar a favoritas');
        star.textContent = isFavorite ? '★' : '☆';
        star.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.toggleFavorite(voice.id);
        });

        const label = document.createElement('span');
        label.className = 'voice-item-label';
        label.textContent = `${voice.name} (${voice.lang})`;

        item.appendChild(star);
        item.appendChild(label);

        item.addEventListener('click', (e) => {
            if (e.target.classList.contains('voice-item-star')) return;
            this.selectVoice(voice.id);
            this.closeVoicePanel();
        });

        return item;
    }

    toggleFavorite(voiceId) {
        let fav = getFavorites();
        fav = fav.includes(voiceId) ? fav.filter(id => id !== voiceId) : [...fav, voiceId];
        setFavorites(fav);
        this.initVoices();
    }

    selectVoice(voiceId) {
        this.selectedVoiceId = voiceId;
        localStorage.setItem(STORAGE_PREFERRED, voiceId);
        this.updateVoiceTriggerLabel();
        this.showStatus('Voz seleccionada.', 'info');
    }

    updateVoiceTriggerLabel() {
        if (!this.voiceTriggerLabel) return;
        const voice = EDGE_TTS_VOICES.find(v => v.id === this.selectedVoiceId);
        this.voiceTriggerLabel.textContent = voice ? `${voice.name} (${voice.lang})` : 'Elegir voz';
    }

    getRatePercent() {
        return Math.round((parseFloat(this.speedRange.value) - 1) * 100);
    }

    async play() {
        // Resume from pause
        if (this.isPaused) {
            this.audio.play();
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('playing');
            this.showStatus('Reanudando...', 'info');
            return;
        }

        const text = this.textInput.value.trim();
        if (!text) {
            this.showStatus('Por favor, ingresa algún texto para leer.', 'error');
            return;
        }

        this.resetState();
        this.chunks = splitIntoChunks(text);

        if (this.chunks.length === 0) {
            this.showStatus('No hay texto para leer.', 'error');
            return;
        }

        this.isPlaying = true;
        this.stopRequested = false;
        this.updateButtons();
        this.updateMediaSessionMetadata(text);
        this.updateMediaSessionState('playing');

        this.playChunk(0);
    }

    async playChunk(index) {
        if (this.stopRequested || index >= this.chunks.length) {
            if (!this.stopRequested) {
                this.showStatus('Lectura completada.', 'info');
                this.resetState();
            }
            return;
        }

        this.currentChunkIndex = index;
        const total = this.chunks.length;
        this.showStatus(
            total > 1 ? `Generando audio... (${index + 1}/${total})` : 'Generando audio...',
            'info'
        );

        try {
            const blob = await synthesizeEdgeTTS(
                this.chunks[index],
                this.selectedVoiceId,
                this.getRatePercent()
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
            this.showStatus('Lectura completada.', 'info');
            this.resetState();
        }
    }

    pause() {
        if (!this.isPlaying || this.isPaused) return;
        this.audio.pause();
        this.isPaused = true;
        this.updateButtons();
        this.updateMediaSessionState('paused');
        this.showStatus('Pausado', 'info');
    }

    stop() {
        this.stopRequested = true;
        this.resetState();
        this.showStatus('Lectura detenida.', 'info');
    }

    resetState() {
        this.isPlaying = false;
        this.isPaused = false;
        this.chunks = [];
        this.currentChunkIndex = 0;

        this.audio.pause();
        this.audio.src = '';

        if (this.currentBlobUrl) {
            URL.revokeObjectURL(this.currentBlobUrl);
            this.currentBlobUrl = null;
        }

        this.updateButtons();
        this.updateMediaSessionState('none');
    }

    updateButtons() {
        const activelyPlaying = this.isPlaying && !this.isPaused;
        this.playBtn.disabled = activelyPlaying;
        this.pauseBtn.disabled = !activelyPlaying;
        this.stopBtn.disabled = !this.isPlaying && !this.isPaused;
    }

    showStatus(message, type = '') {
        this.status.textContent = message;
        this.status.className = 'status' + (type ? ' ' + type : '');

        if (message && type !== 'info') {
            setTimeout(() => {
                if (this.status.textContent === message) {
                    this.status.textContent = '';
                    this.status.className = 'status';
                }
            }, 3000);
        }
    }

    initMediaSession() {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.setActionHandler('play', () => this.play());
            navigator.mediaSession.setActionHandler('pause', () => this.pause());
            navigator.mediaSession.setActionHandler('stop', () => this.stop());
            navigator.mediaSession.setActionHandler('seekbackward', null);
            navigator.mediaSession.setActionHandler('seekforward', null);
            navigator.mediaSession.setActionHandler('seekto', null);
            navigator.mediaSession.setActionHandler('previoustrack', null);
            navigator.mediaSession.setActionHandler('nexttrack', null);
        } catch (e) {
            console.log('MediaSession no disponible:', e);
        }
    }

    updateMediaSessionMetadata(text) {
        if (!('mediaSession' in navigator)) return;
        const voice = EDGE_TTS_VOICES.find(v => v.id === this.selectedVoiceId);
        try {
            navigator.mediaSession.metadata = new MediaMetadata({
                title: text.length > 100 ? text.substring(0, 97) + '...' : text,
                artist: voice ? voice.name : 'Voz',
                album: 'Lector de Textos',
                artwork: [
                    { src: './icon-192.png', sizes: '192x192', type: 'image/png' },
                    { src: './icon-512.png', sizes: '512x512', type: 'image/png' },
                ],
            });
        } catch (e) {}
    }

    updateMediaSessionState(state) {
        if (!('mediaSession' in navigator)) return;
        try {
            navigator.mediaSession.playbackState = state;
        } catch (e) {}
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new TextReader();
});
