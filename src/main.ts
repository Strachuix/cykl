import './styles.css';
import { startApp } from './ui/app';

startApp().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Nie udało się uruchomić aplikacji.';
  document.querySelector<HTMLDivElement>('#app')!.innerHTML =
    `<main class="fatal"><h1>Nie można otworzyć aplikacji Cykl</h1><p>${escapeHtml(message)}</p><button onclick="location.reload()">Spróbuj ponownie</button></main>`;
});

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}
