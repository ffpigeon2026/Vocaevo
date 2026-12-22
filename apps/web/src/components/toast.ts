export function toast(message: string, tone: 'ok' | 'warn' = 'ok', durationMs = 2800) {
  if (typeof document === 'undefined') return;
  let root = document.getElementById('toast-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'toast-root';
    document.body.appendChild(root);
  }
  const el = document.createElement('div');
  el.className = `toast${tone === 'warn' ? ' warn' : ''}`;
  const dot = document.createElement('span');
  dot.className = 'toast-dot';
  const text = document.createElement('span');
  text.textContent = message;
  el.append(dot, text);
  root.appendChild(el);
  window.setTimeout(() => el.remove(), durationMs);
}
