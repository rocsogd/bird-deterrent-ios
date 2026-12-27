/**
 * Offline Custom Audio Vault (IndexedDB + iOS MediaRecorder + Audio File Import).
 *
 * Allows users to record authentic real-world startle sounds (hand claps,
 * metallic pot bangs, shouts) or import real hawk/predator MP3/WAV/M4A clips,
 * store them permanently offline in IndexedDB, and decode them into Web Audio
 * AudioBuffers for playback and Smart anti-habituation mixing.
 */

const DB_NAME = 'bird_deterrent_custom_audio_v1';
const DB_VERSION = 1;
const STORE_NAME = 'clips';
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

function pickSupportedRecorderMime() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/mp4',
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

function generateId() {
  return `clip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export class CustomAudioStore {
  constructor() {
    this._dbPromise = null;
    this._mediaRecorder = null;
    this._mediaStream = null;
    this._recordChunks = [];
    this._recordTimer = null;
    this._isRecording = false;
  }

  isSupported() {
    return typeof indexedDB !== 'undefined';
  }

  isRecordingSupported() {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') &&
      typeof MediaRecorder !== 'undefined'
    );
  }

  isRecording() {
    return this._isRecording;
  }

  _openDb() {
    if (!this.isSupported()) {
      return Promise.resolve(null);
    }
    if (this._dbPromise) {
      return this._dbPromise;
    }

    this._dbPromise = new Promise((resolve, reject) => {
      try {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('無法開啟離線音檔資料庫'));
      } catch (err) {
        reject(err);
      }
    });

    return this._dbPromise;
  }

  async listClips() {
    const db = await this._openDb();
    if (!db) return [];

    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const rows = Array.isArray(req.result) ? req.result : [];
        rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        resolve(rows);
      };
      req.onerror = () => reject(req.error || new Error('讀取音檔失敗'));
    });
  }

  async saveClip({ name, arrayBuffer, mimeType = 'audio/mp4', durationSec = 0 }) {
    const db = await this._openDb();
    if (!db) {
      throw new Error('目前環境不支援離線儲存音檔');
    }

    const record = {
      id: generateId(),
      name: String(name || '自訂真實音效').trim().slice(0, 48),
      mimeType,
      arrayBuffer,
      durationSec: Number(durationSec) || 0,
      createdAt: Date.now(),
    };

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(record);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('儲存音檔失敗'));
    });

    return record;
  }

  async deleteClip(id) {
    const db = await this._openDb();
    if (!db) return;

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error || new Error('刪除音檔失敗'));
    });
  }

  async decodeClip(record, audioContext) {
    if (!record || !record.arrayBuffer || !audioContext || typeof audioContext.decodeAudioData !== 'function') {
      return null;
    }
    // Clone the ArrayBuffer because decodeAudioData detaches the passed buffer
    const copy = record.arrayBuffer.slice(0);
    return audioContext.decodeAudioData(copy);
  }

  async decodeAllForEngine(audioContext) {
    if (!audioContext) return [];
    const records = await this.listClips();
    const decoded = [];
    for (const rec of records) {
      try {
        const buffer = await this.decodeClip(rec, audioContext);
        if (buffer) {
          decoded.push({
            id: rec.id,
            name: rec.name,
            durationSec: Number(buffer.duration) || rec.durationSec || 0,
            buffer,
          });
        }
      } catch {
        // Skip corrupt or unsupported clip
      }
    }
    return decoded;
  }

  async importFile(file, audioContext) {
    if (!file) {
      throw new Error('未選擇音檔');
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new Error('音檔過大（上限 5 MB），建議使用 1–8 秒短促音效');
    }

    const arrayBuffer = await file.arrayBuffer();
    let durationSec = 0;

    if (audioContext && typeof audioContext.decodeAudioData === 'function') {
      try {
        const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
        durationSec = Number(decoded.duration) || 0;
      } catch {
        throw new Error('無法解碼此音檔格式，請改用 MP3、WAV 或 M4A');
      }
    }

    const cleanName = String(file.name || '匯入真實音效').replace(/\.[^.]+$/, '');
    return this.saveClip({
      name: cleanName || '匯入真實音效',
      arrayBuffer,
      mimeType: file.type || 'audio/mpeg',
      durationSec,
    });
  }

  async startRecording({ maxSec = 6, onTick, onComplete, onError } = {}) {
    if (this._isRecording) return;
    if (!this.isRecordingSupported()) {
      throw new Error('此瀏覽器不支援直接錄音，請改用「匯入音檔」');
    }

    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    this._mediaStream = stream;
    this._recordChunks = [];

    const mimeType = pickSupportedRecorderMime();
    const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    this._mediaRecorder = recorder;
    this._isRecording = true;

    const startedAt = Date.now();
    let remaining = Math.max(1, Math.round(maxSec));
    if (typeof onTick === 'function') onTick(remaining);

    this._recordTimer = setInterval(() => {
      remaining -= 1;
      if (typeof onTick === 'function') onTick(Math.max(0, remaining));
      if (remaining <= 0) {
        this.stopRecording();
      }
    }, 1000);

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        this._recordChunks.push(event.data);
      }
    };

    recorder.onerror = (event) => {
      this._cleanupRecording();
      if (typeof onError === 'function') {
        onError(event.error || new Error('錄音過程發生錯誤'));
      }
    };

    recorder.onstop = async () => {
      const elapsedSec = Math.max(0.3, (Date.now() - startedAt) / 1000);
      const chunks = this._recordChunks.slice();
      const chosenMime = recorder.mimeType || mimeType || 'audio/mp4';
      this._cleanupRecording();

      try {
        const blob = new Blob(chunks, { type: chosenMime });
        if (blob.size < 200) {
          throw new Error('錄音時間太短或沒有收到聲音');
        }
        const arrayBuffer = await blob.arrayBuffer();
        const now = new Date();
        const timeTag = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
        const saved = await this.saveClip({
          name: `實錄驚嚇聲 ${timeTag}`,
          arrayBuffer,
          mimeType: chosenMime,
          durationSec: Math.min(maxSec, Number(elapsedSec.toFixed(1))),
        });
        if (typeof onComplete === 'function') {
          onComplete(saved);
        }
      } catch (err) {
        if (typeof onError === 'function') {
          onError(err);
        }
      }
    };

    recorder.start();
  }

  stopRecording() {
    if (this._recordTimer !== null) {
      clearInterval(this._recordTimer);
      this._recordTimer = null;
    }
    if (this._mediaRecorder && this._mediaRecorder.state !== 'inactive') {
      try {
        this._mediaRecorder.stop();
      } catch {
        this._cleanupRecording();
      }
    } else {
      this._cleanupRecording();
    }
  }

  _cleanupRecording() {
    this._isRecording = false;
    if (this._recordTimer !== null) {
      clearInterval(this._recordTimer);
      this._recordTimer = null;
    }
    if (this._mediaStream) {
      try {
        for (const track of this._mediaStream.getTracks()) {
          track.stop();
        }
      } catch {
        // Ignore
      }
      this._mediaStream = null;
    }
    this._mediaRecorder = null;
    this._recordChunks = [];
  }
}
