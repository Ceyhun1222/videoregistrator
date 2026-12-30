import { FisheyeRenderer } from './fisheye.js';
import { initTelegram } from './telegram.js';
import { saveRecording } from './save.js';

const W = 1280;
const H = 720;
const PIP_SIZE = 300;
const PIP_MARGIN = 24;
const PIP_X = W - PIP_MARGIN - PIP_SIZE;
const PIP_Y = H - PIP_MARGIN - PIP_SIZE;
const PIP_CX = PIP_X + PIP_SIZE / 2;
const PIP_CY = PIP_Y + PIP_SIZE / 2;
const PIP_R = PIP_SIZE / 2;

const $ = (id) => document.getElementById(id);

const view = $('view');
const ctx = view.getContext('2d');
const rearVideo = $('rearVideo');
const frontVideo = $('frontVideo');
const screenMessage = $('screenMessage');
const screenMessageText = $('screenMessageText');
const startBtn = $('startBtn');
const recordBtn = $('recordBtn');
const swapBtn = $('swapBtn');
const micBtn = $('micBtn');
const fisheyeRange = $('fisheyeRange');
const recBadge = $('recBadge');
const recTime = $('recTime');
const statusEl = $('status');
const toastEl = $('toast');
const saveModal = $('saveModal');
const previewVideo = $('previewVideo');
const modalMeta = $('modalMeta');
const saveBtn = $('saveBtn');
const discardBtn = $('discardBtn');

const state = {
  rearStream: null,
  frontStream: null,
  micStream: null,
  camerasReady: false,
  starting: false,
  recording: false,
  recorder: null,
  chunks: [],
  recStart: 0,
  recTimer: null,
  layout: 'rear-main',
  fisheyeStrength: 0.75,
  micEnabled: false,
  blob: null,
  blobUrl: null,
  tg: null,
};

let fisheye = null;
try {
  fisheye = new FisheyeRenderer(W, H);
} catch (e) {
  console.warn('Fisheye недоступен, используется обычная вставка:', e);
}

let toastTimer = 0;
function toast(message, ms = 2600) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, ms);
}

function setStatus(text) {
  statusEl.textContent = text;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function fmtClock(totalSec) {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

function fmtSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function fileStamp() {
  const d = new Date();
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}_` +
    `${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
  );
}

function roundRectPath(c, x, y, w, h, r) {
  if (typeof c.roundRect === 'function') {
    c.beginPath();
    c.roundRect(x, y, w, h, r);
    return;
  }
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawCover(c, video, x, y, w, h) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return;
  const sa = vw / vh;
  const da = w / h;
  let sx = 0;
  let sy = 0;
  let sw = vw;
  let sh = vh;
  if (sa > da) {
    sw = vh * da;
    sx = (vw - sw) / 2;
  } else {
    sh = vw / da;
    sy = (vh - sh) / 2;
  }
  c.drawImage(video, sx, sy, sw, sh, x, y, w, h);
}

function drawCoverRounded(c, video, x, y, w, h, r) {
  c.save();
  roundRectPath(c, x, y, w, h, r);
  c.clip();
  drawCover(c, video, x, y, w, h);
  c.restore();
  roundRectPath(c, x, y, w, h, r);
  c.strokeStyle = 'rgba(255,255,255,0.85)';
  c.lineWidth = 4;
  c.stroke();
}

function drawTag(c, text, x, y) {
  c.font = '700 20px "Courier New", ui-monospace, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  c.lineJoin = 'round';
  c.lineWidth = 5;
  c.strokeStyle = 'rgba(0,0,0,0.85)';
  c.fillStyle = '#ffffff';
  c.strokeText(text, x, y);
  c.fillText(text, x, y);
}

function drawTimestamp(c) {
  const now = new Date();
  const text =
    `${pad2(now.getDate())}.${pad2(now.getMonth() + 1)}.${now.getFullYear()} ` +
    `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;

  c.font = '700 34px "Courier New", ui-monospace, Menlo, monospace';
  c.textBaseline = 'top';
  c.textAlign = 'left';
  c.lineJoin = 'round';
  c.lineWidth = 6;
  c.strokeStyle = 'rgba(0,0,0,0.85)';
  c.fillStyle = '#ffffff';
  c.strokeText(text, 24, 20);
  c.fillText(text, 24, 20);

  if (state.recording) {
    const blink = Date.now() % 1000 < 650;
    c.font = '700 30px "Courier New", ui-monospace, monospace';
    c.lineWidth = 5;
    c.strokeStyle = 'rgba(0,0,0,0.85)';
    c.fillStyle = '#ffffff';
    c.strokeText('REC', W - 108, 22);
    c.fillText('REC', W - 108, 22);
    if (blink) {
      c.beginPath();
      c.arc(W - 130, 40, 12, 0, Math.PI * 2);
      c.fillStyle = '#ff2d2d';
      c.fill();
    }
  }
}

function renderFrame() {
  if (!state.camerasReady) return;
  if (rearVideo.readyState < 2 || frontVideo.readyState < 2) return;

  ctx.clearRect(0, 0, W, H);

  if (state.layout === 'rear-main') {
    drawCover(ctx, rearVideo, 0, 0, W, H);

    if (fisheye) {
      fisheye.clear();
      fisheye.upload(frontVideo);
      fisheye.render({
        x: PIP_X,
        y: PIP_Y,
        w: PIP_SIZE,
        h: PIP_SIZE,
        circle: true,
        strength: state.fisheyeStrength,
        srcW: frontVideo.videoWidth,
        srcH: frontVideo.videoHeight,
      });
      ctx.drawImage(fisheye.canvas, 0, 0);
    } else {
      drawCoverRounded(ctx, frontVideo, PIP_X, PIP_Y, PIP_SIZE, PIP_SIZE, PIP_R);
    }

    ctx.beginPath();
    ctx.arc(PIP_CX, PIP_CY, PIP_R - 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    ctx.stroke();
    drawTag(ctx, 'FISHEYE', PIP_CX, PIP_Y - 6);
  } else {
    if (fisheye) {
      fisheye.clear();
      fisheye.upload(frontVideo);
      fisheye.render({
        x: 0,
        y: 0,
        w: W,
        h: H,
        circle: false,
        strength: state.fisheyeStrength,
        srcW: frontVideo.videoWidth,
        srcH: frontVideo.videoHeight,
      });
      ctx.drawImage(fisheye.canvas, 0, 0);
    } else {
      drawCover(ctx, frontVideo, 0, 0, W, H);
    }
    drawCoverRounded(ctx, rearVideo, PIP_X, PIP_Y, PIP_SIZE, PIP_SIZE, 24);
    drawTag(ctx, 'DASHCAM', PIP_CX, PIP_Y - 6);
  }

  drawTimestamp(ctx);
}

let rafId = 0;
let fallbackTimer = 0;
let lastRender = 0;

function renderTick() {
  const now = performance.now();
  if (now - lastRender < 30) return;
  lastRender = now;
  renderFrame();
}

function startRenderLoop() {
  if (rafId || fallbackTimer) return;
  const loop = () => {
    renderTick();
    rafId = requestAnimationFrame(loop);
  };
  rafId = requestAnimationFrame(loop);
  // Фолбэк на случай, когда WebView приостанавливает requestAnimationFrame
  // (свёрнутое приложение, throttling): кадры всё равно попадают в запись.
  fallbackTimer = setInterval(renderTick, 33);
}

async function openCamera(facing) {
  const constraints = {
    video: {
      facingMode: { ideal: facing },
      width: { ideal: 1280 },
      height: { ideal: 720 },
    },
    audio: false,
  };
  try {
    return await navigator.mediaDevices.getUserMedia(constraints);
  } catch (e) {
    if (e?.name === 'NotAllowedError' || e?.name === 'SecurityError') throw e;
    return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
}

async function acquireStreams() {
  let rear = null;
  let front = null;
  let lastErr = null;
  try {
    rear = await openCamera('environment');
  } catch (e) {
    lastErr = e;
  }
  try {
    front = await openCamera('user');
  } catch (e) {
    lastErr = e;
  }
  if (!rear && front) rear = front;
  if (!front && rear) front = rear;
  if (!rear) throw lastErr || new Error('Камера недоступна');
  return { rear, front };
}

function playVideo(video) {
  video.muted = true;
  video.playsInline = true;
  return video.play().catch((e) => console.warn('play', e));
}

function waitForFrames() {
  return new Promise((resolve) => {
    const started = performance.now();
    const check = () => {
      if ((rearVideo.videoWidth && frontVideo.videoWidth) || performance.now() - started > 5000) {
        resolve();
      } else {
        requestAnimationFrame(check);
      }
    };
    check();
  });
}

function describeCameraError(e) {
  switch (e?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Доступ к камере запрещён. Разрешите камеру в настройках Telegram или браузера и нажмите «Повторить».';
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Камера не найдена на этом устройстве.';
    case 'NotReadableError':
      return 'Камера занята другим приложением. Закройте его и нажмите «Повторить».';
    default:
      return 'Не удалось открыть камеру: ' + (e?.message || 'неизвестная ошибка');
  }
}

async function startCameras() {
  if (state.starting || state.camerasReady) return;
  state.starting = true;
  startBtn.disabled = true;
  screenMessageText.textContent = 'Запрашиваем доступ к камерам…';
  setStatus('Запрос камер…');

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('Камера недоступна. Откройте приложение по HTTPS.');
    }
    const { rear, front } = await acquireStreams();
    state.rearStream = rear;
    state.frontStream = front;
    rearVideo.srcObject = rear;
    frontVideo.srcObject = front;
    await Promise.all([playVideo(rearVideo), playVideo(frontVideo)]);
    await waitForFrames();

    state.camerasReady = true;
    screenMessage.hidden = true;
    recordBtn.disabled = false;
    setStatus('Камеры активны');
    startRenderLoop();
  } catch (err) {
    console.error(err);
    screenMessageText.textContent = describeCameraError(err);
    startBtn.disabled = false;
    startBtn.textContent = 'Повторить';
    setStatus('Нет доступа к камере');
  } finally {
    state.starting = false;
  }
}

function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return '';
}

function updateRecordingUI(on) {
  recBadge.hidden = !on;
  recordBtn.classList.toggle('recording', on);
  recordBtn.setAttribute('aria-label', on ? 'Остановить запись' : 'Начать запись');
  if (on) {
    recTime.textContent = '00:00';
    state.recTimer = setInterval(updateRecTimer, 250);
    setStatus('Идёт запись');
  } else {
    clearInterval(state.recTimer);
    state.recTimer = null;
    setStatus(state.camerasReady ? 'Камеры активны' : 'Готово');
  }
}

function updateRecTimer() {
  const sec = Math.floor((performance.now() - state.recStart) / 1000);
  recTime.textContent = fmtClock(sec);
}

async function startRecording() {
  if (!state.camerasReady || state.recording) return;

  const mime = pickMimeType();
  if (!mime) {
    toast('Запись видео не поддерживается на этом устройстве');
    return;
  }

  let audioTracks = [];
  if (state.micEnabled) {
    try {
      state.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioTracks = state.micStream.getAudioTracks();
    } catch {
      toast('Микрофон недоступен — запись пойдёт без звука');
    }
  }

  const stream = view.captureStream(30);
  audioTracks.forEach((t) => stream.addTrack(t));

  const options = { mimeType: mime, videoBitsPerSecond: 4_500_000 };
  if (audioTracks.length) options.audioBitsPerSecond = 128_000;

  let recorder;
  try {
    recorder = new MediaRecorder(stream, options);
  } catch (e) {
    toast('Не удалось запустить запись: ' + e.message);
    stream.getTracks().forEach((t) => t.stop());
    state.micStream?.getTracks().forEach((t) => t.stop());
    state.micStream = null;
    return;
  }

  state.chunks = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size) state.chunks.push(e.data);
  };
  recorder.onstop = () => finishRecording(stream, mime);
  recorder.onerror = (e) => {
    console.error('MediaRecorder', e);
    toast('Ошибка записи видео');
  };

  state.recorder = recorder;
  state.recording = true;
  state.recStart = performance.now();
  recorder.start(1000);
  updateRecordingUI(true);
  state.tg?.enableClosingConfirmation?.();
}

function stopRecording() {
  if (!state.recording) return;
  state.recording = false;
  updateRecordingUI(false);
  try {
    state.recorder?.stop();
  } catch (e) {
    console.warn(e);
  }
}

function finishRecording(stream, mime) {
  stream.getTracks().forEach((t) => t.stop());
  state.micStream?.getTracks().forEach((t) => t.stop());
  state.micStream = null;
  state.recorder = null;

  const blob = new Blob(state.chunks, { type: mime.split(';')[0] });
  state.chunks = [];
  const duration = (performance.now() - state.recStart) / 1000;

  state.recording = false;
  updateRecordingUI(false);
  state.tg?.disableClosingConfirmation?.();

  if (!blob.size) {
    toast('Запись пустая — нечего сохранять');
    return;
  }
  showSaveModal(blob, duration, mime);
}

function showSaveModal(blob, duration, mime) {
  state.blob = blob;
  if (state.blobUrl) URL.revokeObjectURL(state.blobUrl);
  state.blobUrl = URL.createObjectURL(blob);
  previewVideo.src = state.blobUrl;
  const ext = mime.includes('mp4') ? 'MP4' : 'WebM';
  modalMeta.textContent = `Длительность ${fmtClock(Math.round(duration))} · ${fmtSize(blob.size)} · ${ext}`;
  saveModal.hidden = false;
  state.tg?.BackButton?.show?.();
}

function closeModal() {
  saveModal.hidden = true;
  previewVideo.pause();
  previewVideo.removeAttribute('src');
  previewVideo.load();
  if (state.blobUrl) {
    URL.revokeObjectURL(state.blobUrl);
    state.blobUrl = null;
  }
  state.blob = null;
  state.tg?.BackButton?.hide?.();
}

async function onSaveClick() {
  if (!state.blob) return;
  saveBtn.disabled = true;
  discardBtn.disabled = true;

  const ext = state.blob.type.includes('mp4') ? 'mp4' : 'webm';
  const filename = `dashcam_${fileStamp()}.${ext}`;

  let res;
  try {
    res = await saveRecording(state.blob, filename);
  } catch (e) {
    console.error(e);
    res = { ok: false };
  }

  saveBtn.disabled = false;
  discardBtn.disabled = false;

  if (res.ok) {
    toast('Видео сохранено в память телефона');
    closeModal();
  } else if (res.aborted) {
    toast('Сохранение отменено — нажмите «Да» ещё раз или «Нет»');
  } else {
    toast('Не удалось сохранить видео');
  }
}

function onDiscardClick() {
  closeModal();
  toast('Запись удалена и не сохранена');
}

startBtn.addEventListener('click', startCameras);

recordBtn.addEventListener('click', () => {
  if (state.recording) stopRecording();
  else startRecording();
});

swapBtn.addEventListener('click', () => {
  state.layout = state.layout === 'rear-main' ? 'front-main' : 'rear-main';
  toast(
    state.layout === 'rear-main'
      ? 'Основная камера: задняя (видеорегистратор)'
      : 'Основная камера: фронтальная (fisheye)',
  );
});

micBtn.addEventListener('click', () => {
  state.micEnabled = !state.micEnabled;
  micBtn.setAttribute('aria-pressed', String(state.micEnabled));
  micBtn.classList.toggle('active', state.micEnabled);
  toast(state.micEnabled ? 'Микрофон включён — звук попадёт в запись' : 'Микрофон выключен');
});

fisheyeRange.addEventListener('input', () => {
  state.fisheyeStrength = Number(fisheyeRange.value) / 100;
});

saveBtn.addEventListener('click', onSaveClick);
discardBtn.addEventListener('click', onDiscardClick);

state.tg = initTelegram();
if (state.tg?.BackButton) {
  state.tg.BackButton.onClick(() => {
    if (!saveModal.hidden) onDiscardClick();
    else if (state.recording) stopRecording();
  });
}

window.addEventListener('beforeunload', () => {
  if (state.recording) state.recorder?.stop();
});
