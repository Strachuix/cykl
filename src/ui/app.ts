import { icon as fontAwesomeIcon } from '@fortawesome/fontawesome-svg-core';
import {
  faArrowRight, faCalendarDays, faChartLine, faCheck, faChevronLeft, faChevronRight,
  faCircleHalfStroke, faCircleQuestion, faDownload, faDroplet, faGear, faHeart, faLeaf, faLock,
  faNoteSticky, faPlus, faSun, faTemperatureHalf, faUpload, faVial, faWaveSquare, faXmark,
} from '@fortawesome/free-solid-svg-icons';
import type { IconDefinition } from '@fortawesome/fontawesome-svg-core';
import { getFertilityStatus, getPredictedCyclePhase, predictCycle } from '../domain/cycleEngine';
import {
  DEFAULT_SETTINGS, emptyDailyLog, type BleedingLevel, type Cycle, type DailyLog, type GoalMode,
  type ThemeMode, type UserSettings,
} from '../domain/types';
import {
  deleteLog, getCycles, getLogs, getSettings, persistTimeline, replaceAllData, saveLog, saveSettings,
} from '../storage/database';
import {
  buildBleedingProfileLogs, parsePeriodCalendarExports, type BleedingProfile, type PeriodCalendarImport,
} from '../storage/periodCalendarImport';
import { readPeriodCalendarZip } from '../storage/periodCalendarZip';
import { hashPin, verifyPin } from '../storage/pin';
import {
  createReadOnlyShare, currentCloudSession, isCloudConfigured, makeCloudProfile,
  readCloudProfile, readSharedProfile, registerCloudAccount, revokeReadOnlyShare,
  signInCloudAccount, signOutCloudAccount, writeCloudProfile,
} from '../storage/cloud';

type Screen = 'today' | 'calendar' | 'chart' | 'cycles';

const app = document.querySelector<HTMLDivElement>('#app')!;
const goalLabels: Record<GoalMode, string> = {
  health_tracking: 'Obserwacja zdrowia',
  trying_to_conceive: 'Starania o ciążę',
  avoiding_pregnancy: 'Unikanie ciąży',
};
const bleedingOptions: Array<[BleedingLevel, string]> = [
  ['none', 'Brak'], ['spotting', 'Plamienie'], ['light', 'Lekkie'], ['medium', 'Średnie'], ['heavy', 'Obfite'],
];
const symptomsCatalog = ['Ból podbrzusza', 'Ból głowy', 'Tkliwość piersi', 'Zmęczenie', 'Zmiana nastroju', 'Trądzik'];
const disturbanceLabels: Record<string, string> = {
  poor_sleep: 'Krótki lub przerywany sen', alcohol: 'Alkohol', illness: 'Choroba lub gorączka',
  late_measurement: 'Późniejszy pomiar', travel: 'Podróż', other: 'Inna przyczyna',
};
const mucusSensationLabels: Record<string, string> = {
  none: 'Nie oceniono', dry: 'Sucho', damp: 'Wilgotno', wet: 'Mokro', slippery: 'Ślisko',
};
const mucusAppearanceLabels: Record<string, string> = {
  none: 'Nie oceniono', cloudy: 'Mętny', creamy: 'Kremowy', clear: 'Przejrzysty', egg_white: 'Jak białko jaja',
};
const lhLabels: Record<string, string> = {
  negative: 'Ujemny', low: 'Niski', high: 'Wysoki', peak: 'Szczyt', positive: 'Dodatni',
};
const bleedingProfileLabels: Record<string, string> = {
  spotting: 'Plamienie', light: 'Lekkie', medium: 'Średnie', heavy: 'Obfite',
};

let settings: UserSettings = { ...DEFAULT_SETTINGS };
let logs: DailyLog[] = [];
let cycles: Cycle[] = [];
let screen: Screen = 'today';
let selectedDate = new Date().toISOString().slice(0, 10);
let selectedCycleId = '';
let selectedEntryDate = '';
let selectedEntrySections = new Set<string>();
let unlocked = false;
let onboardingMode: 'manual' | 'import' = 'manual';
let csvHeaders: string[] = [];
let csvRows: string[][] = [];
let pendingPeriodImport: PeriodCalendarImport | null = null;
let periodBleedingProfile: BleedingProfile | null = null;
let selectedImportFiles: File[] = [];
let notice = '';
let noticeIsError = false;
let createdShareUrl = '';

export async function startApp(): Promise<void> {
  const shareToken = new URLSearchParams(window.location.hash.slice(1)).get('share');
  if (shareToken !== null) {
    app.innerHTML = '<main class="onboarding"><p role="status">Wczytywanie udostępnionego podglądu…</p></main>';
    try {
      renderSharedProfile(await readSharedProfile(shareToken));
    } catch (error) {
      renderSharedProfileError(error);
    }
    return;
  }
  settings = await getSettings();
  logs = await getLogs();
  cycles = await getCycles();
  setTheme(settings.themeMode);
  if (!settings.privacyNoticeAcknowledged) {
    renderPrivacyNotice();
    return;
  }
  await enterApp();
}

async function enterApp(): Promise<void> {
  if (!settings.onboardingComplete) {
    renderOnboarding();
    return;
  }
  unlocked = !settings.pinEnabled;
  render();
  if (settings.pinEnabled) renderLock();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && settings.pinEnabled && unlocked) {
      unlocked = false;
      renderLock();
    }
  });
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
      console.error('Nie udało się zarejestrować trybu offline.', error);
    });
  }
}

function renderPrivacyNotice(): void {
  app.innerHTML = `
    <div class="privacy-overlay">
      <section class="card privacy-modal" role="dialog" aria-modal="true" aria-labelledby="privacy-title" aria-describedby="privacy-description">
        <span class="privacy-icon">${icon('lock')}</span>
        <p class="eyebrow">TWOJE DANE · TWOJA PRYWATNOŚĆ</p>
        <h1 id="privacy-title">Zanim zaczniesz</h1>
        <div id="privacy-description" class="privacy-copy">
          <p>Twoje obserwacje są domyślnie zapisywane lokalnie w pamięci tej przeglądarki. Synchronizacja online jest opcjonalna i wymaga osobnego logowania oraz ręcznego wysłania danych.</p>
          <ul>
            <li>Każda osoba korzystająca z tego samego profilu przeglądarki może mieć dostęp do zapisanych danych.</li>
            <li>Kod PIN ogranicza dostęp w aplikacji, ale nie szyfruje danych.</li>
            <li>Po włączeniu synchronizacji dane są przechowywane u wybranego dostawcy online. Link dla partnera działa jak hasło i daje dostęp do udostępnionego podglądu.</li>
            <li>Wyczyszczenie danych przeglądarki lub utrata urządzenia może bezpowrotnie usunąć wpisy. Eksportuj kopię JSON i przechowuj ją w bezpiecznym miejscu.</li>
          </ul>
        </div>
        <p class="privacy-save-error" role="alert"></p>
        <button class="button button-primary privacy-continue" type="button">Rozumiem, przejdź dalej ${icon('arrow')}</button>
      </section>
    </div>`;
  const button = app.querySelector<HTMLButtonElement>('.privacy-continue')!;
  button.focus();
  button.addEventListener('click', () => {
    button.disabled = true;
    settings.privacyNoticeAcknowledged = true;
    void saveSettings(settings)
      .then(enterApp)
      .catch((error: unknown) => {
        settings.privacyNoticeAcknowledged = false;
        const errorMessage = error instanceof Error ? error.message : 'Nie udało się zapisać ustawienia.';
        const errorElement = app.querySelector<HTMLParagraphElement>('.privacy-save-error');
        if (errorElement) errorElement.textContent = `${errorMessage} Spróbuj ponownie.`;
        button.disabled = false;
      });
  });
}

function renderSharedProfile(profile: { settings: UserSettings; logs: DailyLog[] }): void {
  const entries = [...profile.logs].sort((a, b) => b.logDate.localeCompare(a.logDate));
  const rows = entries.map((log) => {
    const details = [
      log.bleedingLevel !== 'none' ? `Krwawienie: ${bleedingOptions.find(([value]) => value === log.bleedingLevel)?.[1] ?? log.bleedingLevel}` : '',
      log.isPeriodStart ? 'Dzień 1 cyklu' : '',
      log.bbt ? `Temperatura: ${log.bbt.temperatureC.toFixed(2)}°C${log.bbt.isDisturbed ? ' (zaburzona)' : ''}` : '',
      log.mucus && (log.mucus.sensation !== 'none' || log.mucus.appearance !== 'none')
        ? `Śluz: ${mucusSensationLabels[log.mucus.sensation]}, ${mucusAppearanceLabels[log.mucus.appearance]}` : '',
      log.lhTests.length ? `Testy LH: ${log.lhTests.map((test) => lhLabels[test.result] ?? test.result).join(', ')}` : '',
      log.symptoms.length ? `Objawy: ${log.symptoms.map((symptom) => symptom.label).join(', ')}` : '',
      log.dailyNote ? `Notatka: ${log.dailyNote}` : '',
    ].filter(Boolean);
    return `<article class="cycle-row"><div class="cycle-details"><strong>${formatDate(log.logDate)}</strong><span>${details.length ? details.map(esc).join(' · ') : 'Brak szczegółów wpisu.'}</span></div></article>`;
  }).join('');
  app.innerHTML = `<main class="onboarding shared-view">
    <div class="onboarding-brand"><span class="brand-mark">${icon('wave')}</span><span>cykl</span></div>
    <section class="card">
      <p class="eyebrow">PODGLĄD TYLKO DO ODCZYTU</p>
      <h1>Udostępniony dziennik</h1>
      <p>Ten link umożliwia przeglądanie danych. Nie pozwala ich edytować. Właściciel może w każdej chwili unieważnić link.</p>
      <p class="muted">${entries.length} wpisów</p>
      <div class="cycle-list">${rows || '<p class="muted">Brak udostępnionych wpisów.</p>'}</div>
    </section>
  </main>`;
}

function renderSharedProfileError(error: unknown): void {
  const message = error instanceof Error ? error.message : 'Nie udało się otworzyć udostępnionych danych.';
  app.innerHTML = `<main class="onboarding"><section class="card"><p class="eyebrow">PODGLĄD PARTNERSKI</p><h1>Link niedostępny</h1><p role="alert">${esc(message)}</p><p>Poproś właściciela dziennika o nowy link, jeśli dostęp został wycofany.</p></section></main>`;
}

function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]!);
}

function setTheme(mode: ThemeMode): void {
  localStorage.setItem('rytm-theme', mode);
  document.documentElement.dataset.theme = mode === 'dark' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute(
    'content', document.documentElement.dataset.theme === 'dark' ? '#161312' : '#FAF7F5',
  );
}

function currentLog(): DailyLog {
  return logs.find((log) => log.logDate === selectedDate) ?? emptyDailyLog(selectedDate);
}

function currentCycle(): Cycle | undefined {
  return cycles.find((cycle) => selectedDate >= cycle.startDate && (!cycle.endDate || selectedDate <= cycle.endDate));
}

function currentCycleDay(cycle: Cycle | undefined): number | null {
  if (!cycle) return null;
  return Math.floor((Date.parse(`${selectedDate}T00:00:00Z`) - Date.parse(`${cycle.startDate}T00:00:00Z`)) / 86_400_000) + 1;
}

function formatDate(date: string, options: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' }): string {
  return new Intl.DateTimeFormat('pl-PL', options).format(new Date(`${date}T12:00:00`));
}

function render(): void {
  if (!unlocked) return;
  selectedImportFiles = [];
  const activeCycle = currentCycle();
  const day = currentCycleDay(activeCycle);
  const tabs: Array<[Screen, string, string]> = [
    ['today', 'Dziś', icon('sun')], ['calendar', 'Kalendarz', icon('calendar')],
    ['chart', 'Wykres', icon('chart')], ['cycles', 'Cykle i ustawienia', icon('settings')],
  ];
  app.innerHTML = `
    <div class="app-shell">
      <header class="topbar">
        <a class="brand" href="#" aria-label="Cykl — strona główna"><span class="brand-mark">${icon('wave')}</span><span>cykl</span></a>
        <div class="header-meta">${activeCycle ? `Cykl ${activeCycle.cycleNumber} <span>·</span> Dzień ${day}` : 'Twój dziennik obserwacji'}</div>
        <button class="icon-button" data-action="theme" aria-label="Zmień motyw" title="Zmień motyw">${icon('contrast')}</button>
      </header>
      ${notice ? `<div class="notice ${noticeIsError ? 'notice-error' : ''}" role="status">${esc(notice)}<button data-action="clear-notice" aria-label="Zamknij">×</button></div>` : ''}
      <main class="main-content">
        ${screen === 'today' ? renderToday(activeCycle, day) : ''}
        ${screen === 'calendar' ? renderCalendar() : ''}
        ${screen === 'chart' ? renderChart() : ''}
        ${screen === 'cycles' ? renderCycles() : ''}
      </main>
      <nav class="bottom-nav" aria-label="Nawigacja główna">
        ${tabs.map(([id, label, svg]) => `<button class="nav-item ${screen === id ? 'active' : ''}" data-screen="${id}">${svg}<span>${label}</span></button>`).join('')}
      </nav>
    </div>`;
  bindEvents();
}

function renderToday(cycle: Cycle | undefined, day: number | null): string {
  const log = currentLog();
  prepareSelectedEntrySections(log);
  const prediction = predictCycle(cycles, settings.defaultLutealDays, settings.cycleLookbackN, settings.goalMode);
  const fertility = cycle ? getFertilityStatus(logs, cycle, selectedDate) : null;
  const badge = settings.goalMode === 'trying_to_conceive'
    ? fertility?.status === 'luteal_safe' ? 'Wzrost temperatury potwierdzony' : fertility?.status === 'fertile_confirmed' ? 'Obserwacja śluzu płodnego' : 'Okno płodne · prognoza'
    : settings.goalMode === 'avoiding_pregnancy'
      ? fertility?.status === 'luteal_safe' ? 'Zmiana zaobserwowana · nie antykoncepcja' : 'Obserwuj dalej · nie antykoncepcja'
      : fertility?.status === 'luteal_safe' ? 'Faza poowulacyjna wg obserwacji' : fertility?.status === 'fertile_confirmed' ? 'Śluz płodny zaobserwowany' : 'Obserwacja · prognoza';
  const goalHint = settings.goalMode === 'trying_to_conceive'
    ? 'Prognoza pomaga zaplanować obserwacje, ale nie potwierdza owulacji.'
    : settings.goalMode === 'avoiding_pregnancy'
      ? 'Prognozy i obserwacje w aplikacji nie są metodą antykoncepcji. Nie wykorzystuj ich do podejmowania decyzji o zabezpieczeniu.'
      : 'Statusy są orientacyjną interpretacją zapisanych obserwacji.';
  const guideText = {
    bbt: 'Mierz temperaturę przed wstaniem z łóżka, po minimum 3–4 godzinach snu, termometrem z dokładnością do 0,01°C. Wpisz lokalny wynik; aplikacja przechowuje go w °C.',
    mucus: 'Zapisz odczucie i wygląd śluzu. Wybierz najwyższą zaobserwowaną ocenę w ciągu dnia.',
    lh: 'Testuj zwykle między 10:00 a 20:00. Ogranicz płyny na około 1,5–2 godziny przed testem.',
    bleeding: 'Dzień 1 oznacza początek właściwego krwawienia miesiączkowego, nie samo plamienie.',
  };
  return `
    <section class="page-heading">
      <p class="eyebrow">${formatDate(selectedDate)}</p>
      <h1>Dziś, z uwagą.</h1>
      <p class="subheading">Zapisz tylko to, co chcesz dziś zaobserwować.</p>
    </section>
    <section class="cycle-summary card">
      <div><p class="eyebrow">BIEŻĄCY CYKL</p><h2>${cycle ? `Cykl ${cycle.cycleNumber} <span>·</span> Dzień ${day}` : 'Dodaj pierwszy dzień cyklu'}</h2></div>
      <span class="status-badge">${esc(badge)}</span>
      <p class="cycle-hint">${cycle ? `Prognozowana owulacja: około ${prediction.ovulationDay}. dnia · ${prediction.confidence === 'low' ? 'niska' : prediction.confidence === 'medium' ? 'umiarkowana' : 'wyższa'} pewność. ` : 'Oznacz początek miesiączki, aby rozpocząć obserwacje. '}${goalHint}</p>
    </section>
    <div class="date-control">
      <button class="button button-quiet" data-action="date-prev">${icon('chevron-left')}<span>Poprzedni dzień</span></button>
      <label class="date-picker">${icon('calendar')}<input type="date" id="selected-date" value="${esc(selectedDate)}" aria-label="Wybierz datę" /></label>
      <button class="button button-quiet" data-action="date-next"><span>Następny dzień</span>${icon('chevron-right')}</button>
      <button class="button button-small" data-action="today">Dziś</button>
    </div>
    ${renderEntryChoices()}
    <form id="daily-form">
      <input type="hidden" name="logDate" value="${esc(selectedDate)}" />
      ${renderSection('temperature', 'Temperatura podstawowa', 'BBT', `
        <div class="field-row">
          <label class="field">Temperatura (${settings.tempUnit === 'C' ? '°C' : '°F'})
            <input name="temperature" inputmode="decimal" type="number" step="0.01" min="${settings.tempUnit === 'C' ? '30' : '86'}" max="${settings.tempUnit === 'C' ? '42' : '107.6'}" value="${log.bbt ? temperatureForUi(log.bbt.temperatureC) : ''}" placeholder="${settings.tempUnit === 'C' ? '36,60' : '97,88'}" />
          </label>
          <label class="field">Godzina pomiaru<input name="measuredAt" type="time" value="${esc(log.bbt?.measuredAt ?? '')}" /></label>
        </div>
        <label class="check-row"><input type="checkbox" name="disturbed" ${log.bbt?.isDisturbed ? 'checked' : ''} /> Pomiar zaburzony</label>
        <label class="field">Przyczyna zaburzenia
          <select name="disturbanceReason">${selectOptions(disturbanceLabels, log.bbt?.disturbanceReason ?? 'poor_sleep', 'Nie dotyczy')}</select>
        </label>
        ${guide(guideText.bbt)}`)}
      ${renderSection('bleeding', 'Krwawienie', 'CYKL', `
        <div class="pill-group">${bleedingOptions.map(([value, label]) => pill('bleedingLevel', value, label, log.bleedingLevel)).join('')}</div>
        <label class="check-row"><input type="checkbox" name="isPeriodStart" ${log.isPeriodStart ? 'checked' : ''} /> Oznacz jako Dzień 1 cyklu</label>
        ${guide(guideText.bleeding)}`)}
      ${renderSection('mucus', 'Śluz szyjkowy', 'OBSERWACJE', `
        <div class="field-row">
          <label class="field">Odczucie<select name="sensation">${selectOptions(mucusSensationLabels, log.mucus?.sensation ?? 'none')}</select></label>
          <label class="field">Wygląd<select name="appearance">${selectOptions(mucusAppearanceLabels, log.mucus?.appearance ?? 'none')}</select></label>
        </div>
        <label class="field">Najwyższa ocena płodności
          <select name="fertilityGrade">${[0, 1, 2, 3].map((grade) => `<option value="${grade}" ${log.mucus?.fertilityGrade === grade ? 'selected' : ''}>${grade} · ${['brak obserwacji', 'niska', 'umiarkowana', 'najwyższa'][grade]}</option>`).join('')}</select>
        </label>
        ${guide(guideText.mucus)}`)}
      ${renderSection('lh', 'Testy LH', 'WIELE POMIARÓW', `
        <div id="lh-list">${log.lhTests.map((test) => lhRow(test.testedAt, test.result, test.id, test.ratioValue)).join('')}</div>
        <button class="button button-secondary" type="button" data-action="add-lh">${icon('plus')} Dodaj wynik testu</button>
        ${guide(guideText.lh)}`)}
      ${renderSection('symptoms', 'Objawy i samopoczucie', 'DODATKOWE', `
        <div class="symptom-grid">${symptomsCatalog.map((label) => {
          const found = log.symptoms.find((symptom) => symptom.code === label);
          return `<label class="symptom-option"><input type="checkbox" name="symptom" value="${esc(label)}" ${found ? 'checked' : ''} /><span>${esc(label)}</span><select name="severity-${esc(label)}" aria-label="Nasilenie: ${esc(label)}">${[1, 2, 3].map((severity) => `<option value="${severity}" ${found?.severity === severity ? 'selected' : ''}>${severity}</option>`).join('')}</select></label>`;
        }).join('')}</div>
        <label class="field">Inny objaw<input name="customSymptom" type="text" value="${esc(log.symptoms.find((symptom) => !symptomsCatalog.includes(symptom.code))?.label ?? '')}" placeholder="Dodaj własny objaw" /></label>`)}
      ${renderSection('note', 'Notatka', 'PRYWATNIE NA TYM URZĄDZENIU', `<label class="field"><span class="sr-only">Notatka dzienna</span><textarea name="dailyNote" rows="3" placeholder="Jak się dziś czujesz?">${esc(log.dailyNote)}</textarea></label>`)}
      <p class="entry-empty" ${selectedEntrySections.size ? 'hidden' : ''}>Wybierz powyżej, co chcesz dodać. Możesz zapisać tylko jedną obserwację.</p>
      <div class="form-actions" ${selectedEntrySections.size ? '' : 'hidden'}><button class="button button-primary" type="submit">Zapisz wybrane obserwacje ${icon('check')}</button></div>
    </form>
    ${logs.some((entry) => entry.logDate === selectedDate) ? '<div class="entry-delete"><button class="button button-quiet danger-text" type="button" data-action="delete-log">Usuń cały wpis z tego dnia</button></div>' : ''}
    <p class="disclaimer">Cykl jest osobistym dziennikiem obserwacji, niecertyfikowanym urządzeniem medycznym ani samodzielną metodą antykoncepcji. Prognozy nie zastępują konsultacji z osobą wykonującą zawód medyczny.</p>`;
}

function prepareSelectedEntrySections(log: DailyLog): void {
  if (selectedEntryDate === selectedDate) return;
  selectedEntryDate = selectedDate;
  selectedEntrySections = new Set([
    ...(log.bbt ? ['temperature'] : []),
    ...(log.bleedingLevel !== 'none' || log.isPeriodStart ? ['bleeding'] : []),
    ...(log.mucus ? ['mucus'] : []),
    ...(log.lhTests.length ? ['lh'] : []),
    ...(log.symptoms.length ? ['symptoms'] : []),
    ...(log.dailyNote ? ['note'] : []),
  ]);
}

function renderEntryChoices(): string {
  const choices = [
    ['temperature', 'Temperatura', 'BBT i godzina pomiaru', 'thermometer'],
    ['bleeding', 'Krwawienie', 'Nasilenie i Dzień 1', 'drop'],
    ['mucus', 'Śluz', 'Odczucie i wygląd', 'leaf'],
    ['lh', 'Test LH', 'Wynik i godzina', 'test'],
    ['symptoms', 'Objawy', 'Samopoczucie i nasilenie', 'heart'],
    ['note', 'Notatka', 'Kilka słów o dniu', 'note'],
  ];
  return `<section class="entry-picker" aria-labelledby="entry-picker-title">
    <div class="entry-picker-heading"><div><p class="eyebrow">TWÓJ WYBÓR</p><h2 id="entry-picker-title">Co chcesz dziś dodać?</h2></div><span class="entry-count" data-entry-count>${selectedEntrySections.size ? `Wybrano: ${selectedEntrySections.size}` : 'Opcjonalnie'}</span></div>
    <div class="entry-choice-grid">${choices.map(([id, label, description, glyph]) => {
      const selected = selectedEntrySections.has(id!);
      return `<button type="button" class="entry-choice ${selected ? 'selected' : ''}" data-entry-choice="${id}" aria-pressed="${selected}"><span class="entry-choice-icon">${icon(glyph!)}</span><span class="entry-choice-copy"><strong>${label}</strong><small>${description}</small></span><span class="entry-choice-check">${selected ? icon('check') : icon('plus')}</span></button>`;
    }).join('')}</div>
  </section>`;
}

function renderSection(id: string, title: string, label: string, content: string): string {
  const selected = selectedEntrySections.has(id);
  return `<section class="entry-card card" data-entry-section="${id}" ${selected ? '' : 'hidden'}><div class="section-title"><div><p class="eyebrow">${label}</p><h2>${title}</h2></div><span class="section-number">${icon(id === 'temperature' ? 'thermometer' : id === 'bleeding' ? 'drop' : id === 'mucus' ? 'leaf' : id === 'lh' ? 'test' : id === 'symptoms' ? 'heart' : 'note')}</span></div><fieldset ${selected ? '' : 'disabled'}>${content}</fieldset></section>`;
}

function guide(text: string): string {
  return `<details class="guide"><summary>${icon('help')} Jak mierzyć?</summary><p>${text}</p></details>`;
}

function pill(name: string, value: string, label: string, selected: string): string {
  return `<label class="pill ${selected === value ? 'selected' : ''}"><input type="radio" name="${name}" value="${value}" ${selected === value ? 'checked' : ''} /><span>${label}</span></label>`;
}

function selectOptions(labels: Record<string, string>, selected: string, emptyLabel?: string): string {
  return `${emptyLabel ? `<option value="">${emptyLabel}</option>` : ''}${Object.entries(labels).map(([value, label]) =>
    `<option value="${esc(value)}" ${value === selected ? 'selected' : ''}>${esc(label)}</option>`).join('')}`;
}

function lhRow(time = '', result = 'negative', id = '', ratioValue?: number): string {
  return `<div class="lh-row"><label class="field">Godzina<input name="lhTime" type="time" value="${esc(time)}" /></label><label class="field">Wynik<select name="lhResult">${selectOptions(lhLabels, result)}</select></label><label class="field">Wartość (opcjonalnie)<input name="lhRatio" type="number" min="0" step="0.01" value="${ratioValue ?? ''}" /></label><button class="icon-button remove-lh" type="button" data-action="remove-lh" aria-label="Usuń test">${icon('close')}</button><input type="hidden" name="lhId" value="${esc(id)}" /></div>`;
}

function temperatureForUi(tempC: number): string {
  return (settings.tempUnit === 'C' ? tempC : tempC * 9 / 5 + 32).toFixed(2);
}

function renderCalendar(): string {
  const [year, month] = selectedDate.split('-').map(Number);
  const firstDay = new Date(year!, month! - 1, 1);
  const startOffset = (firstDay.getDay() + 6) % 7;
  const gridStart = new Date(year!, month! - 1, 1 - startOffset);
  const prediction = predictCycle(cycles, settings.defaultLutealDays, settings.cycleLookbackN, settings.goalMode);
  const today = new Date().toISOString().slice(0, 10);
  const days = Array.from({ length: 42 }, (_, index) => {
    const date = new Date(gridStart);
    date.setDate(gridStart.getDate() + index);
    const key = date.toISOString().slice(0, 10);
    const entry = logs.find((log) => log.logDate === key);
    const phase = getPredictedCyclePhase(cycles, prediction, key, today);
    const hasBleeding = entry?.isPeriodStart || (entry && ['light', 'medium', 'heavy'].includes(entry.bleedingLevel));
    return `<button class="calendar-day ${date.getMonth() === month! - 1 ? '' : 'outside'} ${key === selectedDate ? 'chosen' : ''} ${hasBleeding ? 'has-bleeding' : ''} ${phase.period ? 'predicted-period' : ''} ${phase.fertile ? 'predicted-fertile' : ''}" data-date="${key}" aria-label="${formatDate(key)}${phase.period ? ', przewidywane krwawienie' : ''}${phase.fertile ? ', prognozowane okno płodne' : ''}${phase.ovulation ? ', prognozowana owulacja' : ''}${entry?.bbt ? `, ${temperatureForUi(entry.bbt.temperatureC)}°` : ''}"><span>${date.getDate()}</span>${entry || phase.ovulation ? `<i class="day-dots">${entry?.bbt ? '<b class="dot dot-temp"></b>' : ''}${entry?.mucus && entry.mucus.fertilityGrade > 0 ? '<b class="dot dot-mucus"></b>' : ''}${entry?.lhTests.length ? '<b class="dot dot-lh"></b>' : ''}${phase.ovulation ? '<b class="dot dot-ovulation"></b>' : ''}</i>` : ''}</button>`;
  });
  const selected = logs.find((entry) => entry.logDate === selectedDate);
  return `<section class="page-heading"><p class="eyebrow">TWÓJ MIESIĄC</p><h1>Kalendarz</h1><p class="subheading">Wybierz dzień, aby zobaczyć obserwacje. Prognozy są orientacyjne i nie stanowią metody antykoncepcji.</p></section>
    <section class="card calendar-card">
      <div class="calendar-toolbar"><button class="icon-button" data-action="month-prev" aria-label="Poprzedni miesiąc">${icon('chevron-left')}</button><h2>${new Intl.DateTimeFormat('pl-PL', { month: 'long', year: 'numeric' }).format(firstDay)}</h2><button class="icon-button" data-action="month-next" aria-label="Następny miesiąc">${icon('chevron-right')}</button></div>
      <div class="calendar-grid weekday-row">${['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'So', 'Nd'].map((day) => `<span>${day}</span>`).join('')}</div>
      <div class="calendar-grid">${days.join('')}</div>
      <div class="calendar-legend"><span><i class="legend-dot period"></i>Krwawienie</span><span><i class="legend-dot period predicted"></i>Miesiączka · prognoza</span><span><i class="legend-dot fertile"></i>Okno płodne · prognoza</span><span><i class="legend-dot dot-ovulation"></i>Owulacja · prognoza</span><span><i class="legend-dot dot-temp"></i>Pomiar</span></div>
    </section>
    <section class="card selected-day"><p class="eyebrow">WYBRANY DZIEŃ</p><h2>${formatDate(selectedDate)}</h2><p>${selected ? `${selected.bleedingLevel !== 'none' ? `Krwawienie: ${bleedingOptions.find(([value]) => value === selected.bleedingLevel)?.[1]}. ` : ''}${selected.bbt ? `Temperatura: ${temperatureForUi(selected.bbt.temperatureC)}°${settings.tempUnit}. ` : ''}${selected.lhTests.length ? `Testy LH: ${selected.lhTests.length}. ` : ''}${selected.dailyNote ? esc(selected.dailyNote) : ''}` : 'Brak zapisanego wpisu.'}</p><button class="button button-secondary" data-action="edit-selected">Otwórz wpis dnia ${icon('arrow')}</button></section>`;
}

function renderChart(): string {
  const availableCycles = [...cycles].reverse();
  const cycle = availableCycles.find((item) => item.id === selectedCycleId) ?? availableCycles[0];
  if (!cycle) return `<section class="page-heading"><p class="eyebrow">TEMPERATURA PODSTAWOWA</p><h1>Wykres</h1><p class="subheading">Dodaj obserwacje BBT, aby zobaczyć wykres cyklu.</p></section><div class="card empty-state">${icon('chart')}<p>Twój wykres pojawi się tutaj po zapisaniu pomiarów temperatury.</p></div>`;
  const cycleLogs = logs.filter((log) => log.cycleId === cycle.id || (log.logDate >= cycle.startDate && (!cycle.endDate || log.logDate <= cycle.endDate)));
  const readings = cycleLogs.filter((log) => log.bbt).map((log) => ({
    day: Math.floor((Date.parse(`${log.logDate}T00:00:00Z`) - Date.parse(`${cycle.startDate}T00:00:00Z`)) / 86_400_000) + 1,
    temp: settings.tempUnit === 'C' ? log.bbt!.temperatureC : log.bbt!.temperatureC * 9 / 5 + 32,
    disturbed: log.bbt!.isDisturbed,
  }));
  const min = readings.length ? Math.floor(Math.min(...readings.map((item) => item.temp)) * 10) / 10 - 0.1 : settings.tempUnit === 'C' ? 36 : 96.8;
  const max = readings.length ? Math.ceil(Math.max(...readings.map((item) => item.temp)) * 10) / 10 + 0.1 : settings.tempUnit === 'C' ? 37 : 98.6;
  const x = (day: number) => 54 + Math.max(0, day - 1) * 28;
  const y = (temp: number) => 238 - ((temp - min) / Math.max(0.1, max - min)) * 190;
  const points = readings.filter((reading) => !reading.disturbed).map((reading) => `${x(reading.day)},${y(reading.temp)}`).join(' ');
  const chartWidth = Math.max(520, (Math.max(28, ...readings.map((item) => item.day)) - 1) * 28 + 80);
  const baseline = readings.filter((item) => !item.disturbed).slice(0, 6);
  const sortedBaseline = baseline.map((item) => item.temp).sort((a, b) => a - b);
  const baselineTemp = sortedBaseline.length >= 6
    ? (sortedBaseline[2]! + sortedBaseline[3]!) / 2
    : null;
  return `<section class="page-heading"><p class="eyebrow">TEMPERATURA PODSTAWOWA</p><h1>Wykres</h1><p class="subheading">Odczytuj własne wzorce — każdy cykl jest inny.</p></section>
    <section class="card chart-card">
      <div class="chart-toolbar"><div><p class="eyebrow">WYBRANY CYKL</p><h2>Cykl ${cycle.cycleNumber} · ${formatDate(cycle.startDate, { day: 'numeric', month: 'short' })}</h2></div><select id="cycle-select" aria-label="Wybierz cykl">${availableCycles.map((item) => `<option value="${esc(item.id)}" ${item.id === cycle.id ? 'selected' : ''}>Cykl ${item.cycleNumber} · ${formatDate(item.startDate, { day: 'numeric', month: 'short', year: 'numeric' })}</option>`).join('')}</select></div>
      <div class="chart-scroll"><svg class="bbt-chart" viewBox="0 0 ${chartWidth} 326" role="img" aria-label="Wykres temperatury w cyklu ${cycle.cycleNumber}">
        ${[min, (min + max) / 2, max].map((value) => `<line x1="48" x2="${chartWidth - 12}" y1="${y(value)}" y2="${y(value)}" class="grid-line"/><text x="4" y="${y(value) + 4}" class="axis-label">${value.toFixed(1)}°</text>`).join('')}
        ${Array.from({ length: Math.ceil((chartWidth - 54) / 84) }, (_, index) => `<text x="${54 + index * 84}" y="258" class="axis-label">D${index * 3 + 1}</text>`).join('')}
        ${baselineTemp !== null ? `<line x1="48" x2="${chartWidth - 12}" y1="${y(baselineTemp)}" y2="${y(baselineTemp)}" class="coverline"/><text x="${chartWidth - 88}" y="${y(baselineTemp) - 6}" class="chart-note">linia bazowa</text>` : ''}
        ${cycle.confirmedOvulationDay ? `<line x1="${x(cycle.confirmedOvulationDay)}" x2="${x(cycle.confirmedOvulationDay)}" y1="28" y2="242" class="ovulation-line"/><text x="${x(cycle.confirmedOvulationDay) + 4}" y="26" class="chart-note">owulacja</text>` : ''}
        ${points ? `<polyline points="${points}" class="temp-line"/>` : ''}
        ${readings.map((reading) => `<circle cx="${x(reading.day)}" cy="${y(reading.temp)}" r="${reading.disturbed ? 5 : 4}" class="${reading.disturbed ? 'disturbed-point' : 'temp-point'}"><title>Dzień ${reading.day}: ${reading.temp.toFixed(2)}°${settings.tempUnit}${reading.disturbed ? ' · pomiar zaburzony' : ''}</title></circle>`).join('')}
        <text x="4" y="278" class="axis-label">Krw.</text><text x="4" y="296" class="axis-label">Śluz</text><text x="4" y="314" class="axis-label">LH</text>
        ${cycleLogs.filter((entry) => entry.bleedingLevel !== 'none' || entry.isPeriodStart || entry.mucus?.fertilityGrade || entry.lhTests.length).map((entry) => {
          const day = Math.floor((Date.parse(`${entry.logDate}T00:00:00Z`) - Date.parse(`${cycle.startDate}T00:00:00Z`)) / 86_400_000) + 1;
          return `${entry.bleedingLevel !== 'none' || entry.isPeriodStart ? `<circle cx="${x(day)}" cy="275" r="4" class="track-bleeding"><title>Dzień ${day}: krwawienie</title></circle>` : ''}${entry.mucus?.fertilityGrade ? `<circle cx="${x(day)}" cy="293" r="4" class="track-mucus"><title>Dzień ${day}: śluz ${entry.mucus.fertilityGrade}</title></circle>` : ''}${entry.lhTests.length ? `<circle cx="${x(day)}" cy="311" r="4" class="track-lh"><title>Dzień ${day}: test LH</title></circle>` : ''}`;
        }).join('')}
      </svg></div>
      <div class="chart-legend"><span><i class="legend-dot dot-temp"></i>BBT</span><span><i class="legend-dot disturbed-key"></i>Pomiar zaburzony</span><span><i class="legend-dot period"></i>Krwawienie</span><span><i class="legend-dot fertile"></i>Śluz / LH</span></div>
      <p class="chart-disclaimer">Wykres ma charakter informacyjny. Zaburzone pomiary są widoczne, ale nie są uwzględniane w analizie reguły 3 nad 6.</p>
    </section>`;
}

function renderCycles(): string {
  const closed = cycles.filter((cycle) => cycle.lengthDays !== null);
  const prediction = predictCycle(cycles, settings.defaultLutealDays, settings.cycleLookbackN, settings.goalMode);
  const csvPreview = csvRows.slice(0, 4).map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('');
  return `<section class="page-heading"><p class="eyebrow">TWOJE DANE · LOKALNIE I OPCJONALNIE ONLINE</p><h1>Cykle i ustawienia</h1><p class="subheading">Twoje obserwacje należą do Ciebie.</p></section>
    <section class="stats-grid"><article class="card stat-card"><p class="eyebrow">ŚREDNIA DŁUGOŚĆ</p><strong>${Math.round(prediction.averageLength)} dni</strong><span>${closed.length} zamknięte cykle</span></article><article class="card stat-card"><p class="eyebrow">FAZA LUTEALNA</p><strong>${prediction.lutealDays} dni</strong><span>${cycles.some((cycle) => cycle.confirmedOvulationDay) ? 'na podstawie obserwacji' : 'wartość domyślna'}</span></article></section>
    <section class="card list-card"><div class="section-title"><div><p class="eyebrow">HISTORIA</p><h2>Twoje cykle</h2></div><span class="count-pill">${cycles.length}</span></div>
      ${cycles.length ? `<div class="cycle-list">${[...cycles].reverse().map((cycle) => `<article class="cycle-row"><span class="cycle-icon">${icon('wave')}</span><div class="cycle-details"><strong>Cykl ${cycle.cycleNumber} · ${formatDate(cycle.startDate)}</strong><span>${cycle.lengthDays === null ? 'W trakcie / brak długości' : `${cycle.lengthDays} dni`} · krwawienie ${cycle.bleedingDays} dni</span>${cycle.confirmedOvulationDay ? `<span>Potwierdzona owulacja: dzień ${cycle.confirmedOvulationDay}${cycle.ovulationMethod === 'symptothermal' ? ' · objawowo-termicznie' : ' · BBT'}</span>` : ''}</div>${cycle.isOutlier ? '<span class="outlier-pill">Nietypowa długość</span>' : ''}${cycle.startsNewSeriesAfterGap ? '<span class="outlier-pill">Nowa seria po przerwie</span>' : ''}</article>`).join('')}</div>` : '<p class="muted">Dodaj Dzień 1, aby rozpocząć historię cykli.</p>'}
    </section>
    <section class="card tools-card"><p class="eyebrow">HISTORICALNE DANE</p><h2>Dodaj lub przenieś obserwacje</h2>
      <label class="field">Daty początków miesiączki, po jednej w wierszu<textarea id="bulk-dates" rows="3" placeholder="2025-01-12&#10;2025-02-10"></textarea></label><button class="button button-secondary" data-action="add-period-dates">Dodaj daty</button>
      <div class="divider"></div><label class="field">Wklej CSV (nagłówek wymagany)<textarea id="csv-input" rows="4" placeholder="date,temperature,bleeding,periodStart,note"></textarea></label><button class="button button-secondary" data-action="parse-csv">Wczytaj podgląd CSV</button>
      ${csvHeaders.length ? `<div class="csv-mapping"><p class="eyebrow">MAPOWANIE KOLUMN</p>${[['date', 'Data'], ['temperature', 'Temperatura °C'], ['bleeding', 'Krwawienie'], ['periodStart', 'Dzień 1'], ['note', 'Notatka']].map(([key, label]) => `<label class="field">${label}<select data-csv-map="${key}"><option value="">Pomiń</option>${csvHeaders.map((header, index) => `<option value="${index}" ${header.toLowerCase() === key.toLowerCase() ? 'selected' : ''}>${esc(header)}</option>`).join('')}</select></label>`).join('')}<div class="table-wrap"><table><thead><tr>${csvHeaders.map((header) => `<th>${esc(header)}</th>`).join('')}</tr></thead><tbody>${csvPreview}</tbody></table></div><button class="button button-primary" data-action="import-csv">Importuj CSV</button></div>` : ''}
    </section>
    <section class="card settings-card"><p class="eyebrow">USTAWIENIA APLIKACJI</p><h2>Ustawienia</h2>
      <form id="settings-form">
        <label class="field">Cel obserwacji<select name="goalMode">${Object.entries(goalLabels).map(([value, label]) => `<option value="${value}" ${settings.goalMode === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
        <label class="field">Jednostka temperatury<select name="tempUnit"><option value="C" ${settings.tempUnit === 'C' ? 'selected' : ''}>Celsjusz (°C)</option><option value="F" ${settings.tempUnit === 'F' ? 'selected' : ''}>Fahrenheit (°F)</option></select></label>
        <div class="field-row"><label class="field">Długość fazy lutealnej (8–20 dni)<input name="defaultLutealDays" type="number" min="8" max="20" value="${settings.defaultLutealDays}" /></label><label class="field">Cykle do analizy<input name="cycleLookbackN" type="number" min="1" max="24" value="${settings.cycleLookbackN}" /></label></div>
        <label class="field">Motyw<select name="themeMode"><option value="auto" ${settings.themeMode === 'auto' ? 'selected' : ''}>Automatyczny (jasny)</option><option value="light" ${settings.themeMode === 'light' ? 'selected' : ''}>Jasny</option><option value="dark" ${settings.themeMode === 'dark' ? 'selected' : ''}>Ciemny</option></select></label>
        <div class="pin-settings"><p class="eyebrow">BLOKADA APLIKACJI</p><label class="check-row"><input type="checkbox" name="pinEnabled" ${settings.pinEnabled ? 'checked' : ''} /> Blokuj dostęp kodem PIN</label><p class="muted">PIN chroni dostęp do aplikacji na tym urządzeniu, ale nie szyfruje zapisanych danych. Pamiętaj, że reset danych usuwa je bezpowrotnie.</p><div class="field-row"><label class="field">Nowy PIN (4–6 cyfr)<input name="pin" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4,6}" type="password" /></label><label class="field">Potwierdź PIN<input name="pinConfirm" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{4,6}" type="password" /></label></div></div>
        <button class="button button-primary" type="submit">Zapisz ustawienia</button>
      </form>
      <details class="guide guide-large"><summary>Poradnik obserwacji</summary><ul><li><strong>BBT:</strong> mierz rano, przed wstaniem, po co najmniej 3–4 godzinach snu.</li><li><strong>Śluz:</strong> notuj odczucie i wygląd, wybierając najwyższą ocenę z dnia.</li><li><strong>Testy LH:</strong> zwykle wykonuj w ciągu dnia, ograniczając płyny przed badaniem.</li><li><strong>Dzień 1:</strong> zaznacz początek właściwego krwawienia, nie samego plamienia.</li></ul></details>
      <p class="disclaimer">Cykl to osobisty dziennik obserwacji, niecertyfikowane urządzenie medyczne ani samodzielna metoda antykoncepcji. Informacje i prognozy nie zastępują porady medycznej.</p>
      <button class="button button-danger" data-action="reset-data">Usuń wszystkie dane z tego urządzenia</button>
    </section>
    ${renderCloudAccountPanel()}
    <section class="card tools-card" aria-labelledby="data-transfer-title">
      <p class="eyebrow">USTAWIENIA DANYCH</p><h2 id="data-transfer-title">Import i eksport danych</h2>
      <div class="button-row"><button class="button button-secondary" data-action="export-json">${icon('download')} Eksportuj JSON</button><label class="button button-secondary file-button">${icon('upload')} Wybierz pliki<input id="json-file" type="file" accept=".json,.zip,application/json,application/zip" multiple /></label><button class="button button-secondary" type="button" data-action="load-import-files">Wczytaj</button></div>
      <label class="field">Hasło do ZIP <span class="muted">(jeśli archiwum jest zaszyfrowane)</span><input id="zip-password" type="password" autocomplete="off" /></label>
      <p class="import-help">Wybierz własny eksport Cyklu albo pliki <code>cyclesData_device.json</code> i <code>dayEntries_device.json</code> z poprzedniej aplikacji. Możesz wskazać je bezpośrednio lub dołączyć ZIP; dane konta i urządzenia nie są potrzebne.</p>
      <p class="import-file-status import-help" id="import-file-status">Nie wybrano plików.</p>
      <p class="import-error" role="alert"></p>
      ${renderPeriodCalendarImport()}
    </section>`;
}

function renderCloudAccountPanel(): string {
  if (!isCloudConfigured()) {
    return `<section class="card cloud-card"><p class="eyebrow">KONTO I SYNCHRONIZACJA ONLINE</p><h2>Dane na różnych urządzeniach</h2><p>Opcjonalna synchronizacja wymaga skonfigurowania projektu Supabase. Instrukcje i inne darmowe propozycje znajdują się w README.</p></section>`;
  }
  const session = currentCloudSession();
  return `<section class="card cloud-card">
    <p class="eyebrow">KONTO I SYNCHRONIZACJA ONLINE</p><h2>Dane na różnych urządzeniach</h2>
    <p>Wysyłanie i pobieranie odbywa się wyłącznie po kliknięciu. Dane zdrowotne przechowuje dostawca online; nie wysyłaj ich, jeśli nie akceptujesz tego ryzyka.</p>
    ${session
      ? `<p>Zalogowano jako <strong>${esc(session.email)}</strong>.</p>
        <div class="button-row"><button class="button button-secondary" type="button" data-cloud-action="upload">Zapisz kopię online</button><button class="button button-secondary" type="button" data-cloud-action="download">Wczytaj kopię online</button></div>
        <div class="divider"></div><p class="muted">Link daje wyłącznie dostęp do odczytu. Utworzenie nowego linku unieważni poprzedni.</p>
        <div class="button-row"><button class="button button-secondary" type="button" data-cloud-action="share">Utwórz / odśwież link podglądu</button><button class="button button-danger" type="button" data-cloud-action="revoke">Unieważnij link</button><button class="button button-quiet" type="button" data-cloud-action="signout">Wyloguj</button></div>
        ${createdShareUrl ? `<label class="field">Skopiuj i prześlij partnerowi ten link<input readonly value="${esc(createdShareUrl)}" /></label>` : ''}
      `
      : `<form class="cloud-login-form">
        <label class="field">E-mail<input data-cloud-email type="email" autocomplete="email" /></label>
        <label class="field">Hasło<input data-cloud-password type="password" autocomplete="current-password" /></label>
        <div class="button-row"><button class="button button-primary" type="submit" data-cloud-action="signin">Zaloguj się</button><button class="button button-secondary" type="button" data-cloud-action="signup">Utwórz konto</button></div>
      </form>`}
    <p class="cloud-status" role="status"></p>
    <p class="import-help">Kod PIN chroni tylko to urządzenie. Partnerzy uzyskują dostęp wyłącznie przez osobny link tylko do odczytu, który można unieważnić.</p>
  </section>`;
}

function defaultBleedingProfile(averagePeriodDays: number): BleedingProfile {
  const startDays = Math.min(2, averagePeriodDays);
  const endDays = averagePeriodDays > startDays ? 1 : 0;
  return {
    startDays,
    startLevel: 'heavy',
    middleDays: averagePeriodDays - startDays - endDays,
    middleLevel: 'medium',
    endDays,
    endLevel: 'light',
  };
}

function renderPeriodCalendarImport(standaloneForm = true): string {
  if (!pendingPeriodImport || !periodBleedingProfile) return '';
  const levels = (selected: string) => selectOptions(bleedingProfileLabels, selected);
  const formOpen = standaloneForm
    ? '<form id="period-import-form" class="period-import-form">'
    : '<div class="period-import-form">';
  const formClose = standaloneForm ? '</form>' : '</div>';
  const phase = (
    title: string,
    key: 'start' | 'middle' | 'end',
    days: number,
    level: string,
  ) => `<label class="profile-phase"><strong>${title}</strong><span class="profile-days"><input name="${key}Days" type="number" min="0" max="30" step="1" value="${days}" aria-label="Liczba dni: ${title}" /> dni</span><select name="${key}Level" aria-label="Nasilenie: ${title}">${levels(level)}</select></label>`;
  const periods = pendingPeriodImport.periods;
  const profileDays = periodBleedingProfile.startDays + periodBleedingProfile.middleDays + periodBleedingProfile.endDays;
  const preview = periods.slice(0, 5).map((period) =>
    `<li>${formatDate(period.startDate, { day: 'numeric', month: 'short', year: 'numeric' })}${period.endDate ? `–${formatDate(period.endDate, { day: 'numeric', month: 'short' })}` : ' · brak daty końca'}</li>`,
  ).join('');
  return `<section class="period-import-panel" aria-labelledby="period-import-title">
    <div class="section-title"><div><p class="eyebrow">PODGLĄD IMPORTU</p><h3 id="period-import-title">Ustaw typowy przebieg krwawienia</h3></div><span class="count-pill">${periods.length} okresów</span></div>
    <p class="import-help">Daty początku zostaną zachowane. Zamiast nieznanych poziomów z eksportu, Cykl utworzy dla każdego początku ten sam, edytowalny profil. Długość profilu wyznaczy liczbę importowanych dni krwawienia; daty końca z eksportu służą tylko do oszacowania średniej: <strong>${pendingPeriodImport.averagePeriodDays} dni</strong>.</p>
    <details class="import-preview"><summary>Pokaż wykryte daty</summary><ul>${preview}${periods.length > 5 ? `<li>i ${periods.length - 5} kolejnych</li>` : ''}</ul></details>
    ${formOpen}
      <div class="profile-grid">
        ${phase('Początek', 'start', periodBleedingProfile.startDays, periodBleedingProfile.startLevel)}
        ${phase('Środek', 'middle', periodBleedingProfile.middleDays, periodBleedingProfile.middleLevel)}
        ${phase('Koniec', 'end', periodBleedingProfile.endDays, periodBleedingProfile.endLevel)}
      </div>
      <p class="profile-summary" data-profile-summary>Łącznie: ${profileDays} dni na okres</p>
      <p class="import-help">Profil obowiązuje od dnia rozpoczęcia. Oryginalne poziomy krwawienia nie występują w tych plikach, więc wartości wstępne są tylko propozycją — sprawdź i zmień je przed importem. Inne zapisane obserwacje dla tych dat pozostaną bez zmian.</p>
      <p class="period-import-error" role="alert"></p>
      <div class="button-row">${standaloneForm ? `<button class="button button-primary" type="submit">${icon('upload')} Importuj ${periods.length} okresów</button>` : ''}<button class="button button-quiet" type="button" data-action="cancel-period-import">${standaloneForm ? 'Anuluj' : 'Wybierz inne pliki'}</button></div>
    ${formClose}
  </section>`;
}

function renderOnboarding(): void {
  app.innerHTML = `<main class="onboarding">
    <div class="onboarding-brand"><span class="brand-mark">${icon('wave')}</span><span>cykl</span></div>
    <div class="onboarding-copy"><p class="eyebrow">TWOJE OBSERWACJE, TWOJE TEMPO</p><h1>Więcej uważności.<br/>Mniej zgadywania.</h1><p>Cykl to prywatny dziennik. Dane pozostają lokalne, dopóki samodzielnie nie włączysz synchronizacji online.</p></div>
    <div class="onboarding-mode" role="group" aria-label="Sposób dodania danych">
      <button class="button ${onboardingMode === 'manual' ? 'button-primary' : 'button-secondary'}" type="button" data-onboarding-mode="manual" aria-pressed="${onboardingMode === 'manual'}">Wprowadź dane ręcznie</button>
      <button class="button ${onboardingMode === 'import' ? 'button-primary' : 'button-secondary'}" type="button" data-onboarding-mode="import" aria-pressed="${onboardingMode === 'import'}">Zaimportuj dane</button>
    </div>
    <form id="onboarding-form" class="card onboarding-form">
      <h2>Zacznijmy od Ciebie</h2>
      <label class="field">Jaki jest Twój cel?<select name="goalMode">${Object.entries(goalLabels).map(([value, label]) => `<option value="${value}" ${settings.goalMode === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="field">Jednostka temperatury<select name="tempUnit"><option value="C" ${settings.tempUnit === 'C' ? 'selected' : ''}>Celsjusz (°C)</option><option value="F" ${settings.tempUnit === 'F' ? 'selected' : ''}>Fahrenheit (°F)</option></select></label>
      ${onboardingMode === 'manual'
        ? `<label class="field">Daty poprzednich początków miesiączki <span class="muted">(opcjonalnie, po jednej w wierszu)</span><textarea name="pastStarts" rows="3" placeholder="2025-01-12"></textarea></label>`
        : `<label class="field">Pliki eksportu lub archiwum ZIP<input id="json-file" type="file" accept=".json,.zip,application/json,application/zip" multiple /></label>
          <label class="field">Hasło do ZIP <span class="muted">(jeśli archiwum jest zaszyfrowane)</span><input id="zip-password" type="password" autocomplete="off" /></label>
          <p class="import-help">Wybierz pliki cykli i wpisów dziennych albo ZIP, który je zawiera. Plik ustawień jest opcjonalny; dane konta ani urządzenia nie są potrzebne.</p>
          <p class="import-file-status import-help" id="import-file-status">Nie wybrano plików.</p>
          <button class="button button-secondary" type="button" data-action="load-import-files">${icon('upload')} Wczytaj wybrane pliki</button>
          <p class="import-error" role="alert"></p>
          ${renderPeriodCalendarImport(false)}`}
      <p class="onboarding-error" role="alert"></p>
      <button class="button button-primary" type="submit">${onboardingMode === 'manual' ? `Utwórz mój dziennik ${icon('arrow')}` : `${icon('upload')} Importuj dane i utwórz dziennik`}</button>
      <p class="disclaimer">To narzędzie nie jest wyrobem medycznym i nie powinno być używane jako samodzielna metoda antykoncepcji.</p>
    </form>
    ${isCloudConfigured() ? `<section class="card cloud-card">
      <p class="eyebrow">MASZ JUŻ KONTO?</p><h2>Odtwórz dane online</h2>
      ${currentCloudSession()
        ? `<p>Zalogowano jako ${esc(currentCloudSession()!.email)}.</p><button class="button button-secondary" type="button" data-cloud-action="download">Wczytaj profil online na to urządzenie</button><button class="button button-quiet" type="button" data-cloud-action="signout">Wyloguj</button>`
        : `<form class="cloud-login-form"><label class="field">E-mail<input data-cloud-email type="email" autocomplete="email" required /></label><label class="field">Hasło<input data-cloud-password type="password" autocomplete="current-password" required /></label><button class="button button-secondary" type="submit" data-cloud-action="signin">Zaloguj się</button></form>`}
      <p class="cloud-status" role="status"></p>
    </section>` : ''}
  </main>`;
  app.querySelectorAll<HTMLButtonElement>('[data-onboarding-mode]').forEach((button) => button.addEventListener('click', () => {
    selectedImportFiles = [];
    onboardingMode = button.dataset.onboardingMode as 'manual' | 'import';
    renderOnboarding();
  }));
  bindImportFileSelection();
  app.querySelector<HTMLButtonElement>('[data-action="load-import-files"]')?.addEventListener('click', () => {
    void loadSelectedImportFiles().catch(showImportError);
  });
  app.querySelector<HTMLButtonElement>('[data-action="cancel-period-import"]')?.addEventListener('click', () => {
    pendingPeriodImport = null;
    periodBleedingProfile = null;
    selectedImportFiles = [];
    renderOnboarding();
  });
  bindProfileInputUpdates();
  const onboardingForm = app.querySelector<HTMLFormElement>('#onboarding-form')!;
  onboardingForm.querySelector<HTMLSelectElement>('[name="goalMode"]')?.addEventListener('change', (event) => {
    settings.goalMode = (event.currentTarget as HTMLSelectElement).value as GoalMode;
  });
  onboardingForm.querySelector<HTMLSelectElement>('[name="tempUnit"]')?.addEventListener('change', (event) => {
    settings.tempUnit = (event.currentTarget as HTMLSelectElement).value as 'C' | 'F';
  });
  onboardingForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const formElement = event.currentTarget as HTMLFormElement;
    const form = new FormData(formElement);
    const nextSettings = {
      ...settings,
      goalMode: form.get('goalMode') as GoalMode,
      tempUnit: form.get('tempUnit') as 'C' | 'F',
    };
    if (onboardingMode === 'import') {
      settings = nextSettings;
      void importPeriodCalendarProfile(formElement).catch(showOnboardingError);
      return;
    }
    void (async () => {
      const starts = String(form.get('pastStarts') ?? '').split(/\s+/).filter(Boolean);
      if (starts.some((date) => !isValidDate(date))) throw new Error('Wpisz prawidłowe daty w formacie RRRR-MM-DD.');
      settings = { ...nextSettings, onboardingComplete: true };
      const initialLogs = [...new Set(starts)].map((date) => ({ ...emptyDailyLog(date), isPeriodStart: true }));
      await replaceAllData(initialLogs, settings);
      logs = await getLogs();
      cycles = await getCycles();
      unlocked = true;
      screen = 'today';
      render();
      showNotice('Twój dziennik jest gotowy. Możesz teraz dodać obserwację.');
    })().catch(showOnboardingError);
  });
  bindCloudControls();
}

function showOnboardingError(error: unknown): void {
  console.error('Nie udało się utworzyć dziennika.', error);
  const errorElement = app.querySelector<HTMLElement>('.onboarding-error');
  if (errorElement) errorElement.textContent =
    error instanceof Error ? error.message : 'Nie udało się utworzyć dziennika. Spróbuj ponownie.';
}

function renderLock(): void {
  app.insertAdjacentHTML('beforeend', `<div class="lock-overlay"><form id="lock-form" class="card lock-card"><span class="brand-mark">${icon('wave')}</span><p class="eyebrow">PRYWATNY DZIENNIK</p><h1>Witaj z powrotem</h1><p>Wpisz swój PIN, aby otworzyć Cykl.</p><label class="field">PIN<input name="pin" type="password" inputmode="numeric" autocomplete="current-password" maxlength="6" required autofocus /></label><p class="lock-error" aria-live="polite"></p><button class="button button-primary" type="submit">Odblokuj</button><button class="button button-danger" type="button" id="lock-reset">Resetuj aplikację i usuń dane</button></form></div>`);
  document.querySelector<HTMLFormElement>('#lock-form')!.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      if (!settings.pinSalt || !settings.pinHash) throw new Error('Brak prawidłowej konfiguracji PIN-u. Użyj resetu aplikacji, aby odzyskać dostęp.');
      const form = new FormData(event.currentTarget as HTMLFormElement);
      const valid = await verifyPin(String(form.get('pin') ?? ''), settings.pinSalt, settings.pinHash);
      if (!valid) {
        document.querySelector('.lock-error')!.textContent = 'Nieprawidłowy PIN. Spróbuj ponownie.';
        return;
      }
      unlocked = true;
      render();
    });
  });
  document.querySelector<HTMLInputElement>('#lock-form input')?.focus();
  document.querySelector<HTMLButtonElement>('#lock-reset')?.addEventListener('click', resetData);
}

function bindImportFileSelection(): void {
  app.querySelector<HTMLInputElement>('#json-file')?.addEventListener('change', (event) => {
    selectedImportFiles = Array.from((event.currentTarget as HTMLInputElement).files ?? []);
    const status = app.querySelector<HTMLElement>('#import-file-status');
    if (status) status.textContent = selectedImportFiles.length
      ? `Wybrane pliki: ${selectedImportFiles.map((file) => file.name).join(', ')}`
      : 'Nie wybrano plików.';
    const error = app.querySelector<HTMLElement>('.import-error');
    if (error) error.textContent = '';
  });
}

async function loadSelectedImportFiles(): Promise<void> {
  if (!selectedImportFiles.length) throw new Error('Najpierw wybierz pliki JSON lub archiwum ZIP.');
  const password = app.querySelector<HTMLInputElement>('#zip-password')?.value ?? '';
  await handleJsonFiles(selectedImportFiles, password);
}

function showImportError(error: unknown): void {
  console.error('Nie udało się wczytać importu.', error);
  const errorElement = app.querySelector<HTMLElement>('.import-error');
  if (errorElement) errorElement.textContent =
    error instanceof Error ? error.message : 'Nie udało się wczytać plików. Sprawdź wybór i spróbuj ponownie.';
}

async function handleJsonFiles(files: File[], password: string): Promise<void> {
  const zipFiles = files.filter((file) => file.name.toLowerCase().endsWith('.zip'));
  if (zipFiles.length > 1) throw new Error('Wybierz jedno archiwum ZIP naraz.');
  const directFiles = files.filter((file) => !file.name.toLowerCase().endsWith('.zip'));
  const parsed = await Promise.all(directFiles.map(async (file) => {
    try {
      return JSON.parse(await file.text()) as unknown;
    } catch {
      throw new Error(`Plik ${file.name} nie zawiera prawidłowego JSON.`);
    }
  }));
  if (zipFiles.length) parsed.push(...await readPeriodCalendarZip(zipFiles[0]!, password));
  const nativeExports = parsed.filter((item): item is { logs: unknown[] } =>
    typeof item === 'object' && item !== null && 'logs' in item && Array.isArray(item.logs));
  if (nativeExports.length) {
    if (files.length !== 1 || nativeExports.length !== 1) {
      throw new Error('Eksport Cyklu wybierz osobno, bez plików z innej aplikacji.');
    }
    selectedImportFiles = [];
    await importJson(await directFiles[0]!.text());
    return;
  }
  if (!settings.onboardingComplete) {
    const onboardingForm = app.querySelector<HTMLFormElement>('#onboarding-form');
    if (onboardingForm) {
      const form = new FormData(onboardingForm);
      settings = {
        ...settings,
        goalMode: form.get('goalMode') as GoalMode,
        tempUnit: form.get('tempUnit') as 'C' | 'F',
      };
    }
  }
  pendingPeriodImport = parsePeriodCalendarExports(parsed);
  periodBleedingProfile = defaultBleedingProfile(pendingPeriodImport.averagePeriodDays);
  selectedImportFiles = [];
  const passwordInput = app.querySelector<HTMLInputElement>('#zip-password');
  if (passwordInput) passwordInput.value = '';
  notice = '';
  if (settings.onboardingComplete) render();
  else renderOnboarding();
}

function bindProfileInputUpdates(): void {
  app.querySelector<HTMLElement>('.period-import-form')?.addEventListener('input', (event) => {
    const container = event.currentTarget as HTMLElement;
    const days = ['startDays', 'middleDays', 'endDays'].map((name) =>
      Number(container.querySelector<HTMLInputElement>(`[name="${name}"]`)?.value));
    if (days.every((value) => Number.isInteger(value) && value >= 0 && value <= 30)) {
      app.querySelector<HTMLElement>('[data-profile-summary]')!.textContent =
        `Łącznie: ${days.reduce((sum, value) => sum + value, 0)} dni na okres`;
    }
    const errorElement = app.querySelector<HTMLElement>('.period-import-error');
    if (errorElement) errorElement.textContent = '';
  });
}

function bindEvents(): void {
  app.querySelectorAll<HTMLButtonElement>('[data-entry-choice]').forEach((button) => button.addEventListener('click', () => {
    const id = button.dataset.entryChoice!;
    if (selectedEntrySections.has(id)) selectedEntrySections.delete(id);
    else selectedEntrySections.add(id);
    const selected = selectedEntrySections.has(id);
    const section = app.querySelector<HTMLElement>(`[data-entry-section="${id}"]`)!;
    section.hidden = !selected;
    section.querySelector('fieldset')!.disabled = !selected;
    button.classList.toggle('selected', selected);
    button.setAttribute('aria-pressed', String(selected));
    button.querySelector('.entry-choice-check')!.innerHTML = icon(selected ? 'check' : 'plus');
    app.querySelector<HTMLElement>('[data-entry-count]')!.textContent =
      selectedEntrySections.size ? `Wybrano: ${selectedEntrySections.size}` : 'Opcjonalnie';
    app.querySelector<HTMLElement>('.entry-empty')!.hidden = selectedEntrySections.size > 0;
    app.querySelector<HTMLElement>('.form-actions')!.hidden = selectedEntrySections.size === 0;
  }));
  app.querySelectorAll<HTMLButtonElement>('[data-screen]').forEach((button) => button.addEventListener('click', () => {
    screen = button.dataset.screen as Screen;
    render();
  }));
  app.querySelector<HTMLButtonElement>('[data-action="theme"]')?.addEventListener('click', () => {
    settings.themeMode = settings.themeMode === 'dark' ? 'light' : 'dark';
    setTheme(settings.themeMode);
    run(async () => saveSettings(settings));
  });
  app.querySelector<HTMLInputElement>('#selected-date')?.addEventListener('change', (event) => {
    selectedDate = (event.currentTarget as HTMLInputElement).value;
    render();
  });
  app.querySelectorAll<HTMLButtonElement>('[data-date]').forEach((button) => button.addEventListener('click', () => {
    selectedDate = button.dataset.date!;
    render();
  }));
  app.querySelector<HTMLSelectElement>('#cycle-select')?.addEventListener('change', (event) => {
    selectedCycleId = (event.currentTarget as HTMLSelectElement).value;
    render();
  });
  app.querySelectorAll<HTMLButtonElement>('[data-action]').forEach((button) => button.addEventListener('click', () => {
    const action = button.dataset.action;
    if (action === 'clear-notice') { notice = ''; render(); }
    if (action === 'today') { selectedDate = new Date().toISOString().slice(0, 10); render(); }
    if (action === 'date-prev' || action === 'date-next') moveDate(action === 'date-prev' ? -1 : 1);
    if (action === 'month-prev' || action === 'month-next') moveMonth(action === 'month-prev' ? -1 : 1);
    if (action === 'edit-selected') { screen = 'today'; render(); }
    if (action === 'add-lh') document.querySelector('#lh-list')?.insertAdjacentHTML('beforeend', lhRow('', 'negative', crypto.randomUUID()));
    if (action === 'remove-lh') button.closest('.lh-row')?.remove();
    if (action === 'delete-log') run(async () => {
      await deleteLog(selectedDate, settings);
      logs = await getLogs();
      cycles = await getCycles();
      showNotice('Wpis został usunięty.');
    });
    if (action === 'add-period-dates') run(addPeriodDates);
    if (action === 'export-json') exportData();
    if (action === 'load-import-files') void loadSelectedImportFiles().catch(showImportError);
    if (action === 'parse-csv') run(async () => parseCsv());
    if (action === 'import-csv') run(importCsv);
    if (action === 'cancel-period-import') {
      pendingPeriodImport = null;
      periodBleedingProfile = null;
      selectedImportFiles = [];
      render();
    }
    if (action === 'reset-data') resetData();
  }));
  app.querySelector<HTMLFormElement>('#daily-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    run(() => saveDailyEntry(event.currentTarget as HTMLFormElement));
  });
  app.querySelector<HTMLFormElement>('#settings-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    run(() => saveSettingsForm(event.currentTarget as HTMLFormElement));
  });
  bindImportFileSelection();
  bindCloudControls();
  app.querySelector<HTMLFormElement>('#period-import-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.currentTarget as HTMLFormElement;
    void importPeriodCalendarProfile(form).catch((error: unknown) => {
      console.error('Import okresów nie powiódł się.', error);
      const errorElement = app.querySelector<HTMLElement>('.period-import-error');
      if (errorElement) errorElement.textContent =
        error instanceof Error ? error.message : 'Import nie powiódł się. Sprawdź ustawienia i spróbuj ponownie.';
    });
  });
  bindProfileInputUpdates();
  app.querySelectorAll<HTMLInputElement>('input[type="radio"][name="bleedingLevel"]').forEach((input) => input.addEventListener('change', () => {
    input.closest('.pill-group')?.querySelectorAll('.pill').forEach((pill) => pill.classList.remove('selected'));
    input.closest('.pill')?.classList.add('selected');
  }));
}

function bindCloudControls(): void {
  app.querySelectorAll<HTMLFormElement>('.cloud-login-form').forEach((form) => {
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const submitter = (event as SubmitEvent).submitter as HTMLButtonElement | null;
      runCloudAction(submitter?.dataset.cloudAction ?? 'signin');
    });
  });
  app.querySelectorAll<HTMLButtonElement>('[data-cloud-action][type="button"]').forEach((button) => {
    button.addEventListener('click', () => runCloudAction(button.dataset.cloudAction ?? ''));
  });
}

function runCloudAction(action: string): void {
  void handleCloudAction(action).catch((error: unknown) => {
    console.error('Operacja konta nie powiodła się.', error);
    setCloudStatus(error instanceof Error ? error.message : 'Operacja konta nie powiodła się.');
  });
}

async function handleCloudAction(action: string): Promise<void> {
  const email = app.querySelector<HTMLInputElement>('[data-cloud-email]')?.value.trim() ?? '';
  const password = app.querySelector<HTMLInputElement>('[data-cloud-password]')?.value ?? '';
  if (action === 'signup' || action === 'signin') {
    if (!email || !password) throw new Error('Wpisz adres e-mail i hasło.');
    if (action === 'signup') {
      const session = await registerCloudAccount(email, password);
      if (!session) {
        render();
        setCloudStatus('Konto utworzono. Potwierdź adres e-mail, a następnie zaloguj się.');
        return;
      }
    } else {
      await signInCloudAccount(email, password);
    }
    createdShareUrl = '';
    if (settings.onboardingComplete) render();
    else renderOnboarding();
    setCloudStatus('Zalogowano. Wczytaj istniejący profil albo utwórz nowy dziennik.');
    return;
  }
  if (action === 'signout') {
    await signOutCloudAccount();
    createdShareUrl = '';
    if (settings.onboardingComplete) render();
    else renderOnboarding();
    return;
  }
  if (action === 'upload') {
    if (!confirm('Wysłać wszystkie zapisane obserwacje i ustawienia na serwer online? PIN urządzenia nie zostanie wysłany.')) return;
    await writeCloudProfile(makeCloudProfile(settings, logs));
    setCloudStatus('Kopia online została zaktualizowana.');
    return;
  }
  if (action === 'download') {
    if (!confirm('Zastąpić dane na tym urządzeniu kopią online? Zapisz osobno te dane, jeśli chcesz je zachować.')) return;
    const profile = await readCloudProfile();
    if (!profile) throw new Error('Na koncie nie ma jeszcze kopii online.');
    settings = {
      ...profile.settings,
      pinEnabled: settings.pinEnabled,
      pinSalt: settings.pinSalt,
      pinHash: settings.pinHash,
      privacyNoticeAcknowledged: settings.privacyNoticeAcknowledged,
      onboardingComplete: true,
    };
    await replaceAllData(profile.logs, settings);
    logs = await getLogs();
    cycles = await getCycles();
    setTheme(settings.themeMode);
    unlocked = !settings.pinEnabled;
    screen = 'today';
    render();
    if (settings.pinEnabled) renderLock();
    else showNotice('Profil online został wczytany na to urządzenie.');
    return;
  }
  if (action === 'share') {
    if (!confirm('Utworzyć link, przez który każda osoba go posiadająca będzie mogła przeglądać wszystkie wpisy w aktualnej kopii online? Możesz unieważnić link w dowolnej chwili.')) return;
    const url = await createReadOnlyShare(makeCloudProfile(settings, logs));
    createdShareUrl = url;
    render();
    setCloudStatus('Link jest aktywny. Skopiuj go i prześlij partnerowi.');
    return;
  }
  if (action === 'revoke') {
    if (!confirm('Unieważnić link partnera? Osoby używające go stracą dostęp.')) return;
    await revokeReadOnlyShare();
    createdShareUrl = '';
    render();
    setCloudStatus('Każdy aktywny link został unieważniony.');
  }
}

function setCloudStatus(message: string): void {
  const status = app.querySelector<HTMLElement>('.cloud-status');
  if (status) status.textContent = message;
  else showNotice(message);
}

function moveDate(amount: number): void {
  const date = new Date(`${selectedDate}T12:00:00`);
  date.setDate(date.getDate() + amount);
  selectedDate = date.toISOString().slice(0, 10);
  render();
}

function moveMonth(amount: number): void {
  const date = new Date(`${selectedDate}T12:00:00`);
  date.setMonth(date.getMonth() + amount);
  selectedDate = date.toISOString().slice(0, 10);
  render();
}

async function saveDailyEntry(formElement: HTMLFormElement): Promise<void> {
  const form = new FormData(formElement);
  const temperatureInput = String(form.get('temperature') ?? '').trim().replace(',', '.');
  const displayedTemp = temperatureInput ? Number(temperatureInput) : NaN;
  const temperatureC = settings.tempUnit === 'C' ? displayedTemp : (displayedTemp - 32) * 5 / 9;
  if (temperatureInput && (!Number.isFinite(temperatureC) || temperatureC < 30 || temperatureC > 42)) {
    throw new Error('Wpisz prawidłową temperaturę w wybranej jednostce.');
  }
  const oldLog = currentLog();
  const temperatureSelected = selectedEntrySections.has('temperature');
  const bleedingSelected = selectedEntrySections.has('bleeding');
  const mucusSelected = selectedEntrySections.has('mucus');
  const lhSelected = selectedEntrySections.has('lh');
  const symptomsSelected = selectedEntrySections.has('symptoms');
  const noteSelected = selectedEntrySections.has('note');
  const lhTimes = form.getAll('lhTime').map(String);
  const lhResults = form.getAll('lhResult').map(String);
  const lhRatios = form.getAll('lhRatio').map(String);
  const lhIds = form.getAll('lhId').map(String);
  const lhTests = lhSelected ? lhTimes.flatMap((time, index) => {
    const ratioText = lhRatios[index]?.trim() ?? '';
    const ratioValue = ratioText ? Number(ratioText) : undefined;
    if (ratioText && (ratioValue === undefined || !Number.isFinite(ratioValue) || ratioValue < 0)) {
      throw new Error('Wartość testu LH musi być liczbą nieujemną.');
    }
    return time || lhResults[index] !== 'negative' || ratioText
      ? [{
        id: lhIds[index] || crypto.randomUUID(),
        testedAt: time,
        result: (lhResults[index] || 'negative') as DailyLog['lhTests'][number]['result'],
        ...(ratioValue !== undefined ? { ratioValue } : {}),
      }]
      : [];
  }) : oldLog.lhTests;
  const symptoms = symptomsSelected ? form.getAll('symptom').map(String).map((label) => ({
    code: label,
    label,
    severity: Math.max(1, Math.min(3, Number(form.get(`severity-${label}`) ?? 1))) as 1 | 2 | 3,
  })) : oldLog.symptoms;
  if (symptomsSelected) {
    const customSymptom = String(form.get('customSymptom') ?? '').trim();
    if (customSymptom) symptoms.push({ code: `custom-${customSymptom}`, label: customSymptom, severity: 1 });
  }
  const bleedingLevel = String(form.get('bleedingLevel') ?? 'none') as BleedingLevel;
  const log: DailyLog = {
    ...oldLog,
    logDate: selectedDate,
    bleedingLevel: bleedingSelected ? bleedingLevel : oldLog.bleedingLevel,
    isPeriodStart: bleedingSelected ? form.has('isPeriodStart') : oldLog.isPeriodStart,
    dailyNote: noteSelected ? String(form.get('dailyNote') ?? '').trim() : oldLog.dailyNote,
    bbt: temperatureSelected ? temperatureInput ? {
      temperatureC,
      ...(String(form.get('measuredAt') ?? '') ? { measuredAt: String(form.get('measuredAt')) } : {}),
      isDisturbed: form.has('disturbed'),
      ...(form.has('disturbed') && form.get('disturbanceReason')
        ? { disturbanceReason: String(form.get('disturbanceReason')) as NonNullable<DailyLog['bbt']>['disturbanceReason'] } : {}),
    } : null : oldLog.bbt,
    mucus: mucusSelected ? Number(form.get('fertilityGrade') ?? 0) > 0 ||
      form.get('sensation') !== 'none' || form.get('appearance') !== 'none'
      ? {
        sensation: String(form.get('sensation')) as NonNullable<DailyLog['mucus']>['sensation'],
        appearance: String(form.get('appearance')) as NonNullable<DailyLog['mucus']>['appearance'],
        fertilityGrade: Number(form.get('fertilityGrade')) as 0 | 1 | 2 | 3,
      }
      : null : oldLog.mucus,
    lhTests,
    symptoms,
  };
  await saveLog(log, settings);
  logs = await getLogs();
  cycles = await getCycles();
  showNotice('Obserwacje zapisane na tym urządzeniu.');
}

async function saveSettingsForm(formElement: HTMLFormElement): Promise<void> {
  const form = new FormData(formElement);
  const next = {
    ...settings,
    goalMode: String(form.get('goalMode')) as GoalMode,
    tempUnit: String(form.get('tempUnit')) as 'C' | 'F',
    defaultLutealDays: Number(form.get('defaultLutealDays')),
    cycleLookbackN: Number(form.get('cycleLookbackN')),
    themeMode: String(form.get('themeMode')) as ThemeMode,
    pinEnabled: form.has('pinEnabled'),
  };
  if (!Number.isInteger(next.defaultLutealDays) || next.defaultLutealDays < 8 || next.defaultLutealDays > 20) {
    throw new Error('Faza lutealna musi mieścić się w zakresie 8–20 dni.');
  }
  if (!Number.isInteger(next.cycleLookbackN) || next.cycleLookbackN < 1 || next.cycleLookbackN > 24) {
    throw new Error('Liczba cykli do analizy musi mieścić się w zakresie 1–24.');
  }
  const pin = String(form.get('pin') ?? '');
  const pinConfirm = String(form.get('pinConfirm') ?? '');
  if (pin || pinConfirm) {
    if (pin !== pinConfirm) throw new Error('Wpisane kody PIN nie są takie same.');
    const hashed = await hashPin(pin);
    next.pinSalt = hashed.salt;
    next.pinHash = hashed.hash;
    next.pinEnabled = true;
  } else if (next.pinEnabled && (!next.pinSalt || !next.pinHash)) {
    throw new Error('Aby włączyć blokadę, ustaw nowy PIN.');
  } else if (!next.pinEnabled) {
    next.pinSalt = null;
    next.pinHash = null;
  }
  settings = next;
  setTheme(settings.themeMode);
  await saveSettings(settings);
  await persistTimeline(logs, settings);
  cycles = await getCycles();
  showNotice('Ustawienia zostały zapisane.');
}

async function addPeriodDates(): Promise<void> {
  const input = document.querySelector<HTMLTextAreaElement>('#bulk-dates')!;
  const dates = input.value.split(/[\s,;]+/).filter(Boolean);
  if (dates.some((date) => !isValidDate(date))) throw new Error('Każda data musi mieć format RRRR-MM-DD.');
  const merged = new Map(logs.map((log) => [log.logDate, log]));
  dates.forEach((date) => merged.set(date, { ...(merged.get(date) ?? emptyDailyLog(date)), isPeriodStart: true }));
  await persistTimeline([...merged.values()], settings);
  logs = await getLogs();
  cycles = await getCycles();
  showNotice(`Dodano ${dates.length} dat rozpoczęcia.`);
}

function exportData(): void {
  const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), settings, logs }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `cykl-eksport-${new Date().toISOString().slice(0, 10)}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
  showNotice('Przygotowano kopię JSON.');
}

async function importJson(value: string): Promise<void> {
  const parsed: unknown = JSON.parse(value);
  if (!parsed || typeof parsed !== 'object' || !('logs' in parsed) || !Array.isArray(parsed.logs)) {
    throw new Error('Plik nie zawiera prawidłowej listy wpisów.');
  }
  const incoming = parsed.logs as DailyLog[];
  if (incoming.some((entry) => !entry || !isValidDate(entry.logDate) || !Array.isArray(entry.lhTests) || !Array.isArray(entry.symptoms))) {
    throw new Error('Plik zawiera wpis o nieprawidłowej strukturze.');
  }
  const merged = new Map(logs.map((log) => [log.logDate, log]));
  incoming.forEach((log) => merged.set(log.logDate, { ...log, cycleId: null }));
  const isInitialSetup = !settings.onboardingComplete;
  const importedSettings = 'settings' in parsed && parsed.settings && typeof parsed.settings === 'object'
    ? { ...settings, ...(parsed.settings as Partial<UserSettings>) }
    : settings;
  importedSettings.onboardingComplete = isInitialSetup || importedSettings.onboardingComplete;
  await replaceAllData([...merged.values()], importedSettings);
  settings = importedSettings;
  logs = await getLogs();
  cycles = await getCycles();
  setTheme(settings.themeMode);
  if (settings.onboardingComplete) {
    unlocked = true;
    screen = 'today';
  }
  showNotice(`Zaimportowano ${incoming.length} wpisów. Daty z pliku zastąpiły istniejące wpisy.`);
}

async function importPeriodCalendarProfile(formElement: HTMLFormElement): Promise<void> {
  if (!pendingPeriodImport) throw new Error('Najpierw wybierz pliki eksportu.');
  const form = new FormData(formElement);
  const profile: BleedingProfile = {
    startDays: Number(form.get('startDays')),
    startLevel: periodLevel(form.get('startLevel')),
    middleDays: Number(form.get('middleDays')),
    middleLevel: periodLevel(form.get('middleLevel')),
    endDays: Number(form.get('endDays')),
    endLevel: periodLevel(form.get('endLevel')),
  };
  const importedLogs = buildBleedingProfileLogs(pendingPeriodImport.periods, profile);
  const merged = new Map(logs.map((log) => [log.logDate, log]));
  importedLogs.forEach((entry) => {
    const existing = merged.get(entry.logDate) ?? emptyDailyLog(entry.logDate);
    merged.set(entry.logDate, {
      ...existing,
      bleedingLevel: entry.bleedingLevel,
      isPeriodStart: existing.isPeriodStart || entry.isPeriodStart,
    });
  });
  const periodCount = pendingPeriodImport.periods.length;
  const dayCount = importedLogs.length;
  const isInitialSetup = !settings.onboardingComplete;
  const nextSettings = isInitialSetup ? { ...settings, onboardingComplete: true } : settings;
  if (isInitialSetup) await replaceAllData([...merged.values()], nextSettings);
  else await persistTimeline([...merged.values()], nextSettings);
  settings = nextSettings;
  logs = await getLogs();
  cycles = await getCycles();
  pendingPeriodImport = null;
  periodBleedingProfile = null;
  if (isInitialSetup) {
    unlocked = true;
    screen = 'today';
  }
  showNotice(`Zaimportowano ${periodCount} okresów i ${dayCount} dni według wybranego profilu. Pozostałe obserwacje zachowano.`);
}

function periodLevel(value: FormDataEntryValue | null): Exclude<BleedingLevel, 'none'> {
  if (typeof value === 'string' && Object.hasOwn(bleedingProfileLabels, value)) {
    return value as Exclude<BleedingLevel, 'none'>;
  }
  throw new Error('Wybierz prawidłowe nasilenie krwawienia dla każdej fazy.');
}

function parseCsv(): void {
  const input = document.querySelector<HTMLTextAreaElement>('#csv-input')!.value.trim();
  const lines = input.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) throw new Error('Wklej nagłówek CSV i co najmniej jeden wiersz danych.');
  const delimiter = lines[0]!.includes(';') ? ';' : ',';
  const parseLine = (line: string): string[] => {
    const fields: string[] = [];
    let value = '';
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index]!;
      if (character === '"' && quoted && line[index + 1] === '"') {
        value += '"';
        index += 1;
      } else if (character === '"') {
        quoted = !quoted;
      } else if (character === delimiter && !quoted) {
        fields.push(value.trim());
        value = '';
      } else {
        value += character;
      }
    }
    if (quoted) throw new Error('Nieprawidłowy CSV: sprawdź zamknięcie cudzysłowów.');
    fields.push(value.trim());
    return fields;
  };
  csvHeaders = parseLine(lines[0]!);
  csvRows = lines.slice(1).map(parseLine);
  if (!csvHeaders.length || csvRows.some((row) => row.length !== csvHeaders.length)) {
    throw new Error('Każdy wiersz CSV musi zawierać tyle samo kolumn co nagłówek.');
  }
  render();
}

async function importCsv(): Promise<void> {
  const indexes = new Map<string, number>();
  app.querySelectorAll<HTMLSelectElement>('[data-csv-map]').forEach((select) => {
    if (select.value !== '') indexes.set(select.dataset.csvMap!, Number(select.value));
  });
  if (!indexes.has('date')) throw new Error('Wskaż kolumnę z datą.');
  const imported: DailyLog[] = csvRows.map((row) => {
    const date = row[indexes.get('date')!]!;
    if (!isValidDate(date)) throw new Error(`Nieprawidłowa data w CSV: ${date}`);
    const entry = emptyDailyLog(date);
    const tempText = indexes.has('temperature') ? row[indexes.get('temperature')!] : '';
    if (tempText) {
      const temperatureC = Number(tempText.replace(',', '.'));
      if (!Number.isFinite(temperatureC) || temperatureC < 30 || temperatureC > 42) {
        throw new Error(`Nieprawidłowa temperatura dla ${date}. CSV powinien zawierać °C.`);
      }
      entry.bbt = { temperatureC, isDisturbed: false };
    }
    if (indexes.has('bleeding')) {
      const value = row[indexes.get('bleeding')!]!.toLowerCase();
      const normalized: Record<string, BleedingLevel> = { none: 'none', brak: 'none', spotting: 'spotting', plamienie: 'spotting', light: 'light', lekkie: 'light', medium: 'medium', średnie: 'medium', heavy: 'heavy', obfite: 'heavy' };
      entry.bleedingLevel = normalized[value] ?? 'none';
    }
    if (indexes.has('periodStart')) entry.isPeriodStart = ['1', 'true', 'tak', 'yes'].includes(row[indexes.get('periodStart')!]!.toLowerCase());
    if (indexes.has('note')) entry.dailyNote = row[indexes.get('note')!] ?? '';
    return entry;
  });
  const merged = new Map(logs.map((log) => [log.logDate, log]));
  imported.forEach((log) => merged.set(log.logDate, log));
  await persistTimeline([...merged.values()], settings);
  logs = await getLogs();
  cycles = await getCycles();
  showNotice(`Zaimportowano ${imported.length} wpisów CSV. Temperatury w pliku muszą być podane w °C.`);
}

function isValidDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function resetData(): void {
  if (!confirm('Czy na pewno usunąć wszystkie obserwacje, cykle i ustawienia z tego urządzenia? Tej czynności nie można cofnąć.')) return;
  run(async () => {
    settings = { ...DEFAULT_SETTINGS, onboardingComplete: false };
    logs = [];
    cycles = [];
    selectedEntryDate = '';
    selectedEntrySections = new Set();
    await replaceAllData([], settings);
    localStorage.removeItem('rytm-theme');
    setTheme('auto');
    renderPrivacyNotice();
  });
}

function showNotice(message: string, error = false): void {
  notice = message;
  noticeIsError = error;
  render();
}

function run(action: () => Promise<void>): void {
  void action().catch((error: unknown) => {
    console.error('Operacja nie powiodła się.', error);
    showNotice(error instanceof Error ? error.message : 'Operacja nie powiodła się. Spróbuj ponownie.', true);
  });
}

function icon(name: string): string {
  const icons: Record<string, IconDefinition> = {
    wave: faWaveSquare,
    sun: faSun,
    calendar: faCalendarDays,
    chart: faChartLine,
    settings: faGear,
    contrast: faCircleHalfStroke,
    lock: faLock,
    'chevron-left': faChevronLeft,
    'chevron-right': faChevronRight,
    thermometer: faTemperatureHalf,
    drop: faDroplet,
    leaf: faLeaf,
    test: faVial,
    heart: faHeart,
    note: faNoteSticky,
    help: faCircleQuestion,
    plus: faPlus,
    close: faXmark,
    check: faCheck,
    arrow: faArrowRight,
    download: faDownload,
    upload: faUpload,
  };
  const definition = icons[name];
  if (!definition) throw new Error(`Nieznana ikona: ${name}`);
  return fontAwesomeIcon(definition, { classes: ['icon'] }).html.join('');
}
