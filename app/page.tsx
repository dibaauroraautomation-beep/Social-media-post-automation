// Place this file at: app/page.tsx
// Pairs with: lib/supabaseClient.ts, app/api/image-proxy/route.ts, globals.css (from styles.css)
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabaseClient';

// ============================================================
// Types
// ============================================================
type PostStatus = 'draft' | 'approved' | 'scheduled' | 'posted';

interface Post {
  id: string;
  title: string | null;
  caption: string | null;
  // Original English caption, kept so the user can switch back to English.
  caption_en?: string | null;
  // Language of the text currently saved in `caption` (English, Bengali or German).
  caption_lang?: string | null;
  image_url: string | null;
  status: PostStatus;
  platforms: string[] | null;
  scheduled_date: string;
  scheduled_time: string | null;
  created_at: string;
  updated_at: string;
}

interface DateCount {
  date: string;
  posted_count: number;
  scheduled_count: number;
}

type LangCode = 'en' | 'bn' | 'de';

// ============================================================
// n8n webhook endpoints (called directly from the browser)
// ============================================================
const N8N_GENERATE_CONTENT_MORNING_URL = process.env.NEXT_PUBLIC_N8N_GENERATE_CONTENT_MORNING_WEBHOOK || '';
const N8N_GENERATE_CONTENT_EVENING_URL = process.env.NEXT_PUBLIC_N8N_GENERATE_CONTENT_EVENING_WEBHOOK || '';
const N8N_IMPROVE_MORNING_URL = process.env.NEXT_PUBLIC_N8N_IMPROVE_MORNING_WEBHOOK || '';
const N8N_IMPROVE_EVENING_URL = process.env.NEXT_PUBLIC_N8N_IMPROVE_EVENING_WEBHOOK || '';
const N8N_APPROVE_MORNING_URL = process.env.NEXT_PUBLIC_N8N_APPROVE_MORNING_WEBHOOK || '';
const N8N_APPROVE_EVENING_URL = process.env.NEXT_PUBLIC_N8N_APPROVE_EVENING_WEBHOOK || '';
const N8N_POST_NOW_MORNING_URL = process.env.NEXT_PUBLIC_N8N_POST_NOW_MORNING_WEBHOOK || '';
const N8N_POST_NOW_EVENING_URL = process.env.NEXT_PUBLIC_N8N_POST_NOW_EVENING_WEBHOOK || '';
const N8N_FEEDBACK_URL = process.env.NEXT_PUBLIC_N8N_FEEDBACK_WEBHOOK || '';
// Custom-post creation goes through our own /api/create-post route (see that
// file) instead of calling n8n directly from the browser — n8n's webhook
// response doesn't carry CORS headers, so a direct browser fetch to it
// fails even though the workflow itself runs fine.

// The two fixed daily posting slots used by the "Add Custom Post" / "Add Post" flows.
const SLOT_MORNING = '06:30'; // "সাড়ে ছয়টা"
const SLOT_EVENING = '19:00'; // "সাতটা"

// Human-readable slot labels sent to the create-post webhook — "6:30 AM" /
// "7:00 PM" only, never the internal 24-hour value.
function slotLabel(slotTime: string): string {
  return slotTime === SLOT_MORNING ? '6:30 AM' : '7:00 PM';
}

// ============================================================
// Translations
// ============================================================
const TRANSLATIONS: Record<LangCode, Record<string, string>> = {
  en: {
    navTitle: 'Post Approval Dashboard',
    langLabel: 'Language',
    calendar: 'Calendar',
    selectedDate: 'Date',
    loading: 'Loading...',
    status: 'Status',
    scheduled: 'Scheduled',
    approve: 'Approve',
    edit: 'Edit',
    cancel: 'Cancel',
    noPosts: 'No posts on this date.',
    generate: 'Generate Content',
    triggering: 'Generating content...',
    approvedBanner: 'approved and scheduled.',
    generatedBanner: 'Generated',
    postsWord: 'post(s) for',
    showMore: 'Show More',
    socialMediaPostFor: 'Social Media post for',
    platform: 'Platform',
    approveWarning: 'Please, approve after selecting the platform',
    platformRequiredWarning: 'Please select platform first.',
    scheduledText: 'Scheduled',
    statusText: 'Status',
    noNotifications: 'No notifications',
    hasPostsHint: 'Has posts',
    noPostsHint: 'No posts',
    addCustomPost: 'Add Custom Post',
    createPost: 'Create Post',
    slotSelection: 'Slot Selection',
    titleLabel: 'Title',
    descriptionLabel: 'Description',
    imagePromptLabel: 'Image Prompt',
    addPostBtn: '+ Add Post',
    noPostForSlot: 'No post for the {slot} slot yet.',
    locale: 'en-US',
  },
  bn: {
    navTitle: 'পোস্ট অনুমোদন ড্যাশবোর্ড',
    langLabel: 'ভাষা',
    calendar: 'ক্যালেন্ডার',
    selectedDate: 'তারিখ',
    loading: 'লোড হচ্ছে...',
    status: 'স্ট্যাটাস',
    scheduled: 'নির্ধারিত',
    approve: 'অনুমোদন',
    edit: 'এডিট',
    cancel: 'বাতিল',
    noPosts: 'এই তারিখে কোনো পোস্ট নেই।',
    generate: 'কনটেন্ট তৈরি করুন',
    triggering: 'কনটেন্ট তৈরি হচ্ছে...',
    approvedBanner: 'অনুমোদিত এবং নির্ধারিত।',
    generatedBanner: 'তৈরি হয়েছে',
    postsWord: 'পোস্ট এই তারিখের জন্য',
    showMore: 'আরও দেখুন',
    socialMediaPostFor: 'সোশ্যাল মিডিয়া পোস্ট',
    platform: 'প্ল্যাটফর্ম',
    approveWarning: 'প্ল্যাটফর্ম সিলেক্ট করে তারপর অনুমোদন করুন',
    platformRequiredWarning: 'Please select platform first.',
    scheduledText: 'নির্ধারিত',
    statusText: 'স্ট্যাটাস',
    noNotifications: 'কোনো নোটিফিকেশন নেই',
    hasPostsHint: 'পোস্ট আছে',
    noPostsHint: 'পোস্ট নেই',
    addCustomPost: 'কাস্টম পোস্ট যোগ করুন',
    createPost: 'পোস্ট তৈরি করুন',
    slotSelection: 'স্লট নির্বাচন',
    titleLabel: 'টাইটেল',
    descriptionLabel: 'বিবরণ',
    imagePromptLabel: 'ইমেজ প্রম্পট',
    addPostBtn: '+ পোস্ট যোগ করুন',
    noPostForSlot: '{slot} স্লটে এখনো কোনো পোস্ট নেই।',
    locale: 'bn-BD',
  },
  de: {
    navTitle: 'Beitragsfreigabe-Dashboard',
    langLabel: 'Sprache',
    calendar: 'Kalender',
    selectedDate: 'Datum',
    loading: 'Wird geladen...',
    status: 'Status',
    scheduled: 'Geplant',
    approve: 'Freigeben',
    edit: 'Bearbeiten',
    cancel: 'Abbrechen',
    noPosts: 'Keine Beiträge für dieses Datum.',
    generate: 'Inhalt generieren',
    triggering: 'Inhalt wird generiert...',
    approvedBanner: 'freigegeben und geplant.',
    generatedBanner: 'Generiert',
    postsWord: 'Beitrag/Beiträge für',
    showMore: 'Mehr anzeigen',
    socialMediaPostFor: 'Social-Media-Beitrag für',
    platform: 'Plattform',
    approveWarning: 'Bitte erst Plattform auswählen, dann freigeben',
    platformRequiredWarning: 'Please select platform first.',
    scheduledText: 'Geplant',
    statusText: 'Status',
    noNotifications: 'Keine Benachrichtigungen',
    hasPostsHint: 'Hat Beiträge',
    noPostsHint: 'Keine Beiträge',
    addCustomPost: 'Individuellen Beitrag hinzufügen',
    createPost: 'Beitrag erstellen',
    slotSelection: 'Slot-Auswahl',
    titleLabel: 'Titel',
    descriptionLabel: 'Beschreibung',
    imagePromptLabel: 'Bild-Prompt',
    addPostBtn: '+ Beitrag hinzufügen',
    noPostForSlot: 'Noch kein Beitrag für den {slot}-Slot.',
    locale: 'de-DE',
  },
};

// ============================================================
// Helpers
// ============================================================
function proxiedImageUrl(url: string | null): string {
  return `/api/image-proxy?url=${encodeURIComponent(url || '')}`;
}

function fmtDate(dateStr: string): string {
  if (!dateStr) return '';
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return `${m[3]}-${m[2]}-${m[1]}`;
  return dateStr;
}

function toIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function getMonthGrid(viewDate: Date): Date[] {
  const year = viewDate.getFullYear();
  const month = viewDate.getMonth();
  const first = new Date(year, month, 1);
  const startDay = (first.getDay() + 6) % 7; // Monday start
  const start = new Date(year, month, 1 - startDay);
  const cells: Date[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    cells.push(d);
  }
  return cells;
}

function monthLabel(d: Date, locale: string): string {
  return d.toLocaleDateString(locale || 'en-US', { month: 'long', year: 'numeric' });
}

function deriveTitle(post: Post): string {
  const raw = (post.title || '').trim();
  if (raw) return raw;
  const cap = (post.caption || '').trim();
  if (!cap) return 'Untitled';
  const firstLine = cap.split(/\n+/)[0].trim();
  return (firstLine || cap).slice(0, 90);
}

function firstFourWords(text: string): string {
  return String(text || '').trim().split(/\s+/).slice(0, 4).join(' ');
}

function parseCaptionByLanguage(rawCaption: string | null): Record<string, string> | null {
  if (!rawCaption) return null;

  try {
    const parsed = JSON.parse(rawCaption);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed;
    }
  } catch {
    // not JSON, fall through
  }

  const text = String(rawCaption || '');
  // A language label only counts at the very start of a line ("Bengali: ..."),
  // so ordinary words like "guide:", "Mode:" or "when:" inside a caption are
  // not mistaken for the labels "DE:" / "EN:".
  const rx = /(?:^|\n)[ \t]*(English|EN|Bengali|Bangla|BN|BD|German|Deutsch|DE)[ \t]*:\s*([\s\S]*?)(?=\n[ \t]*(?:English|EN|Bengali|Bangla|BN|BD|German|Deutsch|DE)[ \t]*:|$)/gi;
  const out: Record<string, string> = {};
  let m: RegExpExecArray | null;
  while ((m = rx.exec(text)) !== null) {
    const k = (m[1] || '').trim();
    const v = (m[2] || '').trim();
    if (k && v) out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

function captionForLanguage(rawCaption: string | null, selectedLanguage: string): string {
  const byLang = parseCaptionByLanguage(rawCaption);
  if (!byLang) return rawCaption || '';

  const requested = String(selectedLanguage || 'English').toLowerCase();
  const aliases: Record<string, string[]> = {
    english: ['english', 'en', 'eng'],
    bengali: ['bengali', 'bangla', 'bn', 'bd'],
    german: ['german', 'deutsch', 'de', 'ger'],
  };

  const wanted = aliases[requested] || [requested];
  const keys = Object.keys(byLang);

  let key = keys.find((k) => wanted.includes(k.toLowerCase()));
  if (!key) {
    key = keys.find((k) => wanted.some((w) => k.toLowerCase().includes(w)));
  }

  if (key && byLang[key]) return byLang[key];

  const fallback = byLang.English || byLang.english || byLang.EN || byLang.en || Object.values(byLang)[0];
  return fallback || rawCaption || '';
}

// True only when the already-parsed multi-language caption actually contains
// the requested language. Used to tell "this caption already has a Bengali
// version" apart from "this caption is single-language text and needs a real
// translation call" — the two used to be treated the same, which is why
// switching the language in the edit popup silently kept showing English.
function hasLanguageKey(byLang: Record<string, string>, selectedLanguage: string): boolean {
  const requested = String(selectedLanguage || 'English').toLowerCase();
  const aliases: Record<string, string[]> = {
    english: ['english', 'en', 'eng'],
    bengali: ['bengali', 'bangla', 'bn', 'bd'],
    german: ['german', 'deutsch', 'de', 'ger'],
  };
  const wanted = aliases[requested] || [requested];
  return Object.keys(byLang).some(
    (k) => wanted.includes(k.toLowerCase()) || wanted.some((w) => k.toLowerCase().includes(w))
  );
}

type CaptionLang = 'English' | 'Bengali' | 'German';

function normalizeCaptionLang(raw: string | null | undefined): CaptionLang {
  const l = String(raw || '').trim().toLowerCase();
  if (['bengali', 'bangla', 'bn', 'bd'].includes(l)) return 'Bengali';
  if (['german', 'deutsch', 'de', 'ger'].includes(l)) return 'German';
  return 'English';
}

// Language of the caption that is currently saved in Supabase for this post.
function savedLangOf(post: Post): CaptionLang {
  return normalizeCaptionLang(post.caption_lang);
}

// The English version of a post's caption, if we still have it.
function englishBaseOf(post: Post): string | null {
  const raw = savedLangOf(post) === 'English' ? post.caption : post.caption_en;
  if (!raw) return null;
  const parsed = parseCaptionByLanguage(raw);
  return parsed ? captionForLanguage(raw, 'English') : raw;
}

function formatCardTime(value: string | null): string {
  const raw = String(value || '').trim();
  if (!raw) return '7:00 PM';

  const normalizedInput = raw.replace('.', ':');
  const m24 = normalizedInput.match(/^(\d{1,2}):(\d{2})$/);
  if (m24) {
    let hh = Number(m24[1]);
    const mm = Number(m24[2]);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      const ap = hh >= 12 ? 'PM' : 'AM';
      hh = hh % 12 || 12;
      return `${hh}:${String(mm).padStart(2, '0')} ${ap}`;
    }
  }

  const m12 = normalizedInput.match(/^(\d{1,2}):(\d{2})\s*([AP]M)$/i);
  if (m12) {
    const hh = Number(m12[1]);
    const mm = Number(m12[2]);
    const ap = m12[3].toUpperCase();
    if (hh >= 1 && hh <= 12 && mm >= 0 && mm <= 59) {
      return `${hh}:${String(mm).padStart(2, '0')} ${ap}`;
    }
  }

  return raw;
}

function platformIcon(name: string): string {
  if (name === 'facebook') return 'https://img.icons8.com/color/48/facebook-new.png';
  if (name === 'instagram') return 'https://img.icons8.com/color/48/instagram-new--v1.png';
  if (name === 'linkedin') return 'https://img.icons8.com/color/48/linkedin.png';
  return '';
}

// A post is "morning" only if its time is exactly 6:30 (AM). Every other
// time — including the 09:00 default — is routed to the "evening" webhook.
function isMorningSlot(time: string | null): boolean {
  const m = String(time || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return false;
  return Number(m[1]) === 6 && Number(m[2]) === 30;
}

// ------------------------------------------------------------
// n8n response parsing: generate-content and improve webhooks reply with
// [{ "Caption", "Post Date", "Image LInk", "Status", "Title", "time" }]
// (note the "LInk" typo and "6.30 AM"-style time — both handled below).
// ------------------------------------------------------------
function normalizeIncomingTime(raw: string): string {
  const cleaned = String(raw || '').replace('.', ':').trim();
  const m = cleaned.match(/^(\d{1,2}):(\d{2})\s*([AP]M)?$/i);
  if (!m) return '09:00';
  let hh = Number(m[1]);
  const mm = Number(m[2]);
  const ap = m[3]?.toUpperCase();
  if (ap === 'PM' && hh !== 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

function normalizeIncomingStatus(raw: string | undefined): PostStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'posted') return 'posted';
  if (s === 'approved' || s === 'scheduled') return 'approved';
  return 'draft'; // covers "Pending" and anything unrecognized
}

function fromDDMMYYYY(raw: string | undefined): string | null {
  const m = String(raw || '').trim().match(/^(\d{1,2})-(\d{1,2})-(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  return `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function pick(item: any, ...keys: string[]) {
  for (const k of keys) {
    if (item && item[k] !== undefined && item[k] !== null && item[k] !== '') return item[k];
  }
  return undefined;
}

// ============================================================
// Page
// ============================================================
export default function Page() {
  const today = new Date().toISOString().slice(0, 10);

  const [selectedDate, setSelectedDate] = useState(today);
  const [dates, setDates] = useState<DateCount[]>([]);
  const [posts, setPosts] = useState<Post[]>([]);
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState('');
  const [generating, setGenerating] = useState(false);
  const [postTimes, setPostTimes] = useState<Record<string, string>>({});
  // Language + notifications are restored from localStorage in an effect below
  // (not in the useState initialisers) so the server HTML and the first browser
  // render are identical — that avoids hydration errors.
  const [language, setLanguage] = useState<LangCode>('en');
  const [storageReady, setStorageReady] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [monthView, setMonthView] = useState(new Date());
  const [viewPost, setViewPost] = useState<Post | null>(null);
  const [improvingPostId, setImprovingPostId] = useState<string | null>(null);
  const [showMoreNotice, setShowMoreNotice] = useState('');
  const [notifications, setNotifications] = useState<string[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [platformsByPost, setPlatformsByPost] = useState<Record<string, string[]>>({});
  const [platformMenuPostId, setPlatformMenuPostId] = useState<string | null>(null);
  const [approveWarnPostId, setApproveWarnPostId] = useState<string | null>(null);
  const [postNowWarnPostId, setPostNowWarnPostId] = useState<string | null>(null);
  const [improveLangByPost, setImproveLangByPost] = useState<Record<string, string>>({});
  const [langMenuOpen, setLangMenuOpen] = useState(false);
  const [modalCaptionText, setModalCaptionText] = useState('');
  const [modalCaptionLoading, setModalCaptionLoading] = useState(false);
  const [modalIsEditing, setModalIsEditing] = useState(false);
  const [modalDraftCaption, setModalDraftCaption] = useState('');
  const modalRef = useRef<HTMLDivElement>(null);
  const [postNowPendingPostId, setPostNowPendingPostId] = useState<string | null>(null);
  const [postNowSuccessBanner, setPostNowSuccessBanner] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackText, setFeedbackText] = useState('');
  const [feedbackSavedBanner, setFeedbackSavedBanner] = useState('');

  // Caches a translated caption per `${postId}__${language}` so switching the
  // language dropdown back and forth doesn't keep re-calling the webhook and
  // always shows a real, cached translation instead of stale English text.
  const [translationCache, setTranslationCache] = useState<Record<string, string>>({});

  // ---- "Add Custom Post" feature state ----
  const [showCustomPostModal, setShowCustomPostModal] = useState(false);
  const [customPostSlotLock, setCustomPostSlotLock] = useState<string | null>(null);
  const [customPostForm, setCustomPostForm] = useState({
    title: '',
    description: '',
    imagePrompt: '',
    slot: SLOT_MORNING,
  });
  const [customPostSubmitting, setCustomPostSubmitting] = useState(false);
  const [customPostError, setCustomPostError] = useState('');
  const [addPostPopupOpen, setAddPostPopupOpen] = useState(false);
  const [addPostPopupSlot, setAddPostPopupSlot] = useState<string | null>(null);
  const [fillingSlotGenerating, setFillingSlotGenerating] = useState(false);

  const t = TRANSLATIONS[language] || TRANSLATIONS.en;
  // Language shown in the popup for a post: the user's pick, else the saved one.
  const langOf = (post: Post): CaptionLang => normalizeCaptionLang(improveLangByPost[post.id] || post.caption_lang);
  const selectedDateLabel = useMemo(() => fmtDate(selectedDate), [selectedDate]);
  const dateSet = useMemo(() => new Set(dates.map((d) => d.date)), [dates]);
  const dateStatusMap = useMemo(() => {
    const map = new Map<string, 'posted' | 'scheduled'>();
    dates.forEach((d) => {
      if (d.posted_count > 0) map.set(d.date, 'posted');
      else if (d.scheduled_count > 0) map.set(d.date, 'scheduled');
    });
    return map;
  }, [dates]);
  const monthCells = useMemo(() => getMonthGrid(monthView), [monthView]);
  const modalHasChanges = modalDraftCaption !== (modalCaptionText || '');

  // Which of the two fixed daily slots (6:30 / 7:00) still has no post for the
  // selected date — used to show the small "+ Add Post" button. Only relevant
  // when exactly one of the two slots is filled.
  const missingSlot: 'morning' | 'evening' | null = useMemo(() => {
    if (posts.length === 0) return null;
    const hasMorning = posts.some((p) => isMorningSlot(postTimes[p.id] || p.scheduled_time));
    const hasEvening = posts.some((p) => !isMorningSlot(postTimes[p.id] || p.scheduled_time));
    if (hasMorning && !hasEvening) return 'evening';
    if (hasEvening && !hasMorning) return 'morning';
    return null;
  }, [posts, postTimes]);

  // ----------------------------------------------------------
  // Data loading (Supabase)
  // ----------------------------------------------------------
  async function loadDates() {
    const { data, error } = await supabase.from('posts').select('scheduled_date, status');
    if (error) {
      console.error(error);
      return;
    }
    const map = new Map<string, { posted: number; scheduled: number }>();
    (data || []).forEach((row) => {
      const entry = map.get(row.scheduled_date) || { posted: 0, scheduled: 0 };
      if (row.status === 'posted') entry.posted += 1;
      else if (row.status === 'approved' || row.status === 'scheduled') entry.scheduled += 1;
      map.set(row.scheduled_date, entry);
    });
    setDates(
      Array.from(map.entries()).map(([date, c]) => ({
        date,
        posted_count: c.posted,
        scheduled_count: c.scheduled,
      }))
    );
  }

  async function loadPosts(date: string, opts: { silent?: boolean } = {}) {
    if (!opts.silent) {
      setLoading(true);
      setBanner('');
    }
    try {
      const { data, error } = await supabase
        .from('posts')
        .select('*')
        .eq('scheduled_date', date)
        .order('created_at', { ascending: true });
      if (error) throw error;
      const loadedPosts = (data || []) as Post[];
      setPosts(loadedPosts);
      setPlatformsByPost((prev) => {
        const next = { ...prev };
        loadedPosts.forEach((p) => {
          if (Array.isArray(p.platforms) && p.platforms.length) next[p.id] = p.platforms;
          else if (!next[p.id]) next[p.id] = [];
        });
        return next;
      });
      setPostTimes((prev) => {
        const next = { ...prev };
        loadedPosts.forEach((p) => {
          if (!next[p.id]) next[p.id] = p.scheduled_time || '09:00';
        });
        return next;
      });
    } catch (e) {
      console.error(e);
    } finally {
      if (!opts.silent) setLoading(false);
    }
  }

  useEffect(() => {
    loadDates();
    loadPosts(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadPosts(selectedDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // Live updates: replaces the old status-check polling and the manual
  // "wait and re-fetch" loop after Improve — Supabase pushes row changes
  // (n8n writing a new caption/image, or flipping status to 'posted') straight
  // into state.
  useEffect(() => {
    const channel = supabase
      .channel('posts-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'posts' },
        (payload: RealtimePostgresChangesPayload<Post>) => {
          if (payload.eventType === 'DELETE') {
            const oldRow = payload.old as Post;
            setPosts((prev) => prev.filter((p) => p.id !== oldRow.id));
            return;
          }

          const newRow = payload.new as Post;

          setPosts((prev) => {
            if (newRow.scheduled_date !== selectedDate) {
              return prev.filter((p) => p.id !== newRow.id);
            }
            const exists = prev.some((p) => p.id === newRow.id);
            return exists ? prev.map((p) => (p.id === newRow.id ? newRow : p)) : [...prev, newRow];
          });

          setViewPost((vp) => (vp && vp.id === newRow.id ? newRow : vp));
          loadDates();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDate]);

  // Restore saved language / notifications and detect Android once, on the client.
  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    try {
      const savedLang = localStorage.getItem('modal_language');
      if (savedLang === 'en' || savedLang === 'bn' || savedLang === 'de') setLanguage(savedLang);

      const savedNotifs = localStorage.getItem('post_notifications');
      if (savedNotifs) {
        const parsed = JSON.parse(savedNotifs);
        if (Array.isArray(parsed)) setNotifications(parsed.map((x) => String(x)));
      }
    } catch {
      // ignore
    }
    setIsAndroid(/Android/i.test(navigator.userAgent));
    setStorageReady(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem('post_notifications', JSON.stringify(notifications));
    } catch {
      // ignore
    }
  }, [notifications, storageReady]);

  useEffect(() => {
    if (!storageReady) return;
    try {
      localStorage.setItem('modal_language', language);
    } catch {
      // ignore
    }
  }, [language, storageReady]);

  // The platform menu stays open while ticking several platforms; it closes
  // 10s after the last change, or on an outside click.
  useEffect(() => {
    if (!platformMenuPostId) return;
    const timer = setTimeout(() => setPlatformMenuPostId(null), 10000);
    return () => clearTimeout(timer);
  }, [platformMenuPostId, platformsByPost]);

  // "Please select platform first." hint: closes on the next click or after 10s.
  useEffect(() => {
    if (approveWarnPostId === null) return;
    const dismiss = () => setApproveWarnPostId(null);
    const timer = setTimeout(dismiss, 10000);
    const listenerTimer = setTimeout(() => {
      document.addEventListener('click', dismiss);
    }, 0);
    return () => {
      clearTimeout(timer);
      clearTimeout(listenerTimer);
      document.removeEventListener('click', dismiss);
    };
  }, [approveWarnPostId]);

  useEffect(() => {
    if (!platformMenuPostId) return;
    const onDocClick = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest?.('.platform-picker-wrap')) return;
      setPlatformMenuPostId(null);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('touchstart', onDocClick);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('touchstart', onDocClick);
    };
  }, [platformMenuPostId]);

  useEffect(() => {
    if (!postNowWarnPostId) return;
    const timeoutId = setTimeout(() => setPostNowWarnPostId(null), 10000);
    const dismiss = () => setPostNowWarnPostId(null);
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('touchstart', dismiss);
    return () => {
      clearTimeout(timeoutId);
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('touchstart', dismiss);
    };
  }, [postNowWarnPostId]);

  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest?.('.notif-wrap')) return;
      setNotifOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [notifOpen]);

  const [modalTranslationFailed, setModalTranslationFailed] = useState(false);
  const [modalTranslationError, setModalTranslationError] = useState('');
  const [translateNonce, setTranslateNonce] = useState(0);

  useEffect(() => {
    if (!viewPost) {
      setModalCaptionText('');
      setModalCaptionLoading(false);
      setModalTranslationFailed(false);
      setModalTranslationError('');
      return;
    }

    const post = viewPost;
    const selected = langOf(post);
    const saved = savedLangOf(post);

    setModalTranslationFailed(false);
    setModalTranslationError('');

    const parsed = parseCaptionByLanguage(post.caption);

    // 1) The popup language is the language already saved in Supabase:
    //    just show the saved caption (this is also what a refresh shows).
    if (selected === saved) {
      const resolved =
        parsed && hasLanguageKey(parsed, selected) ? captionForLanguage(post.caption, selected) : post.caption || '';
      setModalCaptionText(resolved);
      setModalCaptionLoading(false);
      return;
    }

    // From here on the user picked a different language, so whatever ends up
    // in the popup is saved to Supabase (caption + caption_lang).

    // 2) Old-style caption that already holds several languages in one text
    if (parsed && hasLanguageKey(parsed, selected)) {
      const resolved = captionForLanguage(post.caption, selected);
      setModalCaptionText(resolved);
      setModalCaptionLoading(false);
      void persistCaption(post, resolved, selected);
      return;
    }

    const englishBase = englishBaseOf(post);

    // 3) Back to English: restore the stored English original
    if (selected === 'English') {
      if (englishBase) {
        setModalCaptionText(englishBase);
        setModalCaptionLoading(false);
        void persistCaption(post, englishBase, 'English');
      } else {
        setModalCaptionText(post.caption || '');
        setModalCaptionLoading(false);
        setModalTranslationFailed(true);
        setModalTranslationError('The original English caption was not stored for this post.');
      }
      return;
    }

    // 4) Another language: translate from the English original when we have it
    const baseText = englishBase || post.caption || '';
    const cacheKey = `${post.id}__${selected}__${baseText}`;
    const cached = translationCache[cacheKey];
    if (cached) {
      setModalCaptionText(cached);
      setModalCaptionLoading(false);
      void persistCaption(post, cached, selected);
      return;
    }

    let active = true;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 75000);

    (async () => {
      setModalCaptionLoading(true);
      try {
        const res = await fetch('/api/translate-caption', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: baseText, language: selected }),
          signal: controller.signal,
        });
        const json = await res.json().catch(() => ({}));
        const resolved = res.ok && json ? String(json.translatedText || json.translation || '').trim() : '';

        if (!active) return;
        if (resolved) {
          setModalCaptionText(resolved);
          setModalCaptionLoading(false);
          setTranslationCache((prev) => ({ ...prev, [cacheKey]: resolved }));
          await persistCaption(post, resolved, selected);
        } else {
          // Never leave the caption blank: show what is saved, nothing is overwritten.
          setModalCaptionText(post.caption || '');
          setModalTranslationFailed(true);
          setModalTranslationError(
            (json && typeof json.error === 'string' && json.error) || `Translation request failed (status ${res.status}).`
          );
        }
      } catch {
        if (active) {
          setModalCaptionText(post.caption || '');
          setModalTranslationFailed(true);
          setModalTranslationError('Translation request timed out or could not reach the server.');
        }
      } finally {
        clearTimeout(timeoutId);
        if (active) setModalCaptionLoading(false);
      }
    })();

    return () => {
      active = false;
      clearTimeout(timeoutId);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewPost, improveLangByPost, translateNonce]);

  useEffect(() => {
    if (!viewPost) {
      setModalIsEditing(false);
      setModalDraftCaption('');
      return;
    }
    setModalIsEditing(false);
    setModalDraftCaption(modalCaptionText || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewPost?.id, modalCaptionText]);

  useEffect(() => {
    if (!postNowPendingPostId) return;
    const p = posts.find((x) => x.id === postNowPendingPostId);
    if (p && p.status === 'posted') {
      setPostNowPendingPostId(null);
      setPostNowSuccessBanner('Your post is successful.');
    }
  }, [posts, postNowPendingPostId]);

  useEffect(() => {
    if (!postNowSuccessBanner) return;
    const dismiss = () => setPostNowSuccessBanner('');
    const timer = setTimeout(dismiss, 8000);
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('touchstart', dismiss);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('touchstart', dismiss);
    };
  }, [postNowSuccessBanner]);

  useEffect(() => {
    if (!feedbackSavedBanner) return;
    const dismiss = () => setFeedbackSavedBanner('');
    const timer = setTimeout(dismiss, 8000);
    document.addEventListener('mousedown', dismiss);
    document.addEventListener('touchstart', dismiss);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mousedown', dismiss);
      document.removeEventListener('touchstart', dismiss);
    };
  }, [feedbackSavedBanner]);

  // ----------------------------------------------------------
  // Actions
  // ----------------------------------------------------------
  async function submitDateFeedback() {
    const note = feedbackText.trim();
    if (!note) return;
    setFeedbackOpen(false);

    await supabase.from('post_feedback').insert({ date: selectedDate, note });

    try {
      await fetch(N8N_FEEDBACK_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: selectedDate,
          feedback: note,
          time: new Date().toLocaleTimeString('en-GB', { hour12: false }),
        }),
      });
    } catch {
      // best-effort notification only
    }

    setFeedbackSavedBanner('Feedback saved. Thank you.');
    setFeedbackText('');
  }

  // Inserts the post(s) an n8n webhook responded with (the [{ Caption, "Post
  // Date", "Image LInk", Status, Title, time }] shape) into Supabase. Returns
  // how many rows were inserted.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function insertGeneratedPosts(items: any, fallbackDate: string): Promise<number> {
    const list = Array.isArray(items) ? items : items ? [items] : [];
    if (list.length === 0) return 0;

    const rows = list.map((item) => ({
      title: pick(item, 'Title', 'title') || null,
      caption: pick(item, 'Caption', 'caption') || null,
      image_url: pick(item, 'Image LInk', 'Image Link', 'image_url') || null,
      scheduled_date: fromDDMMYYYY(pick(item, 'Post Date', 'post_date')) || fallbackDate,
      scheduled_time: normalizeIncomingTime(pick(item, 'time', 'Time')),
      status: normalizeIncomingStatus(pick(item, 'Status', 'status')),
    }));

    const { error } = await supabase.from('posts').insert(rows);
    if (error) {
      console.error(error);
      return 0;
    }
    return rows.length;
  }

  async function generateContent() {
    setGenerating(true);
    setBanner('');
    try {
      const response = await fetch('/api/generate-content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: fmtDate(selectedDate), slot: 'both' }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'Could not reach the n8n webhooks.');
      }

      const morningJson = result?.morning?.data ?? null;
      const eveningJson = result?.evening?.data ?? null;

      const insertedCount =
        (await insertGeneratedPosts(morningJson, selectedDate)) +
        (await insertGeneratedPosts(eveningJson, selectedDate));

      if (insertedCount > 0) {
        const partialFailure = result?.morning?.ok === false || result?.evening?.ok === false;
        const failureDetails = [result?.morning, result?.evening]
          .filter((webhook) => webhook?.ok === false)
          .map((webhook) => webhook.error)
          .filter(Boolean)
          .join(' ');
        setBanner(
          `${t.generatedBanner} ${insertedCount} ${t.postsWord} ${fmtDate(selectedDate)}.${
            partialFailure ? ` One slot failed: ${failureDetails}` : ''
          }`,
        );
        await loadDates();
        await loadPosts(selectedDate);
      } else if (result?.morning?.ok || result?.evening?.ok) {
        setBanner('The webhook responded but returned no content to save.');
      } else {
        setBanner('Could not generate content. Check the n8n webhooks.');
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : 'Could not reach the n8n webhooks.');
    } finally {
      setGenerating(false);
    }
  }

  // Runs the normal "Generate Content" flow but for only ONE slot (used by
  // the small "+ Add Post" -> "Generate Content" path to fill just the empty
  // slot, leaving the already-created slot untouched).
  async function generateContentForSlot(slotTime: string) {
    setFillingSlotGenerating(true);
    setBanner('');
    try {
      const slot = isMorningSlot(slotTime) ? 'morning' : 'evening';
      const response = await fetch('/api/generate-content', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date: fmtDate(selectedDate), slot }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(result?.error || 'Could not reach the n8n webhook.');
      }

      const json = result?.[slot]?.data ?? null;
      const insertedCount = await insertGeneratedPosts(json, selectedDate);

      if (insertedCount > 0) {
        setBanner(`${t.generatedBanner} ${insertedCount} ${t.postsWord} ${fmtDate(selectedDate)}.`);
        setAddPostPopupOpen(false);
        await loadDates();
        await loadPosts(selectedDate);
      } else if (result?.[slot]?.ok) {
        setBanner('The webhook responded but returned no content to save.');
      } else {
        setBanner('Could not generate content. Check the n8n webhook.');
      }
    } catch (error) {
      setBanner(error instanceof Error ? error.message : 'Could not reach the n8n webhook.');
    } finally {
      setFillingSlotGenerating(false);
    }
  }

  // "Add Custom Post" submit handler: optionally notifies the custom-post
  // webhook (title, description, image, date, slot time) so it can be picked
  // up downstream (e.g. scheduling automation), then saves the post itself so
  // it immediately shows up as a card matched to its slot/date.
  async function submitCustomPost() {
    const title = customPostForm.title.trim();
    const description = customPostForm.description.trim();
    const imagePrompt = customPostForm.imagePrompt.trim();
    const slot = customPostForm.slot || SLOT_MORNING;

    if (!title || !description) return;

    setCustomPostSubmitting(true);
    setCustomPostError('');

    // Generous timeout so "Preparing..." doesn't spin forever if the webhook
    // never answers — but it does NOT fall back to a locally-built post; a
    // failure here means no post is created and the form stays open to retry.
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 180000);

    try {
      const res = await fetch('/api/create-post', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title,
          content: description,
          imagePrompt,
          slot: slotLabel(slot),
          date: fmtDate(selectedDate),
        }),
        signal: controller.signal,
      });

      const raw = await res.text();
      let json: unknown = null;
      try {
        json = raw ? JSON.parse(raw) : null;
      } catch {
        json = null;
      }

      if (!res.ok) {
        const serverMsg =
          json && typeof json === 'object' && 'error' in (json as Record<string, unknown>)
            ? String((json as Record<string, unknown>).error)
            : `status ${res.status}`;
        throw new Error(serverMsg);
      }

      const item = Array.isArray(json) ? json[0] : json;
      if (!item) throw new Error('The webhook responded but returned no post data.');

      const resultTitle = pick(item, 'Title', 'title') || title;
      const resultCaption = pick(item, 'Caption', 'caption') || description;
      const resultImage = pick(item, 'Image LInk', 'Image Link', 'image_url') || '';
      const resultTime = normalizeIncomingTime(pick(item, 'time', 'Time') || slot);
      const resultDate = fromDDMMYYYY(pick(item, 'Post Date', 'post_date')) || selectedDate;

      const { error } = await supabase.from('posts').insert({
        title: resultTitle || null,
        caption: resultCaption || null,
        image_url: resultImage || null,
        scheduled_date: resultDate,
        scheduled_time: resultTime,
        status: 'draft',
      });

      if (error) throw new Error(error.message || 'Could not save the custom post to Supabase.');

      setBanner(`"${resultTitle}" added as a custom post.`);
      setShowCustomPostModal(false);
      setCustomPostSlotLock(null);
      setCustomPostForm({ title: '', description: '', imagePrompt: '', slot: SLOT_MORNING });
      setAddPostPopupOpen(false);
      await loadDates();
      await loadPosts(selectedDate);
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Unknown error';
      console.error('Create Post failed:', reason);
      setCustomPostError(`Could not generate the output: ${reason}`);
    } finally {
      clearTimeout(timeoutId);
      setCustomPostSubmitting(false);
    }
  }

  // Shared payload for approve / post-now webhooks. The caption and language
  // come straight from the saved post, so they always match what the popup
  // shows (translated and/or edited) and what Supabase holds.
  function buildActionPayload(post: Post) {
    return {
      date: fmtDate(post.scheduled_date),
      image: post.image_url || '',
      imageDriveLink: post.image_url || '',
      time: postTimes[post.id] || post.scheduled_time || '09:00',
      status: post.status,
      caption: post.caption || '',
      language: savedLangOf(post),
      title: deriveTitle(post),
    };
  }

  async function postNow(post: Post) {
    const selectedPlatforms = (platformsByPost[post.id] || []).filter(Boolean);
    if (selectedPlatforms.length === 0) {
      setPostNowWarnPostId(post.id);
      return;
    }

    const postNowUrl = isMorningSlot(postTimes[post.id] || post.scheduled_time)
      ? N8N_POST_NOW_MORNING_URL
      : N8N_POST_NOW_EVENING_URL;

    try {
      setPostNowWarnPostId(null);
      setPostNowPendingPostId(post.id);
      const res = await fetch(postNowUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ postId: post.id, platforms: selectedPlatforms, ...buildActionPayload(post) }),
      });
      const json = await res.json().catch(() => ({}));
      // n8n replies with e.g. [{ "update": "Posted", "Post date": "09-09-2026" }]
      const item = Array.isArray(json) ? json[0] : json;
      const isPosted = String(pick(item, 'update', 'status') || '').toLowerCase() === 'posted';
      if (res.ok && isPosted) {
        // Reflect the status right away instead of waiting only on Realtime —
        // belt-and-braces in case the automation doesn't also write Supabase.
        await supabase.from('posts').update({ status: 'posted' }).eq('id', post.id);
        setPostNowPendingPostId(null);
        setPostNowSuccessBanner('Your post is successful.');
        await loadPosts(selectedDate);
        await loadDates();
      }
      // If n8n responds before the actual publish finishes, the Realtime
      // subscription flips postNowPendingPostId -> success once status='posted'.
    } catch {
      setPostNowPendingPostId(null);
    }
  }

  async function approve(post: Post) {
    const selectedPlatforms = (platformsByPost[post.id] || []).filter(Boolean);
    if (selectedPlatforms.length === 0) {
      setApproveWarnPostId(post.id);
      return;
    }

    const { error } = await supabase
      .from('posts')
      .update({
        status: 'approved',
        platforms: selectedPlatforms,
        scheduled_time: postTimes[post.id] || '09:00',
      })
      .eq('id', post.id);

    if (!error) {
      setPlatformMenuPostId(null);
      setBanner(`"${deriveTitle(post)}" ${t.approvedBanner}`);

      const approveUrl = isMorningSlot(postTimes[post.id] || post.scheduled_time)
        ? N8N_APPROVE_MORNING_URL
        : N8N_APPROVE_EVENING_URL;
      try {
        await fetch(approveUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            postId: post.id,
            platforms: selectedPlatforms,
            ...buildActionPayload(post),
            status: 'approved',
          }),
        });
      } catch {
        // Supabase row is already updated; the webhook notification failing
        // shouldn't block the UI from reflecting the approval.
      }

      await loadPosts(selectedDate);
      await loadDates();
    }
  }

  async function beginEdit(post: Post): Promise<boolean> {
    const improveUrl = isMorningSlot(postTimes[post.id] || post.scheduled_time)
      ? N8N_IMPROVE_MORNING_URL
      : N8N_IMPROVE_EVENING_URL;
    try {
      const res = await fetch(improveUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          postId: post.id,
          date: fmtDate(post.scheduled_date),
          language: langOf(post),
        }),
      });
      if (res.ok) {
        const json = await res.json().catch(() => null);
        const item = Array.isArray(json) ? json[0] : json;

        if (item) {
          const updates: Record<string, unknown> = {};
          const caption = pick(item, 'Caption', 'caption');
          const title = pick(item, 'Title', 'title');
          const imageUrl = pick(item, 'Image LInk', 'Image Link', 'image_url');
          const time = pick(item, 'time', 'Time');
          if (caption !== undefined) {
            const lang = langOf(post);
            updates.caption = caption;
            updates.caption_lang = lang;
            if (lang === 'English') updates.caption_en = caption;
          }
          if (title !== undefined) updates.title = title;
          if (imageUrl !== undefined) updates.image_url = imageUrl;
          if (time !== undefined) updates.scheduled_time = normalizeIncomingTime(time);

          if (Object.keys(updates).length > 0) {
            const { error } = await supabase.from('posts').update(updates).eq('id', post.id);
            if (error) console.error(error);
          }
        }

        setBanner(`"${deriveTitle(post)}" edit request sent.`);
        await loadDates();
        await loadPosts(selectedDate);
        return true; // Realtime also refreshes viewPost once the row above is written
      }
      setBanner('Could not send edit request.');
      return false;
    } catch {
      setBanner('Could not reach the n8n webhook.');
      return false;
    }
  }

  // Saves a caption (in the given language) to Supabase and updates the screen.
  // English text is also kept in caption_en so the user can switch back later.
  async function persistCaption(post: Post, text: string, lang: CaptionLang): Promise<Post | null> {
    const patch: Record<string, unknown> = { caption: text, caption_lang: lang };
    if (lang === 'English') {
      patch.caption_en = text;
    } else {
      patch.caption_en = post.caption_en || (savedLangOf(post) === 'English' ? post.caption : null) || null;
    }

    const { data, error } = await supabase.from('posts').update(patch).eq('id', post.id).select().single();
    if (error || !data) {
      console.error(error);
      setBanner(`Could not save the caption: ${error?.message || 'unknown error'}`);
      return null;
    }

    const updated = data as Post;
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    setViewPost((vp) => (vp && vp.id === updated.id ? updated : vp));
    return updated;
  }

  async function saveModalEdit() {
    if (!viewPost) return;
    const nextCaption = modalDraftCaption || '';

    setModalCaptionText(nextCaption);
    setModalDraftCaption(nextCaption);
    setModalIsEditing(false);

    // An edit is saved in whatever language the popup is showing.
    const updated = await persistCaption(viewPost, nextCaption, langOf(viewPost));
    if (!updated) return;

    await loadDates();
    await loadPosts(selectedDate, { silent: true });
  }

  // ----------------------------------------------------------
  // Render
  // ----------------------------------------------------------
  return (
    <>
      <nav className="top-nav">
        <div className="brand">{t.navTitle}</div>
        <div className="nav-right">
          <label className="lang-wrap" title={t.langLabel}>
            🌐
            <select
              value={language}
              onChange={(e) => setLanguage(e.target.value as LangCode)}
              className="lang-select"
            >
              <option value="en">English</option>
              <option value="bn">বাংলা</option>
              <option value="de">Deutsch</option>
            </select>
          </label>
          <div className="notif-wrap">
            <button
              className="notif-btn"
              title="Notifications"
              aria-label="Notifications"
              onClick={() => {
                setNotifOpen((v) => !v);
                setUnreadCount(0);
              }}
            >
              🔔
              {unreadCount > 0 ? <span className="notif-badge">{unreadCount}</span> : null}
            </button>
            {notifOpen ? (
              <div className="notif-panel">
                {notifications.length === 0 ? (
                  <p>{t.noNotifications}</p>
                ) : (
                  notifications.map((n, i) => <p key={i}>{n}</p>)
                )}
              </div>
            ) : null}
          </div>
          <button className="profile-btn" title="Profile" aria-label="Profile">
            👤
          </button>
        </div>
      </nav>

      <div className="layout">
        <aside className="sidebar">
          <h2 className="calendar-title">{t.calendar}</h2>
          <div className="cal-head">
            <button
              className="ghost"
              onClick={() => setMonthView(new Date(monthView.getFullYear(), monthView.getMonth() - 1, 1))}
            >
              ◀
            </button>
            <strong>{monthLabel(monthView, t.locale)}</strong>
            <button
              className="ghost"
              onClick={() => setMonthView(new Date(monthView.getFullYear(), monthView.getMonth() + 1, 1))}
            >
              ▶
            </button>
          </div>
          <div className="weekdays">
            <span>Mo</span>
            <span>Tu</span>
            <span>We</span>
            <span>Th</span>
            <span>Fr</span>
            <span>Sa</span>
            <span>Su</span>
          </div>
          <div className="calendar-grid">
            {monthCells.map((d) => {
              const iso = toIsoDate(d);
              const inMonth = d.getMonth() === monthView.getMonth();
              const hasPost = dateSet.has(iso);
              const active = iso === selectedDate;
              const dateStatus = dateStatusMap.get(iso);
              const dateStyle = active
                ? { background: '#0F4C5C', borderColor: '#0F4C5C', color: '#fff' }
                : dateStatus === 'posted'
                ? { background: '#2d5fff', borderColor: '#2d5fff', color: '#fff' }
                : dateStatus === 'scheduled'
                ? { background: '#4caf50', borderColor: '#4caf50', color: '#fff' }
                : undefined;
              return (
                <button
                  key={iso}
                  className={`day-btn ${inMonth ? '' : 'muted'} ${hasPost ? 'has-post' : ''} ${
                    dateStatus === 'posted' ? 'has-post-posted' : ''
                  } ${dateStatus === 'scheduled' ? 'has-post-scheduled' : ''} ${active ? 'active' : ''}`}
                  style={dateStyle}
                  onClick={() => setSelectedDate(iso)}
                  title={hasPost ? t.hasPostsHint : t.noPostsHint}
                >
                  {d.getDate()}
                </button>
              );
            })}
          </div>
          <div
            style={{
              marginTop: '20px',
              fontSize: '12px',
              color: '#2d3a64',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '12px',
              flexWrap: 'wrap',
              textAlign: 'center',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <span
                className="calendar-legend-diamond scheduled"
                aria-hidden="true"
                style={{ transform: 'rotate(45deg)' }}
              />
              <span>Scheduled</span>
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
              <span
                className="calendar-legend-diamond posted"
                aria-hidden="true"
                style={{ transform: 'rotate(45deg)' }}
              />
              <span>posted</span>
            </span>
          </div>
        </aside>

        <main className="main">
          <header>
            <div className="selected-date-row">
              <p className="selected-date">
                {t.socialMediaPostFor} {selectedDateLabel}
              </p>
              <button
                type="button"
                className="feedback-top-btn btn-white"
                onClick={() => setFeedbackOpen(true)}
              >
                Feedback
              </button>
            </div>
            {postNowPendingPostId ? (
              <div className="banner postnow-pending-banner">
                This post will get posted on. Please wait for a while.
              </div>
            ) : null}
            {postNowSuccessBanner ? (
              <div className="banner postnow-success-banner" onClick={() => setPostNowSuccessBanner('')}>
                Your post is successful.
              </div>
            ) : null}
            {banner && <div className="banner">{banner}</div>}
            {feedbackSavedBanner ? (
              <div className="banner postnow-success-banner" onClick={() => setFeedbackSavedBanner('')}>
                {feedbackSavedBanner}
              </div>
            ) : null}
          </header>

          {loading ? <p>{t.loading}</p> : null}

          <div className="grid">
            {posts.map((post) => (
              <article className="card" key={post.id}>
                <div className="card-row">
                  <div className="image-wrap">
                    <img
                      src={proxiedImageUrl(post.image_url)}
                      alt="Post image"
                      onClick={() => setViewPost(post)}
                      style={{ cursor: 'pointer' }}
                      onError={(e) => {
                        e.currentTarget.src = 'https://via.placeholder.com/1200x700?text=Image+unavailable';
                      }}
                    />
                  </div>

                  <div className="card-media">
                    <h3 className="post-title clickable-title" onClick={() => setViewPost(post)}>
                      {deriveTitle(post)}
                    </h3>

                    <div className="schedule-hint-row">
                      <button type="button" className="schedule-hint-btn" disabled aria-disabled="true">
                        {formatCardTime(post.scheduled_time)}
                        {'\u00A0\u00A0\u00A0'}or
                      </button>

                      <div className="approve-wrap post-now-wrap">
                        <button
                          type="button"
                          className="schedule-hint-btn post-now-inline-btn"
                          onClick={() => postNow(post)}
                        >
                          Post Now
                        </button>
                        {postNowWarnPostId === post.id || approveWarnPostId === post.id ? (
                          <div className={`approve-pop ${isAndroid ? 'platform-warning-android' : ''}`}>
                            {t.platformRequiredWarning}
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="actions">
                      <button className="show-more-btn btn-white" onClick={() => setViewPost(post)}>
                        {t.showMore}
                      </button>

                      <div className="platform-picker-wrap">
                        <button
                          className={`platform-combo-btn btn-white ${
                            (platformsByPost[post.id] || []).length ? 'has-selection' : ''
                          }`}
                          onClick={() => {
                            setApproveWarnPostId(null);
                            setPostNowWarnPostId(null);
                            setPlatformMenuPostId((prev) => (prev === post.id ? null : post.id));
                          }}
                        >
                          <span
                            className={`platform-slot ${
                              (platformsByPost[post.id] || []).length ? 'has-selection' : ''
                            }`}
                          >
                            {(platformsByPost[post.id] || []).length === 0 ? (
                              <span className="platform-placeholder">{t.platform}</span>
                            ) : (
                              (platformsByPost[post.id] || []).map((pl) =>
                                pl === 'discard' ? (
                                  <span key={pl} className="platform-chip discard-chip" title="discard">
                                    Discard
                                  </span>
                                ) : (
                                  <span key={pl} className="platform-chip" title={pl}>
                                    <img src={platformIcon(pl)} alt={pl} />
                                  </span>
                                )
                              )
                            )}
                          </span>
                          {(platformsByPost[post.id] || []).length === 0 ? (
                            <span className="platform-caret">▼</span>
                          ) : null}
                        </button>

                        {platformMenuPostId === post.id ? (
                          <div className="platform-menu">
                            {['facebook', 'instagram', 'linkedin'].map((pl) => {
                              const selected = (platformsByPost[post.id] || []).includes(pl);
                              return (
                                <button
                                  key={pl}
                                  type="button"
                                  className={`platform-option ${selected ? 'selected' : ''}`}
                                  onClick={() => {
                                    setPlatformsByPost((prev) => {
                                      const current = prev[post.id] || [];
                                      const next = selected ? current.filter((x) => x !== pl) : [...current, pl];
                                      return { ...prev, [post.id]: next };
                                    });
                                    // keep the menu open so several platforms can be ticked
                                    setPlatformMenuPostId(post.id);
                                  }}
                                >
                                  {pl}
                                </button>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>

                      <div className="right-actions">
                        <div className="approve-wrap">
                          <button className="approve-btn" onClick={() => approve(post)}>
                            {t.approve}
                          </button>
                        </div>
                        <button
                          type="button"
                          disabled
                          aria-disabled="true"
                          className={`status-btn ${
                            post.status === 'posted'
                              ? 'status-posted'
                              : post.status === 'approved' || post.status === 'scheduled'
                              ? 'status-scheduled'
                              : 'btn-white'
                          }`}
                        >
                          {post.status === 'posted'
                            ? '✓ Posted'
                            : post.status === 'approved' || post.status === 'scheduled'
                            ? t.scheduledText
                            : t.statusText}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </article>
            ))}
            {!loading && posts.length === 0 ? (
              <div className="empty-state">
                <button
                  className={`generate-content-btn ${generating ? 'is-generating' : ''}`}
                  onClick={generateContent}
                  disabled={generating || customPostSubmitting}
                  aria-busy={generating}
                >
                  {generating ? (
                    <>
                      <span className="spinner" aria-hidden="true"></span>
                      {t.triggering}
                    </>
                  ) : (
                    t.generate
                  )}
                </button>
              </div>
            ) : null}

            {!loading && posts.length > 0 && missingSlot ? (
              <div style={{ position: 'relative', marginTop: '16px', textAlign: 'left' }}>
                <button
                  type="button"
                  className="btn-white"
                  onClick={() => {
                    const slotTime = missingSlot === 'morning' ? SLOT_MORNING : SLOT_EVENING;
                    setAddPostPopupSlot(slotTime);
                    setAddPostPopupOpen((v) => !v);
                  }}
                >
                  {t.addPostBtn}
                </button>
                {addPostPopupOpen ? (
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      marginTop: '8px',
                      background: '#fff',
                      border: '1px solid #e1e5f0',
                      borderRadius: '10px',
                      boxShadow: '0 8px 24px rgba(0,0,0,0.12)',
                      padding: '16px',
                      zIndex: 20,
                      minWidth: '260px',
                      textAlign: 'left',
                    }}
                  >
                    <p style={{ margin: '0 0 12px', color: '#2d3a64' }}>
                      {t.noPostForSlot.replace('{slot}', missingSlot === 'morning' ? '6:30' : '7:00')}
                    </p>
                    <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-start', flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        disabled={fillingSlotGenerating}
                        onClick={() =>
                          generateContentForSlot(
                            addPostPopupSlot || (missingSlot === 'morning' ? SLOT_MORNING : SLOT_EVENING)
                          )
                        }
                      >
                        {fillingSlotGenerating ? t.triggering : t.generate}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </main>
      </div>

      <img src="/logo.png" alt="Company logo" className="company-logo" />

      {feedbackOpen ? (
        <div className="modal-backdrop" onClick={() => setFeedbackOpen(false)}>
          <div className="modal feedback-modal" onClick={(e) => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setFeedbackOpen(false)}>
              ✕
            </button>
            <h3 style={{ marginTop: 0 }}>Share feedback</h3>
            <p style={{ marginTop: 0, color: '#5b647e' }}>Tell us why posts are not approved for this date.</p>
            <textarea
              className="feedback-textarea"
              placeholder="Write your feedback..."
              value={feedbackText}
              onChange={(e) => setFeedbackText(e.target.value)}
            />
            <div className="modal-actions">
              <button className="btn-white" onClick={() => setFeedbackOpen(false)}>
                Cancel
              </button>
              <button onClick={submitDateFeedback} disabled={!feedbackText.trim()}>
                Submit Feedback
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {viewPost ? (
        <div className="modal-backdrop">
          <div className="modal" ref={modalRef} onClick={(e) => e.stopPropagation()}>
            <button
              className="modal-close"
              onClick={() => {
                setViewPost(null);
                setLangMenuOpen(false);
                setModalIsEditing(false);
                setModalDraftCaption('');
              }}
            >
              ✕
            </button>
            <img
              className="modal-image"
              src={proxiedImageUrl(viewPost.image_url)}
              alt="Post image"
              onError={(e) => {
                e.currentTarget.src = 'https://via.placeholder.com/1200x700?text=Image+unavailable';
              }}
            />
            <div className="modal-lang-row">
              <div className="lang-modal-wrap">
                <button type="button" className="lang-modal-select" onClick={() => setLangMenuOpen((v) => !v)}>
                  {langOf(viewPost) === 'English'
                    ? 'EN'
                    : langOf(viewPost) === 'Bengali'
                    ? 'BD'
                    : 'DE'}{' '}
                  <span className="lang-caret">▼</span>
                </button>
                {langMenuOpen ? (
                  <div className="lang-modal-menu">
                    {[
                      { value: 'English', label: 'EN' },
                      { value: 'Bengali', label: 'BD' },
                      { value: 'German', label: 'DE' },
                    ].map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        className={`lang-modal-option ${
                          langOf(viewPost) === opt.value ? 'selected' : ''
                        }`}
                        onClick={() => {
                          setImproveLangByPost((prev) => ({ ...prev, [viewPost.id]: opt.value }));
                          setLangMenuOpen(false);
                        }}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
            <div className="modal-caption-row">
              {modalIsEditing ? (
                <div className="modal-caption-edit-wrap">
                  <button
                    type="button"
                    className="modal-caption-edit-close"
                    onClick={() => {
                      setModalIsEditing(false);
                      setModalDraftCaption(modalCaptionText || '');
                    }}
                    aria-label="Cancel caption edit"
                  >
                    ✕
                  </button>
                  <textarea
                    className="modal-caption-editor"
                    value={modalDraftCaption}
                    onChange={(e) => setModalDraftCaption(e.target.value)}
                  />
                </div>
              ) : (
                <>
                  <p className="modal-caption" dir="auto">
                    {modalCaptionLoading ? 'Translating...' : modalCaptionText}
                  </p>
                  {!modalCaptionLoading && modalTranslationFailed ? (
                    <p style={{ margin: '6px 0 0', fontSize: '12px', color: '#9a5b00' }}>
                      Translation failed — showing the original text.
                      {modalTranslationError ? ` (${modalTranslationError})` : ''}{' '}
                      <button
                        type="button"
                        onClick={() => setTranslateNonce((n) => n + 1)}
                        style={{
                          all: 'unset',
                          cursor: 'pointer',
                          textDecoration: 'underline',
                          color: '#2d5fff',
                          fontSize: '12px',
                        }}
                      >
                        Retry
                      </button>
                    </p>
                  ) : null}
                </>
              )}
            </div>
            <div className="modal-actions">
              {modalIsEditing && modalHasChanges ? (
                <button className="improve-btn" onClick={saveModalEdit}>
                  Save
                </button>
              ) : (
                <>
                  <button
                    disabled={improvingPostId === viewPost.id}
                    className={improvingPostId === viewPost.id ? 'improve-btn loading' : 'improve-btn'}
                    onClick={async () => {
                      const currentPost = viewPost;
                      setImprovingPostId(currentPost.id);
                      const ok = await beginEdit(currentPost);
                      setImprovingPostId(null);
                      if (ok) {
                        const now = new Date();
                        const datePart = now.toLocaleDateString();
                        const timePart = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const notice = `${firstFourWords(deriveTitle(currentPost))}... improved on ${datePart} ${timePart}`;
                        setNotifications((prev) => [notice, ...prev]);
                        setUnreadCount((n) => n + 1);
                        setShowMoreNotice(notice);
                        setTimeout(() => setShowMoreNotice(''), 6500);
                      }
                    }}
                  >
                    Improve
                  </button>
                  <button
                    className="improve-btn"
                    onClick={() => {
                      const currentScrollTop = modalRef.current ? modalRef.current.scrollTop : 0;
                      setModalIsEditing(true);
                      setModalDraftCaption(modalCaptionText || '');
                      requestAnimationFrame(() => {
                        if (modalRef.current) modalRef.current.scrollTop = currentScrollTop;
                      });
                    }}
                  >
                    {t.edit}
                  </button>
                </>
              )}
              {improvingPostId === viewPost.id ? <span className="spinner" aria-label="loading" /> : null}
            </div>
          </div>
        </div>
      ) : null}

      {showMoreNotice ? (
        <div className="screen-notice" onClick={() => setShowMoreNotice('')}>
          {showMoreNotice}
        </div>
      ) : null}
    </>
  );
}