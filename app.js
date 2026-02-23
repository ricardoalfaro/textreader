const STORAGE_FAVORITES = 'lectorTextos.favoriteVoices';
const STORAGE_PREFERRED = 'preferredVoiceURI';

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

class TextReader {
    constructor() {
        this.synth = window.speechSynthesis;
        this.utterance = null;
        this.isPaused = false;
        this.currentText = '';
        this.currentIndex = 0;
        this.voices = [];
        this.selectedVoiceId = null;
        this.currentPlayingText = '';
        this.audioContext = null;
        this.silentAudio = null;

        this.initElements();
        this.initEventListeners();
        this.checkSpeechSupport();
        this.initVoices();
        this.initMediaSession();
        this.initAudioRouting();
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

    initEventListeners() {
        this.playBtn.addEventListener('click', () => this.play());
        this.pauseBtn.addEventListener('click', () => this.pause());
        this.stopBtn.addEventListener('click', () => this.stop());
        this.speedRange.addEventListener('input', (e) => {
            const speed = parseFloat(e.target.value);
            this.speedValue.textContent = speed.toFixed(1) + 'x';
            if (this.utterance) {
                this.utterance.rate = speed;
            }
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
                } else if (this.synth.speaking && !this.synth.paused) {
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

    checkSpeechSupport() {
        if (!('speechSynthesis' in window)) {
            this.showStatus('Tu navegador no soporta la síntesis de voz.', 'error');
            this.playBtn.disabled = true;
            return false;
        }
        return true;
    }

    initVoices() {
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
            const allSection = this.voiceListAll.closest('.voice-section');
            if (hasFavorites) {
                favoritesSection.classList.remove('voice-section-empty');
            } else {
                favoritesSection.classList.add('voice-section-empty');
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

        const populate = () => {
            populateVoices();
        };

        populate();
        if (typeof this.synth.onvoiceschanged !== 'undefined') {
            this.synth.onvoiceschanged = populate;
        }
    }

    createVoiceItem(voice, isFavorite) {
        const id = getVoiceId(voice);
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
        label.textContent = `${voice.name} (${voice.lang})`;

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
        localStorage.setItem(STORAGE_PREFERRED, voiceId);
        this.updateVoiceTriggerLabel();
        this.showStatus('Voz seleccionada.', 'info');
    }

    updateVoiceTriggerLabel() {
        if (!this.voiceTriggerLabel) return;
        if (!this.selectedVoiceId || !this.voices.length) {
            this.voiceTriggerLabel.textContent = 'Elegir voz';
            return;
        }
        const voice = this.voices.find((v) => getVoiceId(v) === this.selectedVoiceId);
        this.voiceTriggerLabel.textContent = voice
            ? `${voice.name} (${voice.lang})`
            : 'Elegir voz';
    }

    initMediaSession() {
        if (!('mediaSession' in navigator)) {
            console.log('MediaSession API no disponible');
            return;
        }

        const mediaSession = navigator.mediaSession;

        // Configurar acciones disponibles
        try {
            mediaSession.setActionHandler('play', () => {
                this.play();
            });

            mediaSession.setActionHandler('pause', () => {
                this.pause();
            });

            mediaSession.setActionHandler('stop', () => {
                this.stop();
            });

            // Prevenir acciones no soportadas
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
                album: 'Lector de Textos',
                artwork: [
                    {
                        src: './icon-192.png',
                        sizes: '192x192',
                        type: 'image/png'
                    },
                    {
                        src: './icon-512.png',
                        sizes: '512x512',
                        type: 'image/png'
                    }
                ]
            });
        } catch (error) {
            console.log('Error al actualizar metadatos de MediaSession:', error);
        }
    }

    updateMediaSessionState(state) {
        if (!('mediaSession' in navigator)) return;

        try {
            navigator.mediaSession.playbackState = state; // 'none', 'paused', 'playing'
        } catch (error) {
            console.log('Error al actualizar estado de MediaSession:', error);
        }
    }

    initAudioRouting() {
        // Crear un contexto de audio para forzar el enrutamiento a la salida activa
        // Esto ayuda a que iOS enrute el audio a CarPlay/Bluetooth
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (AudioContext) {
                this.audioContext = new AudioContext();
                
                // Crear un oscilador silencioso para mantener el contexto activo
                // Esto ayuda a que iOS reconozca que hay audio activo
                const oscillator = this.audioContext.createOscillator();
                const gainNode = this.audioContext.createGain();
                
                oscillator.frequency.value = 0; // Frecuencia 0 = silencio
                gainNode.gain.value = 0; // Sin volumen
                
                oscillator.connect(gainNode);
                gainNode.connect(this.audioContext.destination);
                
                // Guardar referencia para poder detenerlo después
                this.silentAudio = { oscillator, gainNode };
            }
        } catch (error) {
            console.log('No se pudo inicializar el contexto de audio:', error);
        }
    }

    activateAudioContext() {
        // Activar el contexto de audio si está suspendido
        // Esto es necesario en iOS para que el audio se enrute correctamente
        if (this.audioContext && this.audioContext.state === 'suspended') {
            this.audioContext.resume().catch(err => {
                console.log('Error al reactivar contexto de audio:', err);
            });
        }
        
        // Iniciar el oscilador silencioso si no está corriendo
        if (this.silentAudio && this.audioContext) {
            try {
                if (this.audioContext.state !== 'closed') {
                    this.silentAudio.oscillator.start(0);
                }
            } catch (e) {
                // Ya está corriendo o hay un error
            }
        }
    }

    deactivateAudioContext() {
        // Detener el oscilador silencioso cuando no hay reproducción
        if (this.silentAudio && this.silentAudio.oscillator) {
            try {
                this.silentAudio.oscillator.stop();
                // Recrear para futuras reproducciones
                this.initAudioRouting();
            } catch (e) {
                // Ignorar errores al detener
            }
        }
    }

    showStatus(message, type = '') {
        this.status.textContent = message;
        this.status.className = 'status' + (type ? ' ' + type : '');
        
        if (message) {
            setTimeout(() => {
                if (this.status.textContent === message) {
                    this.status.textContent = '';
                    this.status.className = 'status';
                }
            }, 3000);
        }
    }

    play() {
        const text = this.textInput.value.trim();
        
        if (!text) {
            this.showStatus('Por favor, ingresa algún texto para leer.', 'error');
            return;
        }

        // Si está pausado, reanudar
        if (this.isPaused && this.utterance) {
            this.synth.resume();
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('playing');
            this.showStatus('Reanudando lectura...', 'info');
            return;
        }

        // Detener cualquier lectura anterior
        this.synth.cancel();

        // Guardar texto para mostrar en MediaSession
        this.currentPlayingText = text;
        this.currentText = text;

        // Crear nueva utterance
        this.utterance = new SpeechSynthesisUtterance(text);
        
        // Configurar voz según selección del usuario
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

        // Configurar propiedades
        this.utterance.rate = parseFloat(this.speedRange.value);
        this.utterance.pitch = 1;
        this.utterance.volume = 1;

        // Activar contexto de audio para enrutamiento correcto
        this.activateAudioContext();

        // Actualizar MediaSession antes de iniciar
        this.updateMediaSessionMetadata(text);
        this.updateMediaSessionState('playing');

        // Event listeners
        this.utterance.onstart = () => {
            this.showStatus('Leyendo...', 'info');
            this.updateButtons();
            this.updateMediaSessionState('playing');
            this.activateAudioContext();
        };

        this.utterance.onend = () => {
            this.showStatus('Lectura completada.', 'info');
            this.utterance = null;
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('none');
            // Mantener el contexto activo por un momento para evitar cortes
            setTimeout(() => {
                if (!this.synth.speaking) {
                    this.deactivateAudioContext();
                }
            }, 500);
        };

        this.utterance.onerror = (event) => {
            this.showStatus('Error al leer el texto: ' + event.error, 'error');
            this.utterance = null;
            this.isPaused = false;
            this.updateButtons();
            this.updateMediaSessionState('none');
            this.deactivateAudioContext();
        };

        // Iniciar lectura
        this.synth.speak(this.utterance);
        this.updateButtons();
    }

    pause() {
        if (this.synth.speaking && !this.synth.paused) {
            this.synth.pause();
            this.isPaused = true;
            this.showStatus('Pausado', 'info');
            this.updateButtons();
            this.updateMediaSessionState('paused');
        }
    }

    stop() {
        this.synth.cancel();
        this.utterance = null;
        this.isPaused = false;
        this.currentPlayingText = '';
        this.showStatus('Lectura detenida.', 'info');
        this.updateButtons();
        this.updateMediaSessionState('none');
        this.deactivateAudioContext();
    }

    updateButtons() {
        const isSpeaking = this.synth.speaking && !this.synth.paused;
        const isPaused = this.synth.speaking && this.synth.paused;

        this.playBtn.disabled = isSpeaking;
        this.pauseBtn.disabled = !isSpeaking && !isPaused;
        this.stopBtn.disabled = !this.synth.speaking;
    }
}

// Inicializar cuando el DOM esté listo
document.addEventListener('DOMContentLoaded', () => {
    new TextReader();
});
