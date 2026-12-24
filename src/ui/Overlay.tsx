import { useWinter, WinterDecor } from './Winter';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ChangeEvent } from 'react';
import { asksTheAi } from './askFirst';
import {
  changedArticles,
  changesSince,
  documentContents, explainEmpty,
  recentChanges,
  searchUnderstood,
  type ChangeEntry,
  type Stage,
  type Part,
  type SearchHit,
  type ServerPack,
} from '../core';
import { serverMeta } from '../data';
import type { PinCard, QuickTarget, Toast } from '../platform/types';
import { usePlatform } from '../platform/PlatformContext';
import type { AppearanceControl } from './appearance';
import { ArticleView } from './ArticleView';
import { CalculatorPanel, type CopyState } from './CalculatorPanel';
import { ChangeDiff, ChangesView, type ChangeRef } from './ChangesView';
import { DepartmentView } from './DepartmentView';
import { DocumentsMenu } from './DocumentsMenu';
import { DocumentContents } from './DocumentContents';
import { memoPlain } from './memoText';
import { caseText, transcribe, useAiChat } from './ai';
import { sendMark } from './feedback';
import type { ScopeChoice } from '../protocol';
import { AiAccess, AiView, TAB_NEEDS, type AiTab } from './AiView';
import { useCapabilities, useRoles } from './roles';
import { cardText } from './AnswerView';
import { DocumentView } from './DocumentView';
import { TrainerView } from './TrainerView';
import { useQuickQuiz } from './quickQuiz';
import { LawyerView } from './LawyerView';
import { useLawyerCheck } from './lawyer';
import { DetentionView } from './DetentionView';
import { useDetentionReview } from './detention';
import { useTrainer } from './trainer';
import { useDocumentWriter } from './documents';
import { CasesView } from './CasesView';
import { BackIcon, BookIcon, CalculatorIcon, ChevronDownIcon, CloseIcon, DocumentsIcon, HomeIcon, NewsIcon, MemoIcon, MicIcon, OrganizationIcon, ProfileIcon, SearchIcon, ServerIcon, SettingsIcon, SparkIcon } from './icons';
import { HomeBoosts } from './HomeBoosts';
import { HomeDashboard } from './HomeDashboard';
import { usePopular } from './popular';
import { SideRail } from './SideRail';
import { canRecord, startRecording, type Recording } from './voice';
import { DEFAULT_NOTE_HOTKEY, DEFAULT_OPACITY, NOTES_NEXT_HOTKEY_KEY, NOTES_PREV_HOTKEY_KEY, DEFAULT_TIMER_HOTKEY, DEFAULT_VOICE_HOTKEY, NOTE_HOTKEY_KEY, NOTE_KEY, OPACITY_KEY, TIMER_HOTKEY_KEY, VOICE_HOTKEY_KEY, applyOpacity, clampOpacity } from './overlaySettings';
import { formatHotkey, type Profile } from './profile';
import { OrganizationChoice } from './OrganizationChoice';
import { PinSurface } from './PinSurface';
import { PrivacyView } from './PrivacyView';
import { ReleaseNotesView } from './ReleaseNotesView';
import { aiPinCard, articlePinCard, calculatorPinCard, phrasesPinCard, timerPinCard } from './pinCards';
import { CALCULATOR_ID, MIN_WIDTH, PHRASES_ID, TIMER_ID, hasCard, pinCard, placeOf, unpinCard, updateCard, type Place } from './pinLayout';
import { NOTES_KEY, NOTES_PLACE_KEY, hideNotes, noteOnShow, notesPlace, notesShown, refreshNotes, restoreNotes, showNote, showNotes, turnNotes, type Note } from './notes';
import { freeOf } from './keymap';
import { usePins } from './usePins';
import { typedNumber, useCharges } from './useCharges';
import { useQuickBridge } from './useQuickBridge';
import { intentWhere } from './intent';
import { TARGET_NEEDS } from './quickCommands';
import { applyPreset, cardCount, deletePreset, nextPresetName, presetsKey, readPresets, savePreset, type PinPreset } from './pinPresets';
import { formatDate } from './lawBits';
import { ResizeEdges } from './ResizeEdges';
import { ResultRow } from './ResultRow';
import { entryPart, hitKey, useSaved } from './saved';
import { ServerChoice } from './ServerChoice';
import { SettingsView, type SettingsSection } from './SettingsView';
import { NoResults } from './NoResults';
import { Dropdown } from './Dropdown';
import { forgetHotkey, trackHotkey, useTakenHotkeys } from './hotkeys';
import { PHRASE_KEYS, PHRASE_KEYS_SETTING, fillPhrase, usePhrases } from './phrases';
import { PhrasesBlock } from './PhrasesBlock';
import { usePlayerCard } from './player';
import { reportText } from './report';
import { aiCapabilitiesOf, isFaction } from '../account/capabilities';
import { useStats } from './stats';
import { useAnnouncements } from './announcements';
import { useSurvey } from './surveys';
import { useMemos } from './memos';
import { MemosView, memoDay } from './MemosView';
import { WikiView, type WikiNavigation } from './WikiView';
import { factionName } from './AdminView';
import { Avatar } from './ProfileView';
import { useAccount } from '../account/AccountContext';
import type { Laws } from './laws';
import { APP_VERSION } from './about';
import { WhatsNewView } from './WhatsNewView';
import { CHANGELOG, SEEN_VERSION_KEY, compareVersions, notesSince, type VersionNotes } from './whatsNew';
import { UpdateBanner } from './UpdateBanner';
import { DISMISSED_KEY, TOASTED_KEY, useUpdates } from './updates';
import { MEMOS } from './features';

/** How many times the overlay was started: its key hints show everywhere for the first few. */
const HINT_LAUNCHES_KEY = 'hints.launches';
/** Starts with the key hints everywhere; after them, only on the empty search (skyze: less noise). */
const HINT_LAUNCHES = 5;

/** Put off with «Позже», the notice that signing in will be required is not shown again. */
const LOGIN_NOTICE_KEY = 'login.notice';

/** «1 результат», «3 результата», «11 результатов». */
function plural(n: number, [one, few, many]: [string, string, string]): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} ${one}`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} ${few}`;
  return `${n} ${many}`;
}

/** The version of the laws the user last saw, per server. */
const seenKey = (server: string) => `laws.seen:${server}`;
/** Articles changed this recently are marked in the results. */
const CHANGED_DAYS = 14;
/** How far back «Что изменилось» from the settings goes. */
const LIST_DAYS = 60;

/** Where the calculator's card was last left over the game, and how big it was made (issue #22). */
const CALCULATOR_PLACE_KEY = 'pins.calculator';


/**
 * Timings of the push-to-talk key, in milliseconds: a «pressed» sooner than `repeat` after the last event is the key
 * repeating while held; a hold ends `holdEnd` after the repeats stop; a «let go» sooner than `tap` after the start is
 * a tap; a recording shorter than `shortest` holds no question.
 */
export const TALK = { repeat: 250, holdEnd: 450, tap: 700, shortest: 800 };

/** Whether the user has selected some text, which Ctrl+C should copy instead of the charges. */
function hasSelectedText(): boolean {
  const active = document.activeElement;
  if ((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.selectionStart !== active.selectionEnd) return true;
  return !!window.getSelection()?.toString();
}

export function Overlay({
  pack,
  profile,
  onEditProfile,
  onProfile,
  onCapturing,
  capturing = false,
  laws,
  newUser = false,
  appearance,
}: {
  pack: ServerPack;
  profile: Profile;
  /** The theme and the accent, changed in the settings. */
  appearance?: AppearanceControl;
  /** Opens the first-launch steps again: server, organisation and hotkey in a row. */
  onEditProfile: () => void;
  /** Saves a changed profile — the server, the organisation or the hotkey, changed in the settings. */
  onProfile: (next: Profile) => void;
  /** While a hotkey is being recorded no global hotkey may be registered. */
  onCapturing: (capturing: boolean) => void;
  /** A hotkey is being recorded in the settings: no global hotkey may be registered meanwhile. */
  capturing?: boolean;
  /** Checking for newer laws from the settings, and what the last check found. */
  laws?: Pick<Laws, 'status' | 'check'>;
  /** This session began at the first launch: there is nothing new to tell. */
  newUser?: boolean;
}) {
  const platform = usePlatform();
  const searchRef = useRef<HTMLInputElement | HTMLTextAreaElement>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<SearchHit | null>(null);
  const [selected, setSelected] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** The faction's memos (ticket 17): a page of their own, from the side column. */
  const [memosOpen, setMemosOpen] = useState(false);
  /** A page of the wiki to open with it: a job pressed among the home screen's boosts. */
  const [wikiEntry, setWikiEntry] = useState<string>();
  /** «Отдел»: what the organisation does by the law, a topic of it open or the whole page. */
  const [department, setDepartment] = useState<{ topic: string | null } | null>(null);
  const departmentScroll = useRef(new Map<string, number>());
  // The wiki of Russia Online: a page of its own, like the memos.
  const [wikiOpen, setWikiOpen] = useState(false);
  const wikiNavigation = useRef<WikiNavigation>(null);
  const memos = useMemos();
  /** The part of the settings the side column asked for: the account from the profile, what is pinned from the pin. */
  const [settingsFocus, setSettingsFocus] = useState<{ section: SettingsSection; at: number }>();
  const { status: accountStatus } = useAccount();
  const account = accountStatus.kind === 'signed-in' ? accountStatus.account : null;
  // Signing in becomes required with the next version: a player not signed in is told so on the home
  // screen until they sign in or put it off.
  const [loginNoticeOff, setLoginNoticeOff] = useState(true);
  useEffect(() => {
    void platform.readSetting<string>(LOGIN_NOTICE_KEY).then((saved) => setLoginNoticeOff(saved === 'later'));
  }, [platform]);
  const loginNotice = accountStatus.kind === 'signed-out' && !loginNoticeOff;
  const [menuOpen, setMenuOpen] = useState(false);
  const winter = useWinter();
  const [opacity, setOpacity] = useState(DEFAULT_OPACITY);
  const organization = pack.organizations.find((o) => o.id === profile.organization);
  const boostDocuments = organization?.documents;
  // A document picked in the menu narrows the search; with no query it shows as a table of contents.
  const [scopeId, setScopeId] = useState<string | null>(null);
  const scope = scopeId ? pack.documents.find((d) => d.id === scopeId) : undefined;
  // What the query asks narrows where it looks (roadmap 2Б): «что ему впаяют за кражу» — the punishments.
  // «Искать везде» turns that off for the query as typed.
  const [everywhereFor, setEverywhereFor] = useState<string | null>(null);
  const { hits, intent } = useMemo(
    () => searchUnderstood(pack, query, { boostDocuments, document: scope?.id, everywhere: everywhereFor === query }),
    [pack, query, boostDocuments, scope, everywhereFor],
  );
  // Found nothing: where it looked and what to try (roadmap 1В), only then worked out.
  const noResults = useMemo(
    () => (hits.length ? null : explainEmpty(pack, query, { boostDocuments, document: scope?.id })),
    [hits, pack, query, boostDocuments, scope],
  );
  const contents = useMemo(() => (scope ? documentContents(scope) : []), [scope]);
  const summary = [pack.server.name, isFaction(organization) ? organization.name : null].filter(Boolean).join(' · ');

  // The AI analysis: while it is open, the search field takes the situation instead of a query.
  const [aiOpen, setAiOpen] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const chat = useAiChat(platform, pack, organization);
  // The AI screen has two tabs: analysing a situation, and writing a document about it.
  const [aiTab, setAiTab] = useState<AiTab>('chat');
  // What the AI may do for this player: by the organisation in their profile (the checks of an officer's actions
  // are the state's), the inner workings for the admin.
  const { mine } = useRoles();
  const aiCan = useMemo(() => aiCapabilitiesOf({ admin: !!mine?.admin, organization }), [mine?.admin, organization]);
  // What the player may do here, told to the quick search: it offers only the commands they can use (roadmap 2В).
  const memberCan = useCapabilities({ server: pack.server.id, organization });
  const quickCan = useMemo(() => [...aiCan, ...memberCan].sort(), [aiCan, memberCan]);
  const writer = useDocumentWriter(platform, pack, boostDocuments, aiCan.has('ai.official_documents'));
  const trainer = useTrainer(platform, pack, boostDocuments, aiCan.has('ai.practice'));
  const quickQuiz = useQuickQuiz(pack, trainer.documents);
  const [practiceMode, setPracticeMode] = useState<'quick' | 'ai'>('quick');
  const lawyer = useLawyerCheck(platform, pack, boostDocuments, aiCan.has('ai.check'));
  const detention = useDetentionReview(platform, pack, boostDocuments, aiCan.has('ai.check'));
  // The organisation changed to one without the mode on show: back to the analysis.
  useEffect(() => {
    if (!aiCan.has(TAB_NEEDS[aiTab])) setAiTab('chat');
  }, [aiTab, aiCan]);
  /** The field is the AI's, not the search's: an article opened from the answer gives it back to the search. */
  const aiMode = aiOpen && !open;
  useLayoutEffect(() => { searchRef.current?.focus(); }, [aiMode]);
  useLayoutEffect(() => {
    if (aiMode && aiTab === 'trainer' && trainer.phase === 'answering') searchRef.current?.focus();
  }, [aiMode, aiTab, trainer.phase]);

  // The keyboard follows the personal column first, then server-wide suggestions.
  const saved = useSaved(platform, pack);
  const { lookup, favoriteKeys, recentKeys, favorites, recent, toggleFavorite, updateRecent } = saved;
  const popular = usePopular(pack.server.id, lookup);
  const view: 'home' | 'contents' | 'results' = query.trim() ? 'results' : scope ? 'contents' : 'home';
  const home = view === 'home';
  const listed = home ? [...favorites, ...recent, ...popular] : view === 'contents' ? contents.flatMap((group) => group.hits) : hits;
  const current = Math.min(selected, listed.length - 1);
  // A question typed into the search: «Спросить ИИ» stands first and chosen, Enter asks (askFirst.ts); ↓ goes on
  // to the articles, where Enter is the calculator's again.
  const askFirst = view === 'results' && asksTheAi(query);
  const [pastOffer, setPastOffer] = useState(false);
  useEffect(() => setPastOffer(false), [query]);
  const offerChosen = askFirst && !pastOffer;
  const remember = (hit: SearchHit) => {
    saved.remember(hit);
    // On the home lists the article moves to the top of the recent ones; the selection goes with it.
    if (home && !favoriteKeys.includes(hitKey(hit))) setSelected(favorites.length);
  };

  // New versions of the app, offered under the header; the privacy policy, opened from the settings.
  const updates = useUpdates();
  // A new version is told once over the game, top right, even with the overlay hidden: the offer under
  // the header is seen only by whoever opens the helper. One put off with «Позже» is not told again.
  const [previewToast, setPreviewToast] = useState<Toast | null>(null);
  const found = updates.status.kind === 'available' ? updates.status.update.version : null;
  useEffect(() => {
    if (!found) return;
    let active = true;
    void Promise.all([platform.readSetting<string>(TOASTED_KEY), platform.readSetting<string>(DISMISSED_KEY)]).then(([told, putOff]) => {
      if (!active || told === found || putOff === found) return;
      const toast: Toast = {
        id: `update-${found}`,
        title: 'Вышло обновление Кремлёвского Ассистента',
        text: `Версия ${found}. Откройте ассистент (${formatHotkey(profile.hotkey)}) и нажмите «Обновить».`,
      };
      void platform.showToast(toast);
      // In the browser there is no window over the game: the stand-in scene shows the notice itself.
      if (platform.kind === 'browser') setPreviewToast(toast);
      void platform.writeSetting(TOASTED_KEY, found);
    });
    return () => {
      active = false;
    };
  }, [found, platform, profile.hotkey]);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [organizationOpen, setOrganizationOpen] = useState(false);
  /** The server and the organisation picked from the header, both on one screen. */
  const [switchOpen, setSwitchOpen] = useState(false);
  const [serverOpen, setServerOpen] = useState(false);
  // «Что нового»: once after the app was updated — every version since the one last run — and the whole
  // history from the settings.
  const [whatsNew, setWhatsNew] = useState<{ title: string; sections: VersionNotes[]; backLabel: string } | null>(null);
  useEffect(() => {
    void platform.readSetting<string>(SEEN_VERSION_KEY).then((seen) => {
      if (seen !== APP_VERSION) void platform.writeSetting(SEEN_VERSION_KEY, APP_VERSION);
      // Just installed, the same version, or an older one put back: nothing to tell.
      if (newUser || seen === APP_VERSION || (seen !== undefined && compareVersions(seen, APP_VERSION) > 0)) return;
      const sections = notesSince(seen, APP_VERSION);
      if (sections.length) setWhatsNew({ title: `Кремлёвский Ассистент обновлён до версии ${APP_VERSION}`, sections, backLabel: 'Закрыть' });
    });
    // Once, at the start of the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform]);
  // «Что нового» of the version on offer, opened from the offer.
  const [notesOpen, setNotesOpen] = useState(false);
  const offered = updates.status.kind === 'available' || updates.status.kind === 'failed' ? updates.status.update : null;
  const notesFor = notesOpen ? offered : null;

  // «Что изменилось»: shown once after an update of the laws, and from the settings. Articles changed in the
  // last two weeks are marked in the results and lead to «было → стало».
  const [changesView, setChangesView] = useState<{ entries: ChangeEntry[]; title: string } | null>(null);
  const [diff, setDiff] = useState<ChangeRef | null>(null);
  const changed = useMemo(() => changedArticles(recentChanges(pack, new Date(), CHANGED_DAYS)), [pack]);
  useEffect(() => {
    const key = seenKey(pack.server.id);
    void platform.readSetting<string>(key).then((seen) => {
      // The first launch has nothing to compare with; later, whatever came since the last one shows once.
      const fresh = seen === undefined ? [] : changesSince(pack, seen);
      if (fresh.length) setChangesView({ entries: fresh, title: 'С прошлого обновления' });
      if (seen !== pack.version) void platform.writeSetting(key, pack.version);
    });
  }, [platform, pack]);
  // The home screen's banner: the latest update of the laws, until its changes have been on screen once.
  const latestChange = useMemo(() => recentChanges(pack, new Date(), CHANGED_DAYS)[0], [pack]);
  const bannerKey = `changes.banner:${pack.server.id}`;
  const [bannerSeen, setBannerSeen] = useState<string | null | undefined>(null);
  useEffect(() => {
    setBannerSeen(null);
    void platform.readSetting<string>(bannerKey).then(setBannerSeen);
  }, [platform, bannerKey]);
  useEffect(() => {
    if (!changesView || !latestChange || bannerSeen === latestChange.version) return;
    setBannerSeen(latestChange.version);
    void platform.writeSetting(bannerKey, latestChange.version);
  }, [changesView, latestChange, bannerSeen, platform, bannerKey]);
  const banner = latestChange && bannerSeen !== null && bannerSeen !== latestChange.version ? latestChange : undefined;

  const showRecentChanges = () => {
    setOpen(null);
    setDiff(null);
    setChangesView({ entries: recentChanges(pack, new Date(), LIST_DAYS), title: `За ${LIST_DAYS} дней` });
  };
  /** The article as it is now, for a change: to open it whole. */
  const hitForArticle = (articleId: string): SearchHit | undefined => {
    for (const document of pack.documents) {
      const article = document.articles.find((a) => a.id === articleId);
      if (article) return { article, document, part: entryPart(article) };
    }
    return undefined;
  };
  const changeOf = (hit: SearchHit) => changed.get(hit.article.id);

  // Calculator: charges of both codes, the mode and the offender for the whole detention, the fine typed in (useCharges).
  const rules = pack.calculator;
  const { charges, setCharges, setMode, setOffender, fineInput, setFineInput, priority, setPriority, priorityLevels, result, calculable, addable, inCalculator, entryOf, updateCharge, calculatorOpen } = useCharges(rules);
  // What the player does, for their profile and — unless turned off — the author's anonymous counts.
  function changeServer(id: string) {
    if (id === profile.server) return;
    const keep = serverMeta(id).organizations.some((o) => o.id === profile.organization);
    setCharges([]);
    setOpen(null);
    setQuery('');
    setSelected(0);
    setScopeId(null);
    setEverywhereFor(null);
    setChangesView(null);
    setDiff(null);
    setDepartment(null);
    onProfile({ ...profile, server: id, organization: keep ? profile.organization : 'none' });
  }

  const count = useStats(platform, pack.server.id);
  // The author's notice to every player, from GitHub (ticket 26).
  const announcements = useAnnouncements(pack.server.id);
  // A short poll of the team's, never required: one question, ready answers, asked once.
  const survey = useSurvey(pack.server.id);
  const [side, setSide] = useState<'left' | 'right'>('left');
  const toggleCharge = (hit: SearchHit) => {
    const key = hitKey(hit);
    if (!inCalculator(hit)) {
      remember(hit);
      count({ kind: 'charge', article: key });
      if (charges.length === 0) count({ kind: 'calculation' });
    }
    setCharges((list) =>
      list.some((c) => c.key === key) ? list.filter((c) => c.key !== key) : [...list, { key, hit, stage: 'done', amount: '', days: '', unpaid: '' }],
    );
    searchRef.current?.focus();
  };
  /** Articles the AI found, into the calculator: the ones not in it yet, at the stage the AI saw. */
  const addCharges = (hits: (SearchHit & { stage?: Stage })[]) => {
    const fresh = hits.filter((hit) => addable(hit) && !inCalculator(hit));
    fresh.forEach(remember);
    setCharges((list) => [
      ...list,
      ...fresh.filter((hit) => !list.some((c) => c.key === hitKey(hit))).map((hit) => ({ key: hitKey(hit), hit, stage: hit.stage ?? 'done', amount: '', days: '', unpaid: '' })),
    ]);
  };

  // Pinned over the game: any number of cards, each where the user dragged it, kept for the next launch (usePins).
  // Pinning an article leaves the overlay open for the next search; pinning the calculator hides it.
  const { groups, setGroups, surface } = usePins(platform, pack.server.id);

  // Sets of pinned cards saved under a name, per server, to put back over the game at once.
  const [presets, setPresets] = useState<PinPreset[]>([]);
  const presetsSetting = presetsKey(pack.server.id);
  useEffect(() => {
    let active = true;
    setPresets([]);
    void platform.readSetting(presetsSetting).then((saved) => {
      if (active) setPresets(readPresets(saved));
    });
    return () => {
      active = false;
    };
  }, [platform, presetsSetting]);
  const changePresets = (change: (list: PinPreset[]) => PinPreset[]) => {
    const next = change(presets);
    setPresets(next);
    void platform.writeSetting(presetsSetting, next);
  };

  // A question over the game: hold the push-to-talk key and speak, let go — the AI's short answer is pinned over
  // the game as a card, and the overlay stays hidden. Notices over the game say what is going on meanwhile.
  const [voiceHotkey, setVoiceHotkey] = useState(DEFAULT_VOICE_HOTKEY);
  useEffect(() => {
    void platform.readSetting<string>(VOICE_HOTKEY_KEY).then((saved) => setVoiceHotkey(saved ?? DEFAULT_VOICE_HOTKEY));
  }, [platform]);
  const changeVoiceHotkey = (accelerator: string) => {
    setVoiceHotkey(accelerator);
    void platform.writeSetting(VOICE_HOTKEY_KEY, accelerator);
  };
  /**
   * Two ways to ask, told apart by what Windows reports of the key:
   * - held: a key held down repeats «pressed» every few dozen milliseconds (and may report «let go» between the
   *   repeats); the question ends a moment after the repeats stop — when the key is really let go;
   * - tapped: a press, then a pause, then another press ends the question.
   * A «let go» ends it only when the key is not repeating and was held a while: a quick one is the tap's own.
   */
  const talk = useRef({
    recording: null as Recording | null,
    startedAt: 0,
    lastEvent: 0,
    held: false,
    toldTap: false,
    holdTimer: undefined as ReturnType<typeof setTimeout> | undefined,
    starting: false,
    thinking: false,
  });
  const notice = (title: string, text?: string) => void platform.showToast({ id: `talk-${Date.now()}`, title, ...(text ? { text } : {}) });
  /** The first spoken question fetches the speech model: the wait is said, once. */
  const downloadingSpeech = () => notice('Скачиваю распознавание речи', 'Один раз, около 45 МБ. Дальше голос распознаётся прямо на компьютере.');
  const talkDown = useRef(async () => {});
  const talkUp = useRef(async () => {});
  const finishTalk = useRef(async () => {});
  talkDown.current = async () => {
    const state = talk.current;
    const now = Date.now();
    const gap = now - state.lastEvent;
    state.lastEvent = now;
    if (state.recording) {
      if (gap < TALK.repeat) {
        // The key repeats: it is being held. The question ends when the repeats stop.
        state.held = true;
        clearTimeout(state.holdTimer);
        state.holdTimer = setTimeout(() => void finishTalk.current(), TALK.holdEnd);
      } else {
        // A new press after a pause: the tapped question is over.
        await finishTalk.current();
      }
      return;
    }
    if (state.starting || state.thinking) return;
    if (!canRecord()) return notice('Микрофон недоступен', 'Спросить голосом не получится на этом компьютере.');
    state.starting = true;
    state.held = false;
    state.toldTap = false;
    try {
      state.recording = await startRecording(() => void finishTalk.current());
      state.startedAt = Date.now();
      notice('Слушаю…', `Говорите, пока держите ${formatHotkey(voiceHotkey)}. Или отпустите и нажмите ещё раз, когда договорите.`);
    } catch {
      notice('Не получилось включить микрофон', 'Windows: «Параметры» → «Конфиденциальность» → «Микрофон».');
    } finally {
      state.starting = false;
    }
  };
  talkUp.current = async () => {
    const state = talk.current;
    state.lastEvent = Date.now();
    // Held and repeating: the repeats stopping ends it, not a «let go» that may come between them.
    if (!state.recording || state.held) return;
    if (Date.now() - state.startedAt < TALK.tap) {
      // Let go at once: a tap — the recording goes on until the next press.
      if (!state.toldTap) notice('Слушаю…', `Скажите вопрос и нажмите ${formatHotkey(voiceHotkey)} ещё раз.`);
      state.toldTap = true;
      return;
    }
    await finishTalk.current();
  };
  finishTalk.current = async () => {
    const state = talk.current;
    clearTimeout(state.holdTimer);
    const recording = state.recording;
    if (!recording) return;
    state.recording = null;
    state.held = false;
    if (Date.now() - state.startedAt < TALK.shortest) {
      recording.cancel();
      return notice('Слишком коротко', `Держите ${formatHotkey(voiceHotkey)} всё время, пока говорите, — или нажмите, скажите и нажмите ещё раз.`);
    }
    state.thinking = true;
    try {
      notice('Думаю…');
      const question = await transcribe(platform, await recording.stop(), downloadingSpeech);
      if (!question) return notice('Не расслышал вопрос', 'Говорите чуть громче или ближе к микрофону.');
      const answer = await chat.send(question, undefined, { brief: true });
      if (!answer) return notice('ИИ ещё отвечает на прошлый вопрос');
      if (answer.failed) return notice('ИИ не ответил', answer.text);
      setGroups((list) => pinCard(list, aiPinCard(answer.id, question, answer.analysis ? cardText(answer.analysis) : answer.text), surface()));
    } catch (error) {
      notice('ИИ не ответил', error instanceof Error ? error.message : String(error));
    } finally {
      state.thinking = false;
    }
  };
  // Registered while no hotkey is being recorded in the settings, and never on the overlay's own key.
  useEffect(() => {
    if (capturing || !voiceHotkey || voiceHotkey === profile.hotkey) return;
    trackHotkey(
      platform,
      'voice',
      voiceHotkey,
      platform.registerVoiceHotkey(
        voiceHotkey,
        () => void talkDown.current(),
        () => void talkUp.current(),
      ),
      'Вопрос голосом по ней не запишется.',
    );
    return () => {
      forgetHotkey('voice');
      void platform.unregisterVoiceHotkey();
    };
  }, [platform, voiceHotkey, capturing, profile.hotkey]);
  useEffect(() => () => talk.current.recording?.cancel(), []);

  /** An article came into the calculator from the bar: the calculator is pinned over the game, to see it there (issue #20). */
  const [pinFromQuick, setPinFromQuick] = useState(false);
  // The quick search (ticket 27): its own key shows its bar over the game; what the bar asks is done here (useQuickBridge).
  const { quickHotkey, changeQuickHotkey } = useQuickBridge(platform, {
    capturing,
    taken: [profile.hotkey, voiceHotkey],
    state: { charges: charges.map((c) => c.key), recent: recentKeys, can: quickCan },
    actions: {
      charge: (key) => {
        const hit = lookup(key);
        if (hit && !inCalculator(hit)) {
          toggleCharge(hit);
          setPinFromQuick(true);
        }
      },
      remember: (key) => {
        const hit = lookup(key);
        if (hit) remember(hit);
      },
      clearRecent: () => updateRecent(() => []),
      clearCharges: () => setCharges([]),
      ask: (question) => openAi(question),
      open: (to) => openFromQuick(to),
    },
  });
  // «Очистить» on the calculator's card over the game empties the calculator, and the card goes with it (issue #23).
  useEffect(() => platform.onCalculatorCleared(() => setCharges([])), [platform]);

  const pinnedCalculator = hasCard(groups, CALCULATOR_ID);
  // The calculator comes back where it was last left, even after a restart.
  const calculatorPlace = useRef<Place | undefined>(undefined);
  useEffect(() => {
    void platform.readSetting<Place>(CALCULATOR_PLACE_KEY).then((place) => {
      if (place && Number.isFinite(place.x) && Number.isFinite(place.y)) calculatorPlace.current ??= place;
    });
  }, [platform]);
  const calculatorAt = JSON.stringify(placeOf(groups, CALCULATOR_ID) ?? null);
  useEffect(() => {
    const place = JSON.parse(calculatorAt) as Place | null;
    if (!place) return;
    calculatorPlace.current = place;
    void platform.writeSetting(CALCULATOR_PLACE_KEY, place);
  }, [platform, calculatorAt]);
  const placeFor = (card: PinCard) => (card.id === CALCULATOR_ID ? calculatorPlace.current : undefined);
  const togglePin = (card: PinCard) =>
    setGroups((list) => (hasCard(list, card.id) ? unpinCard(list, card.id) : pinCard(list, card, surface(), placeFor(card))));

  // The pinned total follows the calculator, and goes when the charges do.
  const calculatorCard = useMemo(
    () => (calculatorOpen && result ? calculatorPinCard(result, typedNumber(fineInput)) : null),
    [calculatorOpen, result, fineInput],
  );
  useEffect(() => {
    setGroups((list) => (calculatorCard ? updateCard(list, calculatorCard) : unpinCard(list, CALCULATOR_ID)));
  }, [calculatorCard]);
  // From the quick search, the calculator comes over the game at once, where the player is.
  useEffect(() => {
    if (!pinFromQuick || !calculatorCard) return;
    setPinFromQuick(false);
    setGroups((list) => (hasCard(list, CALCULATOR_ID) ? list : pinCard(list, calculatorCard, surface(), calculatorPlace.current)));
  }, [pinFromQuick, calculatorCard]);

  const [copyState, setCopyState] = useState<CopyState>('idle');
  const copyTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(copyTimer.current), []);
  const copyCharges = () => {
    if (!result?.charge) return;
    const show = (state: CopyState) => {
      setCopyState(state);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopyState('idle'), 1500);
    };
    platform.writeClipboard(result.charge!).then(
      () => show('copied'),
      () => show('failed'),
    );
  };
  // A report out of the charges, for those who file them: the state's services (issue #40).
  const [playerCard] = usePlayerCard(platform);
  const [reportState, setReportState] = useState<CopyState>('idle');
  const reportTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reportTimer.current), []);
  const copyReport = () => {
    if (!result?.charge || !organization) return;
    const show = (state: CopyState) => {
      setReportState(state);
      clearTimeout(reportTimer.current);
      reportTimer.current = setTimeout(() => setReportState('idle'), 1500);
    };
    const text = reportText({ result, fineTyped: typedNumber(fineInput), server: pack.server.name, organization: organization.name, player: playerCard });
    platform.writeClipboard(text).then(
      () => show('copied'),
      () => show('failed'),
    );
  };
  // Phrases for the game's chat (issue #40): the faction's, kept ready. A click or a key puts one into the
  // clipboard; the player pastes it into the chat. Nothing is ever typed into the game.
  const phrasesControl = usePhrases(platform, pack.server.id, isFaction(organization) ? organization : undefined);
  const { phrases } = phrasesControl;
  const fillOwn = (text: string) => fillPhrase(text, { player: playerCard, organization: organization?.name });
  const [phraseKeys, setPhraseKeys] = useState('');
  useEffect(() => {
    void platform.readSetting<string>(PHRASE_KEYS_SETTING).then((saved) => setPhraseKeys(typeof saved === 'string' ? saved : ''));
  }, [platform]);
  const changePhraseKeys = (keys: string) => {
    setPhraseKeys(keys);
    void platform.writeSetting(PHRASE_KEYS_SETTING, keys);
  };
  /** By its key, over the game: into the clipboard, and a notice that it is there. */
  const pressPhrase = useRef<(index: number) => void>(() => {});
  pressPhrase.current = (index) => {
    const phrase = phrases[index];
    if (!phrase) return;
    void platform.writeClipboard(fillOwn(phrase.text));
    void platform.showToast({ id: `phrase-${phrase.id}-${Date.now()}`, title: `Скопировано: ${phrase.title}`, text: 'Вставьте в чат игры: Ctrl+V' });
  };
  const keyed = phraseKeys ? Math.min(PHRASE_KEYS, phrases.length) : 0;
  useEffect(() => {
    if (capturing || !keyed) return;
    const names = Array.from({ length: keyed }, (_, i) => `phrase-${i + 1}`);
    names.forEach((name, i) => trackHotkey(platform, name, `${phraseKeys}+${i + 1}`, platform.registerShortcut(name, `${phraseKeys}+${i + 1}`, () => pressPhrase.current(i)), null));
    return () =>
      names.forEach((name) => {
        forgetHotkey(name);
        void platform.unregisterShortcut(name);
      });
  }, [platform, phraseKeys, keyed, capturing]);
  const takenPhraseKeys = useTakenHotkeys('phrase-');
  // Pinned over the game, the card follows the list and the profile.
  const phrasesCardText = JSON.stringify(phrases.map((p) => ({ title: p.title, text: fillOwn(p.text) })));
  const phrasesCard = useMemo(() => phrasesPinCard(JSON.parse(phrasesCardText)), [phrasesCardText]);
  useEffect(() => {
    setGroups((list) => (phrasesCard.actions?.length ? updateCard(list, phrasesCard) : unpinCard(list, PHRASES_ID)));
  }, [phrasesCard]);

  // The detention timer (issue #40): its key starts the count the moment the handcuffs go on — a small card
  // over the game — and stops it; the next press starts anew. For the forces of the state.
  const [timerHotkey, setTimerHotkey] = useState(DEFAULT_TIMER_HOTKEY);
  useEffect(() => {
    void platform.readSetting<string>(TIMER_HOTKEY_KEY).then((saved) => setTimerHotkey(typeof saved === 'string' ? saved : DEFAULT_TIMER_HOTKEY));
  }, [platform]);
  const changeTimerHotkey = (accelerator: string) => {
    setTimerHotkey(accelerator);
    void platform.writeSetting(TIMER_HOTKEY_KEY, accelerator);
  };
  const [timer, setTimer] = useState<{ since: number; stopped?: number } | null>(null);
  const toggleTimer = useCallback(() => setTimer((now) => (!now || now.stopped ? { since: Date.now() } : { ...now, stopped: Date.now() })), []);
  const detains = !!organization?.force;
  useEffect(() => {
    if (capturing || !detains || !timerHotkey || timerHotkey === profile.hotkey || timerHotkey === voiceHotkey || timerHotkey === quickHotkey) return;
    trackHotkey(platform, 'timer', timerHotkey, platform.registerShortcut('timer', timerHotkey, toggleTimer), 'Таймер задержания по ней не запустится.');
    return () => {
      forgetHotkey('timer');
      void platform.unregisterShortcut('timer');
    };
  }, [platform, timerHotkey, detains, capturing, profile.hotkey, voiceHotkey, quickHotkey, toggleTimer]);
  // The timer is its card: started, it is pinned; its card closed over the game, the timer is over.
  useEffect(() => {
    setGroups((list) => {
      if (!timer) return unpinCard(list, TIMER_ID);
      const card = timerPinCard(timer.since, timer.stopped);
      if (hasCard(list, TIMER_ID)) return updateCard(list, card);
      // A small card: only the time is on it.
      return pinCard(list, card, surface()).map((group) => (group.id === TIMER_ID && !group.width ? { ...group, width: MIN_WIDTH } : group));
    });
  }, [timer]);
  const timerShown = hasCard(groups, TIMER_ID);
  const timerWasShown = useRef(false);
  useEffect(() => {
    if (timerWasShown.current && !timerShown) setTimer(null);
    timerWasShown.current = timerShown;
  }, [timerShown]);

  // The notes (issue #40, `notes.ts`): written in «Закреплённые», each under a heading of its own, kept on this
  // computer only; over the game one block that follows the text, a page a note. Their key shows and hides it.
  const [notes, setNotes] = useState<Note[]>(() => restoreNotes(undefined, undefined));
  const notesRef = useRef(notes);
  notesRef.current = notes;
  useEffect(() => {
    void Promise.all([platform.readSetting<Note[]>(NOTES_KEY), platform.readSetting<string>(NOTE_KEY)]).then(([saved, legacy]) => {
      const restored = restoreNotes(saved, legacy);
      setNotes(restored);
      // The one note of before goes over to the list once; its key is left for an older version to read.
      if (!Array.isArray(saved)) void platform.writeSetting(NOTES_KEY, restored);
    });
  }, [platform]);
  const notesPinned = notesShown(groups);
  const changeNotes = (next: Note[]) => {
    setNotes(next);
    void platform.writeSetting(NOTES_KEY, next);
    setGroups((list) => refreshNotes(list, next));
  };
  const notesWhere = useRef<Place | undefined>(undefined);
  useEffect(() => {
    void platform.readSetting<Place>(NOTES_PLACE_KEY).then((saved) => {
      if (saved && typeof saved.x === 'number' && typeof saved.y === 'number') notesWhere.current = saved;
    });
  }, [platform]);
  const pinNotes = (on: boolean) =>
    setGroups((list) => {
      if (on) return showNotes(list, notesRef.current, surface(), notesWhere.current);
      const place = notesPlace(list);
      if (place) {
        notesWhere.current = place;
        void platform.writeSetting(NOTES_PLACE_KEY, place);
      }
      return hideNotes(list);
    });
  const [noteHotkey, setNoteHotkey] = useState('');
  useEffect(() => {
    // Never set: the key is on; set empty: the player turned it off.
    void platform.readSetting<string>(NOTE_HOTKEY_KEY).then((saved) => setNoteHotkey(typeof saved === 'string' ? saved : DEFAULT_NOTE_HOTKEY));
  }, [platform]);
  const changeNoteHotkey = (accelerator: string) => {
    setNoteHotkey(accelerator);
    void platform.writeSetting(NOTE_HOTKEY_KEY, accelerator);
  };
  const [noteFocusAt, setNoteFocusAt] = useState<number>();
  // The section is opened by a function set further down; the key reaches it through this.
  const openNote = useRef(() => {});
  /** The key: the notes over the game, or off it — the assistant left closed, the game keeping the focus. None
   * written yet, it opens «Закреплённые» to write one. */
  const pressNotes = useRef(() => {});
  pressNotes.current = () => {
    if (notesPinned) pinNotes(false);
    else if (notesRef.current.some((note) => note.text.trim())) pinNotes(true);
    else openNote.current();
  };
  // Every key before the notes' own, in the order of «Клавиши» (`keyUses` in `KeysBlock.tsx`): a key two things
  // were given is the earlier one's, and the later one is not registered.
  const phraseAccelerators = Array.from({ length: keyed }, (_, i) => `${phraseKeys}+${i + 1}`);
  const heldBeforeNotes = [profile.hotkey, voiceHotkey, quickHotkey, detains ? timerHotkey : '', ...phraseAccelerators];
  const heldText = heldBeforeNotes.join('\n');
  useEffect(() => {
    if (capturing || !freeOf(noteHotkey, heldText.split('\n'))) return;
    trackHotkey(platform, 'note', noteHotkey, platform.registerShortcut('note', noteHotkey, () => pressNotes.current()), 'Заметки по ней не появятся.');
    return () => {
      forgetHotkey('note');
      void platform.unregisterShortcut('note');
    };
  }, [platform, noteHotkey, capturing, heldText]);

  // Turning the notes over the game with the assistant shut (a player asked, 24.10.2026): on and back, and each note
  // on a key of its own. Not on show, «on» and «back» bring them up; a note's key on its own page hides them.
  const [notesNext, setNotesNext] = useState('');
  const [notesPrev, setNotesPrev] = useState('');
  useEffect(() => {
    void Promise.all([platform.readSetting<string>(NOTES_NEXT_HOTKEY_KEY), platform.readSetting<string>(NOTES_PREV_HOTKEY_KEY)]).then(([next, prev]) => {
      setNotesNext(typeof next === 'string' ? next : '');
      setNotesPrev(typeof prev === 'string' ? prev : '');
    });
  }, [platform]);
  const changeNotesNext = (accelerator: string) => {
    setNotesNext(accelerator);
    void platform.writeSetting(NOTES_NEXT_HOTKEY_KEY, accelerator);
  };
  const changeNotesPrev = (accelerator: string) => {
    setNotesPrev(accelerator);
    void platform.writeSetting(NOTES_PREV_HOTKEY_KEY, accelerator);
  };
  const turnNotesBy = useRef((_by: number) => {});
  turnNotesBy.current = (by) => {
    if (notesPinned) setGroups((list) => turnNotes(list, by));
    else pressNotes.current();
  };
  const pressNote = useRef((_id: string) => {});
  pressNote.current = (id) => {
    const note = notesRef.current.find((n) => n.id === id);
    if (!note?.text.trim()) return openNote.current();
    if (notesPinned && noteOnShow(groups) === id) return pinNotes(false);
    setGroups((list) => showNote(list, notesRef.current, id, surface(), notesWhere.current));
  };
  /** The notes' keys after the others, each registered only when no key before it holds the same. */
  const noteKeys = [
    { name: 'notes-next', hotkey: notesNext, press: () => turnNotesBy.current(1) },
    { name: 'notes-prev', hotkey: notesPrev, press: () => turnNotesBy.current(-1) },
    ...notes.map((note) => ({ name: `note:${note.id}`, hotkey: note.hotkey ?? '', press: () => pressNote.current(note.id) })),
  ];
  const noteKeysText = noteKeys.map((key) => `${key.name} ${key.hotkey}`).join('\n');
  useEffect(() => {
    if (capturing) return;
    const held = [...heldText.split('\n'), noteHotkey];
    const registered: string[] = [];
    for (const key of noteKeys) {
      if (!freeOf(key.hotkey, held)) continue;
      held.push(key.hotkey);
      registered.push(key.name);
      trackHotkey(platform, key.name, key.hotkey, platform.registerShortcut(key.name, key.hotkey, key.press), 'Заметки по ней не перелистнутся.');
    }
    return () =>
      registered.forEach((name) => {
        forgetHotkey(name);
        void platform.unregisterShortcut(name);
      });
    // The keys are the text above: a note written on, its key the same, registers nothing anew.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [platform, capturing, heldText, noteHotkey, noteKeysText]);

  /** Ctrl+C copies the charges, unless there is text selected to copy. Says whether it did. */
  const copyShortcut = useRef<() => boolean>(() => false);
  copyShortcut.current = () => {
    if (!result?.charge || hasSelectedText()) return false;
    copyCharges();
    return true;
  };

  // Keep the calculator inside the current monitor bounds.
  useEffect(() => {
    setSide('right');
    void platform.retractWindow();
  }, [calculatorOpen, platform]);
  useEffect(() => () => void platform.retractWindow(), [platform]);

  const aiBusy = aiTab === 'document' ? writer.busy : aiTab === 'trainer' ? trainer.phase !== 'answering' : aiTab === 'lawyer' ? lawyer.busy : aiTab === 'detention' ? detention.busy : chat.busy;
  const submitAiDraft = () => {
    if (!aiDraft.trim() || aiBusy) return;
    if (aiTab === 'document') void writer.write(aiDraft);
    else if (aiTab === 'trainer') void trainer.reply(aiDraft);
    else if (aiTab === 'lawyer') void lawyer.check(aiDraft);
    else if (aiTab === 'detention') void detention.review(aiDraft);
    else void chat.send(aiDraft);
    setAiDraft('');
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!aiMode && e.key === 'Backspace' && !query && scope) {
      // Backspace in an empty field takes the document off, as if it were the first word.
      e.preventDefault();
      clearScope();
      return;
    }
    // In the AI analysis Enter sends the situation; the list keys have no list to walk.
    if (aiMode) {
      if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        submitAiDraft();
      }
      return;
    }
    // «Что изменилось» and «было → стало» are read with the mouse; the list keys would move a hidden selection.
    if (whatsNew || settingsOpen || memosOpen || wikiOpen || switchOpen || organizationOpen || serverOpen || notesFor || privacyOpen || diff || (changesView && !open)) return;
    if (open) {
      // Enter in an open article puts its part into the calculator, or takes it out.
      if (e.key === 'Enter' && addable(open)) {
        e.preventDefault();
        toggleCharge({ ...open, part: entryPart(open.article, open.part) });
      }
      return;
    }
    if (offerChosen) {
      if (e.key === 'Enter') {
        e.preventDefault();
        openAi(query);
      } else if (e.key === 'ArrowDown' && listed.length) {
        e.preventDefault();
        setPastOffer(true);
        setSelected(0);
      }
      return;
    }
    if (!listed.length) return;
    const input = e.currentTarget;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelected(Math.min(current + 1, listed.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (askFirst && current === 0) setPastOffer(false);
      else setSelected(Math.max(current - 1, 0));
    } else if (e.key === 'Enter') {
      // Enter puts a punished article into the calculator; an article without a punishment opens instead.
      e.preventDefault();
      const selectedHit = listed[current];
      if (!selectedHit) return;
      const hit = wideWorkspace && previewPart && !home ? { ...selectedHit, part: previewPart } : selectedHit;
      if (addable(hit)) toggleCharge(hit);
      else openHit(hit);
    } else if (e.key === 'ArrowRight' && input.selectionStart === input.value.length && input.selectionEnd === input.value.length) {
      // → opens the article once the caret is at the end, so it still moves the caret through the text.
      e.preventDefault();
      openHit(listed[current]);
    }
  };

  const clearScope = () => {
    setScopeId(null);
    setOpen(null);
    setSelected(0);
    searchRef.current?.focus();
  };
  const pickDocument = (id: string) => {
    setScopeId(id);
    setQuery('');
    setOpen(null);
    setSelected(0);
    setMenuOpen(false);
    searchRef.current?.focus();
  };

  // A spoken question: the microphone until pressed again, then Gemini writes it down and the AI takes it up.
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const recording = useRef<Recording | null>(null);
  useEffect(() => () => recording.current?.cancel(), []);
  const voiceFailed = (text: string) => {
    openAi();
    chat.note(text);
  };
  const stopVoice = async () => {
    const current = recording.current;
    if (!current) return;
    recording.current = null;
    setVoice('transcribing');
    try {
      const text = await transcribe(platform, await current.stop(), downloadingSpeech);
      if (text && aiOpen && aiTab === 'document') void writer.write(text);
      else if (text && aiOpen && aiTab === 'trainer') void trainer.reply(text);
      else if (text && aiOpen && aiTab === 'lawyer') void lawyer.check(text);
      else if (text && aiOpen && aiTab === 'detention') void detention.review(text);
      else if (text) openAi(text);
      else voiceFailed('Не расслышал вопрос. Нажмите 🎤 и говорите чуть громче или ближе к микрофону.');
    } catch (error) {
      voiceFailed(error instanceof Error ? error.message : String(error));
    } finally {
      setVoice('idle');
    }
  };
  const toggleVoice = async () => {
    if (voice === 'recording') return void stopVoice();
    if (voice !== 'idle') return;
    try {
      recording.current = await startRecording(() => void stopVoice());
      setVoice('recording');
    } catch {
      voiceFailed(
        'Не получилось включить микрофон. Проверьте, что он подключён и что Windows разрешает к нему доступ: «Параметры» → «Конфиденциальность» → «Микрофон».',
      );
    }
  };

  // Earlier conversations with the AI, from the header.
  const [historyOpen, setHistoryOpen] = useState(false);

  /** Opens the AI analysis over whatever was on show; with a text — what was typed in the search — asks about it at once. */
  const openAi = (text?: string) => {
    setAiOpen(true);
    setHistoryOpen(false);
    setSwitchOpen(false);
    setOpen(null);
    setMenuOpen(false);
    setDepartment(null);
    setMemosOpen(false);
    setWikiOpen(false);
    setSettingsOpen(false);
    setChangesView(null);
    setDiff(null);
    setPrivacyOpen(false);
    setWhatsNew(null);
    if (text?.trim()) {
      void chat.send(text);
      setQuery('');
    }
    searchRef.current?.focus();
  };

  /** Esc steps back one layer at a time: a screen over the settings → the settings → menu → article →
   * search text → document → hide the overlay. */
  const stepBack = useRef<() => void>(() => {});
  stepBack.current = () => {
    if (menuOpen) setMenuOpen(false);
    else if (whatsNew) setWhatsNew(null);
    else if (switchOpen) setSwitchOpen(false);
    else if (organizationOpen) setOrganizationOpen(false);
    else if (serverOpen) setServerOpen(false);
    else if (notesFor) setNotesOpen(false);
    else if (privacyOpen) setPrivacyOpen(false);
    else if (diff) setDiff(null);
    else if (changesView && settingsOpen) setChangesView(null);
    else if (settingsOpen) setSettingsOpen(false);
    else if (memosOpen) setMemosOpen(false);
    else if (wikiOpen) { if (!wikiNavigation.current?.back()) setWikiOpen(false); }
    else if (open) setOpen(null);
    else if (department?.topic) setDepartment({ topic: null });
    else if (department) setDepartment(null);
    else if (historyOpen) setHistoryOpen(false);
    else if (aiOpen) setAiOpen(false);
    else if (changesView) setChangesView(null);
    else if (query) {
      setQuery('');
      setSelected(0);
    } else if (scope) clearScope();
    else void platform.hideOverlay();
    searchRef.current?.focus();
  };

  // On the window, not an element: a clicked result disappears and takes the focus with it.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // By the physical key, or by the letter in either layout when the key is unknown.
      const isC = e.code === 'KeyC' || (!e.code && (e.key === 'c' || e.key === 'с'));
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && isC) {
        if (copyShortcut.current()) e.preventDefault();
        return;
      }
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      stepBack.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const aiSourceReturn = useRef<{ top: number; details: boolean[] } | null>(null);
  const openHit = (hit: SearchHit) => {
    if (aiOpen && !open && contentRef.current) {
      aiSourceReturn.current = {
        top: contentRef.current.scrollTop,
        details: [...contentRef.current.querySelectorAll<HTMLDetailsElement>('.ai details')].map((detail) => detail.open),
      };
    }
    if (department && !open) departmentScroll.current.set(department.topic ?? '', contentRef.current?.scrollTop ?? 0);
    setOpen(hit);
    remember(hit);
    count({ kind: 'open', article: hitKey(hit) });
    searchRef.current?.focus();
  };
  // Back from an article (or any screen over the list) the list is where it was left, not at its top;
  // what is opened starts at its own top.
  const contentRef = useRef<HTMLDivElement>(null);
  const listScroll = useRef(0);
  const documentScroll = useRef({ id: '', top: 0 });
  /** The side menu's sections: each closes what is on screen and opens its own. */
  const openSection = (section: 'search' | 'documents' | 'switch' | 'pinned' | 'settings' | 'profile' | 'memos' | 'department' | 'wiki') => {
    setWhatsNew(null);
    setOrganizationOpen(false);
    setServerOpen(false);
    setPrivacyOpen(false);
    setDiff(null);
    // «Что изменилось» shown after an update of the laws gives way too: left open, it stood in the settings' place.
    setChangesView(null);
    setAiOpen(false);
    setHistoryOpen(false);
    setMenuOpen(section === 'documents');
    setSwitchOpen(section === 'switch');
    setSettingsOpen(section === 'pinned' || section === 'settings' || section === 'profile');
    setMemosOpen(section === 'memos');
    setDepartment(section === 'department' ? { topic: null } : null);
    setWikiOpen(section === 'wiki');
    setWikiEntry(undefined);
    // The profile is the account at the top of the settings; the pin, what is pinned in them.
    setSettingsFocus(section === 'profile' ? { section: 'account', at: Date.now() } : section === 'pinned' ? { section: 'pinned', at: Date.now() } : undefined);
    searchRef.current?.focus();
  };
  /** A part of the assistant, from a command of the quick search (roadmap 2В): only one the player may use. */
  const openFromQuick = (to: QuickTarget) => {
    const needs = TARGET_NEEDS[to];
    if (needs && !quickCan.includes(needs)) return;
    switch (to) {
      case 'favorites':
        openSection('search');
        setQuery('');
        setScopeId(null);
        setSelected(0);
        return;
      case 'rules': {
        openSection('search');
        const rules = pack.documents.find((d) => d.kind === 'rules');
        if (rules) pickDocument(rules.id);
        return;
      }
      case 'pinned':
      case 'memos':
      case 'wiki':
      case 'settings':
        openSection(to);
        return;
      case 'history':
        openAi();
        setHistoryOpen(true);
        return;
      default:
        openAi();
        setAiTab(to);
    }
  };
  // The note's key: the overlay shown on «Закреплённое», the cursor in the note.
  openNote.current = () => {
    void platform.showOverlay();
    openSection('pinned');
    setNoteFocusAt(Date.now());
  };

  /** The settings are a page of their own (direction C): their name in the header, no search. */
  const inner = settingsOpen ? 'Настройки' : memosOpen ? 'Памятки' : wikiOpen ? 'Вики' : department && !open ? 'Отдел' : null;
  // Back from them the search is there again, with the focus.
  useEffect(() => {
    if (!inner) searchRef.current?.focus();
  }, [inner]);

  // The key hints: everywhere for the first starts, then only on the empty search, where there is nothing else.
  const [launches, setLaunches] = useState<number | null>(null);
  useEffect(() => {
    void platform.readSetting<number>(HINT_LAUNCHES_KEY).then((saved) => {
      const count = (saved ?? 0) + 1;
      setLaunches(count);
      void platform.writeSetting(HINT_LAUNCHES_KEY, count);
    });
  }, [platform]);
  const showHints = launches !== null && (launches <= HINT_LAUNCHES || (!inner && !aiMode && !open && !scope && !query.trim()));

  const onList = !whatsNew && !settingsOpen && !memosOpen && !wikiOpen && !department && !switchOpen && !organizationOpen && !serverOpen && !notesFor && !privacyOpen && !diff && !open && !changesView && !aiOpen;
  const wasOnList = useRef(onList);
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (content && onList !== wasOnList.current) content.scrollTop = onList ? listScroll.current : 0;
    wasOnList.current = onList;
  }, [onList]);

  // A source starts at its top; returning restores the department page or topic's place.
  useLayoutEffect(() => {
    if (department && contentRef.current) contentRef.current.scrollTop = open ? 0 : departmentScroll.current.get(department.topic ?? '') ?? 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [department?.topic, open]);

  // Restore native disclosure controls before restoring the source's reading position.
  useLayoutEffect(() => {
    const content = contentRef.current;
    if (!aiOpen || !content) { aiSourceReturn.current = null; return; }
    if (open) { content.scrollTop = 0; return; }
    const saved = aiSourceReturn.current;
    if (!saved) return;
    content.querySelectorAll<HTMLDetailsElement>('.ai details').forEach((detail, index) => { detail.open = saved.details[index] ?? false; });
    content.scrollTop = saved.top;
    aiSourceReturn.current = null;
  }, [aiOpen, open]);

  /** The article's part as a hit of its own, for the calculator. */
  const partHit = (hit: SearchHit, part?: Part): SearchHit => ({ article: hit.article, document: hit.document, part: part ?? entryPart(hit.article) });
  const rowFor = (hit: SearchHit, i: number, inChapter = false, tile = false) => (
    <div role="listitem" key={hitKey(hit)}>
      <ResultRow
        hit={hit}
        selected={i === current && !offerChosen}
        inChapter={inChapter}
        tile={tile}
        changed={!!changeOf(hit)}
        onOpen={() => {
          if (!home) setSelected(i);
          if (!home && !department && !aiOpen && wideWorkspace) {
            remember(hit);
            count({ kind: 'open', article: hitKey(hit) });
            searchRef.current?.focus();
          } else openHit(hit);
        }}
        calculator={addable(hit) ? { added: inCalculator(hit), onToggle: () => toggleCharge(hit) } : undefined}
      />
    </div>
  );

  const [wideWorkspace, setWideWorkspace] = useState(window.innerWidth > 1100);
  useEffect(() => {
    const content = contentRef.current;
    const resize = () => setWideWorkspace(window.innerWidth > 1100 && (!content || content.clientWidth === 0 || content.clientWidth >= 640));
    window.addEventListener('resize', resize);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    if (content) observer?.observe(content);
    resize();
    return () => {
      window.removeEventListener('resize', resize);
      observer?.disconnect();
    };
  }, []);

  const [previewPart, setPreviewPart] = useState<Part>();
  useEffect(() => setPreviewPart(undefined), [query, current, scope?.id]);

  const renderArticle = (articleHit: SearchHit, embedded = false) => (
    <ArticleView
      embedded={embedded}
      article={articleHit.article}
      document={articleHit.document}
      focusPart={articleHit.part}
      backLabel={aiOpen ? 'ИИ-разбор' : department ? 'Отдел' : changesView ? 'Что изменилось' : home ? 'Избранное и недавние' : view === 'contents' ? 'Оглавление' : 'Результаты'}
      changed={(() => {
        const recentChange = changeOf(articleHit);
        return recentChange && recentChange.change.kind === 'changed'
          ? { date: recentChange.entry.version, onOpen: () => setDiff(recentChange) }
          : undefined;
      })()}
      onBack={() => {
        setOpen(null);
        searchRef.current?.focus();
      }}
      monthsPerStar={rules?.stars && articleHit.document.id === rules.criminalCode ? rules.stars.monthsPerStar : undefined}
      calculator={
        addable(articleHit)
          ? { has: (part) => inCalculator(partHit(articleHit, part)), toggle: (part) => toggleCharge(partHit(articleHit, part)) }
          : undefined
      }
      favorite={favoriteKeys.includes(hitKey(articleHit))}
      onFavorite={() => toggleFavorite(articleHit)}
      onFocusPart={(part) => {
        if (embedded) {
          const index = listed.findIndex((hit) => hit.document.id === articleHit.document.id && hit.article.id === articleHit.article.id && hit.part?.number === part.number);
          if (index >= 0) setSelected(index);
          setPreviewPart(part);
          searchRef.current?.focus();
        } else setOpen({ ...articleHit, part });
      }}
      pinned={hasCard(groups, hitKey(articleHit))}
      onPin={() => togglePin(articlePinCard(articleHit, rules))}
    />
  );

  // Shown again, the panel fades in: the window is only hidden, so the class replays the animation.
  const [entering, setEntering] = useState(false);
  useEffect(() => {
    const timer = { id: undefined as ReturnType<typeof setTimeout> | undefined };
    const stop = platform.onOverlayShown(() => {
      setEntering(true);
      clearTimeout(timer.id);
      timer.id = setTimeout(() => setEntering(false), 240);
    });
    return () => {
      clearTimeout(timer.id);
      stop();
    };
  }, [platform]);

  // The search field takes focus on first render and every time the overlay is shown again.
  useEffect(() => {
    searchRef.current?.focus();
    return platform.onOverlayShown(() => searchRef.current?.focus());
  }, [platform]);

  useEffect(() => {
    void platform.readSetting<number>(OPACITY_KEY).then((saved) => {
      const value = clampOpacity(saved ?? DEFAULT_OPACITY);
      setOpacity(value);
      applyOpacity(value);
    });
  }, [platform]);

  const changeOpacity = (value: number) => {
    const clamped = clampOpacity(value);
    setOpacity(clamped);
    applyOpacity(clamped);
    void platform.writeSetting(OPACITY_KEY, clamped);
  };

  /** The field: the search's on top; in the AI section it is the chat's composer at the bottom. */
  const SearchField = aiMode ? 'textarea' : 'input';
  const aiInputLabel = aiTab === 'document' ? 'Описание для документа' : aiTab === 'lawyer' ? 'Требования адвоката' : aiTab === 'detention' ? 'Ход задержания' : aiTab === 'trainer' ? 'Ответ на вопрос экзамена' : 'Сообщение ИИ';
  const searchField = (
    <div className={aiMode ? 'search search--ai search--composer' : 'search'}>
      {!aiMode && <SearchIcon />}
      {scope && !aiMode && (
        <button className="scope" type="button" aria-label={`Искать во всех документах, а не только в ${scope.short}`} title="Искать во всех документах" onClick={clearScope}>
          <span>{scope.short}</span>
          <CloseIcon size={12} />
        </button>
      )}
      <SearchField
        ref={(node: HTMLInputElement | HTMLTextAreaElement | null) => { searchRef.current = node; }}
        className="search__input"
        type={aiMode ? undefined : 'search'}
        rows={aiMode ? 2 : undefined}
        aria-label={aiMode ? aiInputLabel : 'Поиск по законам'}
        aria-describedby={aiMode ? 'ai-composer-help' : undefined}
        title={aiMode ? 'Enter — отправить · Shift+Enter — новая строка' : undefined}
        placeholder={
          aiMode
            ? aiTab === 'document'
              ? 'Опишите, что произошло: кто, где, что сделал…'
              : aiTab === 'trainer'
                ? // The quick tasks are answered above, by a button or 1–4: the field is the AI's exam's, when it asks.
                  trainer.phase === 'answering'
                  ? 'Ваш ответ своими словами…'
                  : 'Ответ на вопрос экзамена с ИИ'
                : aiTab === 'lawyer'
                  ? 'Что требует адвокат: свидание, копию протокола…'
                  : aiTab === 'detention'
                    ? 'Что вы делали при задержании, по порядку…'
                  : chat.answering
                    ? 'Ваш ответ: что бы вы сделали и почему…'
                  : chat.messages.length
                    ? 'Уточните или опишите новую ситуацию…'
                    : 'Опишите ситуацию своими словами…'
            : scope
              ? `Поиск: ${scope.title}`
              : 'Номер или слова: 65, коап 9.8, кража'
        }
        autoComplete="off"
        spellCheck={aiMode}
        value={aiMode ? aiDraft : query}
        onChange={(e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
          if (aiMode) {
            setAiDraft(e.target.value);
            setSettingsOpen(false);
            setPrivacyOpen(false);
            return;
          }
          if (!query.trim() && e.target.value.trim()) count({ kind: 'search' });
          setQuery(e.target.value);
          setAiOpen(false);
          setOpen(null);
          setDiff(null);
          setPrivacyOpen(false);
          setNotesOpen(false);
          setOrganizationOpen(false);
          setServerOpen(false);
          setSettingsOpen(false);
          setWhatsNew(null);
          setChangesView(null);
          setSelected(0);
        }}
        onKeyDown={onSearchKey}
      />
      {canRecord() && (
        <button
          type="button"
          className={voice === 'idle' ? 'mic' : `mic mic--${voice}`}
          aria-label={voice === 'recording' ? 'Остановить запись и спросить ИИ' : 'Спросить ИИ голосом'}
          aria-pressed={voice === 'recording'}
          title={voice === 'recording' ? 'Говорите… нажмите ещё раз, чтобы спросить' : voice === 'transcribing' ? 'Разбираю, что вы сказали…' : 'Спросить голосом'}
          disabled={voice === 'transcribing'}
          onClick={() => void toggleVoice()}
        >
          <MicIcon />
        </button>
      )}
      {aiMode && aiTab === 'chat' && (
        <Dropdown
          variant="pill"
          className="search__scope"
          label="Где искать ответ"
          value={chat.choice}
          onChange={(value) => chat.setChoice(value as ScopeChoice)}
          options={[
            { value: 'auto', label: 'Законы и правила' },
            { value: 'law', label: 'Только законы' },
            { value: 'server_rule', label: 'Только правила сервера' },
          ]}
        />
      )}
      {aiMode && <span id="ai-composer-help" className="ai__composer-help">Enter — отправить · Shift+Enter — новая строка</span>}
      {aiMode ? <button type="button" className="btn btn--primary ai__send" aria-label="Отправить запрос ИИ" disabled={!aiDraft.trim() || aiBusy} onClick={submitAiDraft}>Отправить</button> : <span className="kbd">Esc</span>}
    </div>
  );

  return (
    <AiAccess.Provider value={aiCan}>
    {/* In the browser there is no second window: the stand-in game scene shows the cards itself. */}
    {platform.kind === 'browser' && (
      <PinSurface groups={groups} live onChange={setGroups} onClearCalculator={() => setCharges([])} onCopy={(text) => void platform.writeClipboard(text)} toast={previewToast} onToastEnd={() => setPreviewToast(null)} />
    )}
    <div className={`shell shell--${side}`}>
      {platform.kind === 'tauri' && <ResizeEdges />}
      {calculatorOpen && result && (
        <CalculatorPanel
          result={result}
          onOpenSource={(item) => {
            openSection('search');
            openHit({ article: item.article, document: item.document, part: item.part });
          }}
          onMode={setMode}
          onOffender={setOffender}
          priority={priorityLevels ? { value: priority, levels: priorityLevels, forStars: rules?.stars?.from === 'manual', onChange: setPriority } : undefined}
          fieldsOf={(item) => entryOf(item) ?? { amount: '', days: '', unpaid: '' }}
          onUpdate={updateCharge}
          onRemove={(item) => {
            const key = entryOf(item)?.key;
            setCharges((list) => list.filter((c) => c.key !== key));
          }}
          onClear={() => setCharges([])}
          fineInput={fineInput}
          onFineInput={setFineInput}
          onCopy={copyCharges}
          copyState={copyState}
          onReport={organization?.kind === 'state' ? copyReport : undefined}
          reportState={reportState}
          pinned={pinnedCalculator}
          onPin={() => {
            if (!result) return;
            togglePin(calculatorPinCard(result, typedNumber(fineInput)));
            if (!pinnedCalculator) void platform.hideOverlay();
          }}
        />
      )}
    <div className={entering ? 'overlay glass overlay--enter' : 'overlay glass'} data-winter={winter.options.enabled || undefined}>
      {winter.options.enabled && <WinterDecor {...winter.options} />}
      <SideRail
        top={
          <button className="rail__server" type="button" title="Сервер и организация" aria-label="Сменить сервер или организацию" onClick={() => openSection(switchOpen ? 'search' : 'switch')}>
            <ServerIcon id={pack.server.id} size={24} />
          </button>
        }
        current={settingsOpen ? 'settings' : memosOpen ? 'memos' : wikiOpen ? 'wiki' : department ? 'department' : menuOpen ? 'documents' : switchOpen ? undefined : aiOpen ? 'ai' : 'home'}
        items={[
          // The home screen (skyze): the search on top, the boosts, what players open most, the favourites, the recent.
          { id: 'home', label: 'Главная', icon: <HomeIcon />, shortcut: 1, onSelect: () => openSection('search') },
          {
            id: 'documents',
            label: 'Документы',
            ariaLabel: 'Все документы',
            expanded: menuOpen,
            icon: <DocumentsIcon />,
            shortcut: 2,
            onSelect: () => openSection(menuOpen ? 'search' : 'documents'),
          },
          {
            id: 'calculator',
            label: 'Калькулятор',
            icon: <CalculatorIcon />,
            shortcut: 3,
            disabled: !calculatorOpen,
            hint: calculatorOpen ? undefined : 'Калькулятор появится, когда вы добавите статью кнопкой «+»',
            onSelect: () => document.querySelector<HTMLElement>('.calc button, .calc input')?.focus(),
          },
          {
            id: 'ai',
            label: 'ИИ',
            ariaLabel: 'ИИ-разбор ситуации',
            icon: <SparkIcon />,
            shortcut: 7,
            onSelect: () => (aiOpen ? openSection('search') : openAi()),
          },
          {
            id: 'department',
            label: 'Отдел',
            ariaLabel: 'Отдел: порядок действий по закону',
            icon: <OrganizationIcon id={organization?.id ?? 'none'} size={20} />,
            expanded: !!department,
            onSelect: () => openSection(department ? 'search' : 'department'),
          },
          {
            id: 'wiki',
            label: 'Вики',
            ariaLabel: 'Вики Russia Online',
            icon: <BookIcon />,
            expanded: wikiOpen,
            onSelect: () => openSection(wikiOpen ? 'search' : 'wiki'),
          },
          ...(MEMOS
            ? [
                {
                  id: 'memos',
                  label: 'Памятки',
                  icon: <MemoIcon />,
                  expanded: memosOpen,
                  onSelect: () => openSection(memosOpen ? 'search' : 'memos'),
                },
              ]
            : []),
          {
            id: 'settings',
            label: 'Настройки',
            expanded: settingsOpen,
            icon: <SettingsIcon />,
            shortcut: 5,
            bottom: true,
            onSelect: () => openSection(settingsOpen ? 'search' : 'settings'),
          },
          {
            id: 'profile',
            label: 'Профиль',
            ariaLabel: account ? `Профиль: ${account.name}` : undefined,
            icon: account ? <Avatar account={account} size={26} /> : <ProfileIcon />,
            shortcut: 6,
            bottom: true,
            onSelect: () => openSection('profile'),
          },
        ]}
      />
      <div className="overlay__main">
      <div className="overlay__head" data-tauri-drag-region>
        <span className="brand" data-tauri-drag-region>
          {inner ?? pack.server.name}
        </span>
        {!inner && (
        <button
          className={switchOpen ? 'chip chip--switch chip--on' : 'chip chip--switch'}
          type="button"
          aria-label="Сервер и организация"
          aria-expanded={switchOpen}
          title={summary}
          onClick={() => openSection(switchOpen ? 'search' : 'switch')}
        >
          <OrganizationIcon id={organization?.id ?? 'none'} size={16} />
          <span>{organization && organization.id !== 'none' ? organization.name : 'Без организации'}</span>
          {/* The organisation's hue, where the theme's accent does not carry it («Кремль»). */}
          <span className="org-dot" aria-hidden="true" />
          <ChevronDownIcon size={16} />
        </button>
        )}
        <span className="sp" data-tauri-drag-region />
        {winter.options.enabled && <span className="winter-count" data-tauri-drag-region>{winter.label}</span>}
        <button
          className="icon-btn"
          type="button"
          aria-label="Скрыть оверлей"
          title="Скрыть оверлей"
          onClick={() => void platform.hideOverlay()}
        >
          <CloseIcon />
        </button>
      </div>

      {switchOpen && (
        <>
          {/* Clicked beside it, the switcher closes. */}
          <div
            className="switch-pop__backdrop"
            onClick={() => {
              setSwitchOpen(false);
              searchRef.current?.focus();
            }}
          />
          <section className="switch-pop" aria-label="Сервер и организация">
            <h3 className="switch-pop__title">Сервер</h3>
            <ServerChoice
              compact
              value={profile.server}
              onPick={(id) => {
                // It stays open: the organisation is picked next, from the new server's own.
                changeServer(id);
              }}
            />
            <h3 className="switch-pop__title">Фракция</h3>
            <OrganizationChoice
              compact
              pack={pack}
              value={profile.organization}
              onPick={(id) => {
                onProfile({ ...profile, organization: id });
                setSwitchOpen(false);
                searchRef.current?.focus();
              }}
            />
          </section>
        </>
      )}

      <UpdateBanner
        updates={updates}
        onNotes={() => {
          setSettingsOpen(false);
          setNotesOpen(true);
        }}
      />

      {!inner && !aiMode && searchField}

      <div
        ref={contentRef}
        className="overlay__content"
        onScroll={(e) => {
          e.currentTarget.toggleAttribute('data-scrolled', e.currentTarget.scrollTop > 0);
          if (onList) listScroll.current = e.currentTarget.scrollTop;
        }}
      >
        {whatsNew ? (
          <WhatsNewView
            title={whatsNew.title}
            sections={whatsNew.sections}
            backLabel={whatsNew.backLabel}
            onBack={() => {
              setWhatsNew(null);
              searchRef.current?.focus();
            }}
          />
        ) : organizationOpen ? (
          <section className="art" aria-label="Ваша организация">
            <button
              className="back"
              type="button"
              onClick={() => {
                setOrganizationOpen(false);
                searchRef.current?.focus();
              }}
            >
              <BackIcon />
              <span>{settingsOpen ? 'Настройки' : 'Назад'}</span>
            </button>
            <h2 className="art__title">Ваша организация</h2>
            <p className="ob__sub">Её законы и устав идут первыми в поиске. Документы остальных организаций тоже доступны.</p>
            <OrganizationChoice
              pack={pack}
              value={profile.organization}
              onPick={(id) => {
                onProfile({ ...profile, organization: id });
                setOrganizationOpen(false);
                searchRef.current?.focus();
              }}
            />
          </section>
        ) : serverOpen ? (
          <section className="art" aria-label="Ваш сервер">
            <button
              className="back"
              type="button"
              onClick={() => {
                setServerOpen(false);
                searchRef.current?.focus();
              }}
            >
              <BackIcon />
              <span>Настройки</span>
            </button>
            <h2 className="art__title">Ваш сервер</h2>
            <p className="ob__sub">Законы и правила берутся из законодательной базы выбранного сервера.</p>
            <ServerChoice
              value={profile.server}
              onPick={(id) => {
                // Another server has its own organisations: one it does not have goes back to «Без организации».
                changeServer(id);
                setServerOpen(false);
                searchRef.current?.focus();
              }}
            />
          </section>
        ) : notesFor ? (
          <ReleaseNotesView
            update={notesFor}
            onBack={() => {
              setNotesOpen(false);
              searchRef.current?.focus();
            }}
            onInstall={() => {
              setNotesOpen(false);
              updates.install();
            }}
          />
        ) : privacyOpen ? (
          <PrivacyView
            backLabel={settingsOpen ? 'Настройки' : 'Назад'}
            onBack={() => {
              setPrivacyOpen(false);
              searchRef.current?.focus();
            }}
          />
        ) : diff ? (
          <ChangeDiff
            pack={pack}
            target={diff}
            backLabel={open ? 'Статья' : changesView ? 'Что изменилось' : 'Назад'}
            onBack={() => {
              setDiff(null);
              searchRef.current?.focus();
            }}
            onOpenArticle={
              // From the article itself «←» already leads back to it.
              open?.article.id !== diff.change.articleId && hitForArticle(diff.change.articleId)
                ? () => {
                    setDiff(null);
                    setOpen(hitForArticle(diff.change.articleId)!);
                    searchRef.current?.focus();
                  }
                : undefined
            }
          />
        ) : wikiOpen ? (
          <WikiView ref={wikiNavigation} server={pack.server.id} openId={wikiEntry} />
        ) : memosOpen ? (
          <div className="settings settings--single">
            <MemosView signedIn={!!account} />
          </div>
        ) : settingsOpen && !changesView ? (
          <SettingsView
            pack={pack}
            organization={organization}
            onServer={() => setServerOpen(true)}
            onOrganization={() => setOrganizationOpen(true)}
            onEditProfile={onEditProfile}
            hotkey={profile.hotkey}
            onHotkey={(accelerator) => onProfile({ ...profile, hotkey: accelerator })}
            onCapturing={onCapturing}
            voiceHotkey={voiceHotkey}
            onVoiceHotkey={changeVoiceHotkey}
            quickHotkey={quickHotkey}
            onQuickHotkey={changeQuickHotkey}
            timerHotkey={detains ? timerHotkey : undefined}
            onTimerHotkey={changeTimerHotkey}
            note={{
              notes,
              pinned: notesPinned,
              onNotes: changeNotes,
              onPin: pinNotes,
              hotkey: noteHotkey,
              onHotkey: changeNoteHotkey,
              next: notesNext,
              onNext: changeNotesNext,
              prev: notesPrev,
              onPrev: changeNotesPrev,
              focusAt: noteFocusAt,
            }}
            phrases={isFaction(organization) ? { keys: phraseKeys, onKeys: changePhraseKeys, count: phrases.length } : undefined}
            onMemos={() => openSection('memos')}
            winter={winter}
            opacity={opacity}
            onOpacity={changeOpacity}
            appearance={appearance}
            pinnedCards={groups.flatMap((group) => group.cards)}
            onUnpinCard={(id) => setGroups((list) => unpinCard(list, id))}
            onUnpinAll={() => setGroups([])}
            presets={presets.map((preset) => ({ id: preset.id, name: preset.name, count: cardCount(preset.groups) }))}
            nextPresetName={nextPresetName(presets)}
            onSavePreset={(name) => changePresets((list) => savePreset(list, name, groups))}
            onApplyPreset={(id) => {
              const preset = presets.find((p) => p.id === id);
              if (preset) setGroups((list) => applyPreset(list, preset));
            }}
            onDeletePreset={(id) => changePresets((list) => deletePreset(list, id))}
            onChanges={showRecentChanges}
            updates={updates}
            onPrivacy={() => setPrivacyOpen(true)}
            laws={laws}
            onHistory={() => setWhatsNew({ title: 'История версий', sections: CHANGELOG, backLabel: 'Настройки' })}
            focus={settingsFocus}
            onSectionChange={(section) => setSettingsFocus({ section, at: Date.now() })}
          />
        ) : open ? (
          <div className="article-page">{renderArticle(open)}</div>
        ) : department ? (
          <DepartmentView
            pack={pack}
            organization={organization}
            topic={department.topic}
            onTopic={(topic) => {
              departmentScroll.current.set(department.topic ?? '', contentRef.current?.scrollTop ?? 0);
              setDepartment({ topic });
            }}
            row={(hit) => (
              <ResultRow
                hit={hit}
                selected={false}
                changed={!!changeOf(hit)}
                onOpen={() => openHit(hit)}
                calculator={addable(hit) ? { added: inCalculator(hit), onToggle: () => toggleCharge(hit) } : undefined}
              />
            )}
            onOrganization={() => setOrganizationOpen(true)}
            onOpen={openHit}
            onCopy={(text) => void platform.writeClipboard(text)}
            tools={
              isFaction(organization) ? (
                <>
                  {detains && (
                    <div className="dept__tools">
                      <button className={timer && !timer.stopped ? 'settings__button dept__timer dept__timer--on' : 'settings__button dept__timer'} type="button" onClick={toggleTimer}>
                        {timer && !timer.stopped ? 'Остановить таймер задержания' : 'Запустить таймер задержания'}
                      </button>
                      {timerHotkey && <span className="kbd">{formatHotkey(timerHotkey)}</span>}
                      <span className="dept__sub">отсчёт поверх игры с момента задержания</span>
                    </div>
                  )}
                  <PhrasesBlock
                    control={phrasesControl}
                    fill={fillOwn}
                    onCopy={(phrase) => void platform.writeClipboard(fillOwn(phrase.text))}
                    pinned={hasCard(groups, PHRASES_ID)}
                    onPin={() => togglePin(phrasesCard)}
                    keys={phraseKeys}
                    onKeys={changePhraseKeys}
                    takenKeys={takenPhraseKeys}
                    nameless={!playerCard.gameName && !playerCard.position}
                    onProfile={() => openSection('profile')}
                  />
                </>
              ) : undefined
            }
          />
        ) : aiOpen && aiTab === 'lawyer' ? (
          <LawyerView
            lawyer={lawyer}
            onOpen={openHit}
            onDraft={(text) => {
              setAiDraft(text);
              searchRef.current?.focus();
            }}
            onTab={(tab) => {
              setAiTab(tab);
              searchRef.current?.focus();
            }}
          />
        ) : aiOpen && aiTab === 'detention' ? (
          <DetentionView
            detention={detention}
            onDraft={(text) => { setAiDraft(text); searchRef.current?.focus(); }}
            onOpen={openHit}
            onTab={(tab) => {
              setAiTab(tab);
              searchRef.current?.focus();
            }}
          />
        ) : aiOpen && aiTab === 'trainer' ? (
          <TrainerView
            trainer={trainer}
            quickQuiz={quickQuiz}
            mode={practiceMode}
            onMode={setPracticeMode}
            pack={pack}
            onOpen={openHit}
            onTab={(tab) => {
              setAiTab(tab);
              searchRef.current?.focus();
            }}
          />
        ) : aiOpen && aiTab === 'document' ? (
          <DocumentView
            writer={writer}
            onDraft={(text) => { setAiDraft(text); searchRef.current?.focus(); }}
            onOpen={openHit}
            onTab={(tab) => {
              setAiTab(tab);
              searchRef.current?.focus();
            }}
          />
        ) : aiOpen ? (
          <AiView
            chat={chat}
            onBack={() => {
              setAiOpen(false);
              searchRef.current?.focus();
            }}
            onOpen={openHit}
            onSettings={() => setSettingsOpen(true)}
            calculable={calculable}
            onCharge={addCharges}
            onPinArticle={(hit) => setGroups((list) => (hasCard(list, hitKey(hit)) ? list : pinCard(list, articlePinCard(hit, rules), surface())))}
            onCopy={(text) => platform.writeClipboard(text)}
            onDraft={(text) => {
              setAiDraft(text);
              searchRef.current?.focus();
            }}
            onHistory={() => setHistoryOpen((shown) => !shown)}
            onMark={(question, analysis, vote, correction, type) => sendMark(platform, { question, analysis, vote, correction, type, server: pack.server.id })}
            onDocument={(situation) => {
              setAiTab('document');
              setAiDraft(situation);
              searchRef.current?.focus();
            }}
            onLink={(url) => void platform.openExternal(url)}
            onTab={(tab) => {
              setAiTab(tab);
              searchRef.current?.focus();
            }}
          />
        ) : changesView ? (
          <ChangesView
            pack={pack}
            entries={changesView.entries}
            title={changesView.title}
            onOpen={(ref) => {
              const hit = ref.change.kind === 'added' ? hitForArticle(ref.change.articleId) : undefined;
              if (hit) setOpen(hit);
              else setDiff(ref);
              searchRef.current?.focus();
            }}
            onBack={() => {
              setChangesView(null);
              searchRef.current?.focus();
            }}
          />
        ) : home ? (
          <div className="home-page">
            {memos.active[0] && (
              <button className="memo home__memo" type="button" aria-label="Памятка фракции" onClick={() => openSection('memos')}>
                <b>
                  Памятка лидера {memos.place ? factionName(memos.place.server, memos.place.organization) : ''} · {memoDay(memos.active[0].createdAt)}
                </b>
                <span className="memo__text">{memoPlain(memos.active[0].text)}</span>
              </button>
            )}
            {survey.answered ? (
              <section className="home__poll" aria-label="Опрос">
                <p className="home__poll-thanks">Спасибо! Ваш ответ: «{survey.answered}».</p>
              </section>
            ) : (
              survey.current && (
                <section className="home__poll" aria-label="Опрос">
                  <span className="home__poll-label">Короткий вопрос · необязательно</span>
                  <b>{survey.current.question}</b>
                  <div className="home__poll-answers">
                    {survey.current.answers.map((answer) => (
                      <button key={answer} type="button" onClick={() => survey.answer(answer)}>
                        {answer}
                      </button>
                    ))}
                    <button type="button" className="home__poll-skip" onClick={survey.skip}>
                      Не сейчас
                    </button>
                  </div>
                </section>
              )
            )}
            {announcements.current && (
              <section className="home__news" aria-label="Объявление">
                <NewsIcon />
                <div className="home__news-text">
                  {announcements.current.title && <b>{announcements.current.title}</b>}
                  <span>{announcements.current.text}</span>
                  {announcements.current.link && (
                    <button className="link" type="button" onClick={() => void platform.openExternal(announcements.current!.link!.url)}>
                      {announcements.current.link.label}
                    </button>
                  )}
                </div>
                <button
                  className="icon-btn icon-btn--sm"
                  type="button"
                  aria-label="Скрыть объявление"
                  title="Скрыть объявление"
                  onClick={() => {
                    announcements.dismiss(announcements.current!.id);
                    searchRef.current?.focus();
                  }}
                >
                  <CloseIcon size={16} />
                </button>
              </section>
            )}
            {banner && (
              <button className="home__banner" type="button" onClick={showRecentChanges}>
                <span>
                  Законы обновлены <b>{formatDate(banner.version).slice(0, 5)}</b> —{' '}
                  {plural(banner.documents.length, ['документ изменился', 'документа изменились', 'документов изменились'])}
                </span>
                <span className="sp" />
                <b>Смотреть →</b>
              </button>
            )}
            {loginNotice && (
              <section className="home__notice" aria-label="Вход скоро станет обязательным">
                <span>
                  <b>Со следующего обновления ассистент попросит войти</b> через Discord или Telegram — это займёт минуту, а
                  настройки и избранное переедут в аккаунт. Интернет нужен только для самого входа.
                </span>
                <span className="home__notice-actions">
                  <button className="settings__button" type="button" onClick={() => openSection('profile')}>
                    Войти
                  </button>
                  <button
                    className="link-btn"
                    type="button"
                    onClick={() => {
                      setLoginNoticeOff(true);
                      void platform.writeSetting(LOGIN_NOTICE_KEY, 'later');
                      searchRef.current?.focus();
                    }}
                  >
                    Позже
                  </button>
                </span>
              </section>
            )}
            <HomeDashboard
              favoriteCount={favorites.length}
              favorites={favorites.map((hit, i) => rowFor(hit, i, false, true))}
              recentCount={recent.length}
              recent={recent.map((hit, i) => rowFor(hit, favorites.length + i))}
              popularCount={popular.length}
              popular={popular.map((hit, i) => rowFor(hit, favorites.length + recent.length + i))}
              onClearRecent={() => {
                updateRecent(() => []);
                setSelected(0);
                searchRef.current?.focus();
              }}
              boosts={<HomeBoosts onOpen={(id) => {
                openSection('wiki');
                setWikiEntry(id);
              }} />}
            />
          </div>
        ) : view === 'contents' && scope ? (
          <DocumentContents
            document={scope}
            groups={contents}
            current={current}
            wide={wideWorkspace}
            countLabel={plural(scope.articles.length, ['статья', 'статьи', 'статей'])}
            position={documentScroll}
            onSelect={(index) => {
              const hit = listed[index];
              if (!hit) return;
              setSelected(index);
              if (wideWorkspace) {
                remember(hit);
                count({ kind: 'open', article: hitKey(hit) });
              }
              searchRef.current?.focus();
            }}
            onOpen={() => { if (listed[current]) openHit(listed[current]); }}
            row={(hit, index) => rowFor(hit, index, true)}
            reader={listed[current] && renderArticle({ ...listed[current], part: previewPart ?? listed[current].part }, true)}
          />
        ) : (
          <>
            <div className="search-workspace">
            <section className="search-workspace__results" aria-label="Поиск по документам">
              <div className="meta">
                <span>{plural(hits.length, ['результат', 'результата', 'результатов'])}</span>
                <span>{scope ? scope.title : intent ? intentWhere(pack, intent) : 'все документы'}</span>
              </div>
              {intent && (
                <div className="intent" role="note" aria-label="Как понят запрос">
                  <span>
                    Понял как: <b>{intent.label}</b>
                  </span>
                  <button className="link-btn" type="button" onClick={() => setEverywhereFor(query)}>
                    Искать везде
                  </button>
                </div>
              )}
              {askFirst && (
                <button className={offerChosen ? 'ai-offer ai-offer--top ai-offer--chosen' : 'ai-offer ai-offer--top'} type="button" onClick={() => openAi(query)}>
                  <SparkIcon size={18} />
                  <span>
                    Спросить ИИ: <b>«{query.trim()}»</b>
                  </span>
                  <span className="kbd">Enter</span>
                </button>
              )}
              <div className="list" role="list" aria-label="Результаты поиска">
                {hits.map((hit, i) => rowFor(hit, i))}
              </div>
              {hits.length === 0 && noResults && (
                <NoResults
                  empty={noResults}
                  onTry={(to) => {
                    if (to.everywhere) setScopeId(null);
                    setQuery(to.query);
                    setSelected(0);
                    searchRef.current?.focus();
                  }}
                />
              )}
              {/* A situation typed into the search finds nothing whole: the AI takes it word by word. */}
              {!askFirst && <button className="ai-offer" type="button" onClick={() => openAi(query)}>
                <SparkIcon size={18} />
                <span>
                  Разобрать с ИИ: <b>«{query.trim()}»</b>
                </span>
              </button>}
            </section>
            {wideWorkspace && hits.length > 0 && <section className="search-workspace__reader" aria-label="Текст выбранной статьи" key={hitKey(hits[current] ?? hits[0])}>{renderArticle({ ...(hits[current] ?? hits[0]), part: previewPart ?? (hits[current] ?? hits[0]).part }, true)}</section>}
            </div>
          </>
        )}
      </div>

      {aiMode && historyOpen && (
        <>
          <button className="ai__scrim" type="button" aria-label={chat.cases ? 'Закрыть дела' : 'Закрыть историю'} tabIndex={-1} onClick={() => setHistoryOpen(false)} />
          <div className="ai__drawer">
            <CasesView
              cases={chat.history}
              current={chat.caseId}
              full={chat.cases}
              serverName={pack.server.name}
              onClose={() => {
                setHistoryOpen(false);
                searchRef.current?.focus();
              }}
              onOpen={(id) => {
                chat.open(id);
                setHistoryOpen(false);
                setAiTab('chat');
                searchRef.current?.focus();
              }}
              onForget={chat.forget}
              onRename={chat.rename}
              onPin={chat.pin}
              onArchive={chat.archive}
              onDuplicate={chat.duplicate}
              onCopy={async (id) => {
                const saved = chat.history.find((c) => c.id === id);
                if (saved) await platform.writeClipboard(caseText(saved, pack.server.name));
              }}
            />
          </div>
        </>
      )}

      {!inner && aiMode && (aiTab !== 'trainer' || (practiceMode === 'ai' && trainer.phase === 'answering')) && searchField}

      {showHints && (
        <div className="overlay__foot">
          {aiMode ? (
            <>
              <span>
                <b>Enter</b> {aiTab === 'document' ? 'составить документ' : aiTab === 'trainer' ? 'ответить' : aiTab === 'lawyer' ? 'проверить требования' : aiTab === 'detention' ? 'разобрать задержание' : 'спросить ИИ'}
              </span>
              <span>клик по статье — открыть</span>
              <span>
                <b>Esc</b> к поиску
              </span>
            </>
          ) : (department || wikiOpen) && !open ? (
            // A page of tiles and cards: no list to walk with the arrows, nothing to put in the calculator.
            <>
              <span>клик — открыть</span>
              <span>
                <b>Esc</b> назад
              </span>
            </>
          ) : (
            <>
              <span>
                <b>↑↓</b> выбор
              </span>
              <span>
                <b>Enter</b> {offerChosen ? 'спросить ИИ' : 'в калькулятор'}
              </span>
              <span>
                <b>→</b> открыть
              </span>
              <span>
                <b>Esc</b> назад
              </span>
            </>
          )}
        </div>
      )}

      {menuOpen && (
        <DocumentsMenu
          pack={pack}
          organization={organization}
          current={scope?.id}
          onPick={(document) => pickDocument(document.id)}
          onClose={() => {
            setMenuOpen(false);
            searchRef.current?.focus();
          }}
        />
      )}
      </div>
    </div>
    </div>
    </AiAccess.Provider>
  );
}
