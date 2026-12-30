async function uploadToServer(blob, filename) {
  try {
    const res = await fetch(`/api/upload?name=${encodeURIComponent(filename)}`, {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'application/octet-stream' },
      body: blob,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.url || null;
  } catch {
    return null;
  }
}

export async function saveRecording(blob, filename) {
  const tg = window.Telegram?.WebApp;
  const platform = tg?.platform || '';
  const isMobile =
    ['ios', 'android', 'android_x'].includes(platform) ||
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const file = new File([blob], filename, { type: blob.type });

  // 1. Нативный лист «Поделиться» на телефоне: «Сохранить в Фото» / «Сохранить в Файлы».
  if (isMobile && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: filename });
      return { ok: true, via: 'share' };
    } catch (e) {
      if (e?.name === 'AbortError') return { ok: false, aborted: true };
    }
  }

  // 2. Telegram.WebApp.downloadFile работает только с HTTPS-URL,
  //    поэтому при наличии бэкенда (/api/upload) загружаем файл и отдаём ссылку Telegram.
  if (
    tg?.isVersionAtLeast?.('8.0') &&
    typeof tg.downloadFile === 'function' &&
    location.protocol === 'https:'
  ) {
    const url = await uploadToServer(blob, filename);
    if (url) {
      const accepted = await new Promise((resolve) => {
        try {
          tg.downloadFile({ url, file_name: filename }, (ok) => resolve(!!ok));
        } catch {
          resolve(false);
        }
      });
      if (accepted) return { ok: true, via: 'telegram' };
      return { ok: false, aborted: true };
    }
  }

  // 3. File System Access API (Chrome / Edge / Android).
  if (typeof window.showSaveFilePicker === 'function') {
    try {
      const ext = filename.split('.').pop();
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [
          {
            description: 'Видео',
            accept: { [blob.type.split(';')[0]]: ['.' + ext] },
          },
        ],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      return { ok: true, via: 'fs' };
    } catch (e) {
      if (e?.name === 'AbortError') return { ok: false, aborted: true };
    }
  }

  // 4. Обычная загрузка через <a download>.
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { ok: true, via: 'download' };
}
