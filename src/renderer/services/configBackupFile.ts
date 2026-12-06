export async function saveConfigurationFile(content: string) {
  const date = new Date();
  const stamp = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, '0'))
    .join('-');
  const name = `Zephyrus-config-${stamp}.json`;
  const native = window.AndroidNative;
  if (native?.saveConfigBackup) {
    return new Promise<'saved' | 'cancelled'>((resolve, reject) => {
      if (window.__configBackupSaved) {
        reject(new Error('A backup picker is already open'));
        return;
      }
      window.__configBackupSaved = (status) => {
        delete window.__configBackupSaved;
        if (status === 'error') reject(new Error('Unable to save backup'));
        else resolve(status);
      };
      try {
        if (native.saveConfigBackup!(name, content)) return;
      } catch {
        /* resolve through the common error path */
      }
      window.__configBackupSaved('error');
    });
  }
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
  return 'download' as const;
}
