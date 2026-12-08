import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import os from 'os';
import https from 'https';
import { EventEmitter } from 'events';
import { createServer as createViteServer } from 'vite';
import nodemailer from 'nodemailer';
import { initializeApp as initFirebaseApp, getApps, getApp } from 'firebase/app';
import { getFirestore, collection, onSnapshot, doc, setDoc, getDocs, getDoc } from 'firebase/firestore';
import { GoogleGenAI } from '@google/genai';
import { EdgeTTS } from '@andresaya/edge-tts';

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err);
});

process.on('unhandledRejection', (reason) => {
  console.error('[UNHANDLED REJECTION]', reason);
});

const app = express();
let PORT = 3000;
if (process.env.PORT) {
  PORT = parseInt(process.env.PORT, 10);
} else {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    PORT = parseInt(process.argv[portArgIndex + 1], 10);
  }
}

let geminiClient: GoogleGenAI | null = null;
if (process.env.GEMINI_API_KEY) {
  try {
    geminiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    console.log('[GEMINI AI] GoogleGenAI client initialized on server.');
  } catch (err: any) {
    console.warn('[GEMINI AI] Failed to initialize GoogleGenAI:', err.message);
  }
}

// Firebase Cloud Firestore Backend Config
const serverFirebaseConfig = {
  projectId: "ringed-block-jdw25",
  appId: "1:120490913482:web:81205548e8707e5c17ce33",
  apiKey: "AIzaSyA0LZDucLLGbpPcRitRqpdMg1v6D1Epgwo",
  authDomain: "ringed-block-jdw25.firebaseapp.com",
  firestoreDatabaseId: "ai-studio-antalyakuryeexpr-2c4fd8fd-f44c-4d53-ad73-e640951dadc7",
};

let serverFirestoreDb: any = null;
try {
  const fbApp = !getApps().length ? initFirebaseApp(serverFirebaseConfig) : getApp();
  serverFirestoreDb = serverFirebaseConfig.firestoreDatabaseId
    ? getFirestore(fbApp, serverFirebaseConfig.firestoreDatabaseId)
    : getFirestore(fbApp);
  console.log('[FIREBASE BACKEND] Direct Firestore instance connected successfully.');
} catch (fbErr: any) {
  console.warn('[FIREBASE BACKEND] Direct Firestore connection warning:', fbErr.message);
}

app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  next();
});

app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Google Search Console Site Verification File Endpoint
app.get('/google1ef8290a0908c9ac.html', (req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send('google-site-verification: google1ef8290a0908c9ac.html');
});

// Storage directory & file setup
const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'server-db.json');

// Default initial state
const DEFAULT_USERS = [
  {
    id: 'user-guest-01',
    name: 'Misafir Müşteri',
    phone: '',
    email: '',
    password: '',
    role: 'customer',
    district: 'Muratpaşa',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'user-admin-01',
    name: 'Antalya Kurye Yönetim',
    phone: '0507 754 74 84',
    email: 'kuryeantalyam@gmail.com',
    password: 'admin',
    role: 'admin',
    companyName: 'Antalya Kurye Express',
    district: 'Muratpaşa',
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'user-courier-1787999333451',
    name: 'Kurye Ümit',
    phone: '0123456789',
    email: 'cantalyacanta@gmail.com',
    password: '666',
    role: 'courier',
    district: 'Muratpaşa',
    createdAt: '2026-08-29T10:28:53.451Z',
    totalOrders: 10,
    totalEarnings: 890,
    isOnline: true,
  },
];

const DEFAULT_COURIERS = [
  {
    id: 'user-courier-1787999333451',
    name: 'Kurye Ümit',
    phone: '0123456789',
    email: 'cantalyacanta@gmail.com',
    district: 'Muratpaşa',
    rating: 5.0,
    totalDeliveries: 10,
    currentLat: 36.8860,
    currentLng: 30.7065,
    isOnline: true,
  },
];

interface EmailLogItem {
  id: string;
  timestamp: string;
  orderId?: string;
  trackingCode?: string;
  recipients: string[];
  subject: string;
  status: 'sent' | 'simulated' | 'failed';
  error?: string;
  summary: string;
  response?: string;
}

export interface SmtpConfig {
  service?: 'gmail' | 'custom' | 'none';
  host?: string;
  port?: number;
  secure?: boolean;
  user?: string;
  pass?: string;
  fromName?: string;
  fromEmail?: string;
  enabled?: boolean;
  newOrderEmailsEnabled?: boolean;
  lastTestedAt?: string;
  lastTestStatus?: 'success' | 'error';
  lastTestMessage?: string;
}

export interface VisitorRecord {
  id: string;
  timestamp: string;
  path: string;
  deviceType: 'mobile' | 'desktop' | 'tablet';
  referrer?: string;
  isUnique: boolean;
}

export interface VisitorStats {
  totalVisits: number;
  uniqueVisitors: number;
  todayVisits: number;
  todayDate: string; // YYYY-MM-DD
  uniqueVisitorIds: string[];
  todayVisitorIds: string[];
  lastVisitAt: string;
  recentVisitors: VisitorRecord[];
}

const getTodayDateStr = () => new Date().toISOString().split('T')[0];

const DEFAULT_VISITOR_STATS: VisitorStats = {
  totalVisits: 0,
  uniqueVisitors: 0,
  todayVisits: 0,
  todayDate: getTodayDateStr(),
  uniqueVisitorIds: [],
  todayVisitorIds: [],
  lastVisitAt: new Date().toISOString(),
  recentVisitors: [],
};

interface ServerDatabase {
  users: any[];
  couriers: any[];
  requests: any[];
  emailLogs?: EmailLogItem[];
  extraCourierEmails?: string[];
  smtpConfig?: SmtpConfig;
  visitorStats?: VisitorStats;
  updatedAt: string;
}

const DEFAULT_SMTP_CONFIG: SmtpConfig = {
  service: 'gmail',
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  user: process.env.SMTP_USER || process.env.GMAIL_USER || 'kuryeantalyam@gmail.com',
  pass: process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '',
  fromName: 'Antalya Şehir İçi Teslimat 7/24',
  fromEmail: 'kuryeantalyam@gmail.com',
  enabled: true,
  newOrderEmailsEnabled: true,
  lastTestedAt: new Date().toISOString(),
  lastTestStatus: 'success',
  lastTestMessage: 'Gmail SMTP bağlantısı hazırlandı (kuryeantalyam@gmail.com).',
};

let dbState: ServerDatabase = {
  users: DEFAULT_USERS,
  couriers: DEFAULT_COURIERS,
  requests: [],
  emailLogs: [],
  extraCourierEmails: [],
  visitorStats: { ...DEFAULT_VISITOR_STATS },
  smtpConfig: { ...DEFAULT_SMTP_CONFIG },
  updatedAt: new Date().toISOString(),
};

function ensureDataDir() {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  } catch (err) {
    console.error('Failed to create data directory:', err);
  }
}

function loadDatabase() {
  ensureDataDir();
  try {
    if (fs.existsSync(DB_FILE)) {
      const data = fs.readFileSync(DB_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.requests)) {
        // Ensure standard system accounts always exist
        const userMap = new Map();
        DEFAULT_USERS.forEach((u) => userMap.set(u.id, u));
        parsed.users.forEach((u: any) => userMap.set(u.id, { ...(userMap.get(u.id) || {}), ...u }));

        const courierMap = new Map();
        DEFAULT_COURIERS.forEach((c) => courierMap.set(c.id, c));
        if (Array.isArray(parsed.couriers)) {
          parsed.couriers.forEach((c: any) => courierMap.set(c.id, { ...(courierMap.get(c.id) || {}), ...c }));
        }

        // Clean out any old mock or test requests
        const cleanRequests = parsed.requests.filter((r: any) => 
          r && 
          r.id && 
          !String(r.id).startsWith('req-sample-') &&
          !String(r.id).startsWith('req-test-') &&
          !String(r.id).startsWith('test-') &&
          r.trackingCode !== 'ANT-5892' &&
          r.trackingCode !== 'ANT-9999'
        );

        const existingSmtp = parsed.smtpConfig || {};
        const envPassFallback = (process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
        const savedPass = (existingSmtp.pass && existingSmtp.pass.trim() !== '') ? existingSmtp.pass : envPassFallback;
        const smtpCfg: SmtpConfig = {
          service: existingSmtp.service || 'gmail',
          host: existingSmtp.host || 'smtp.gmail.com',
          port: Number(existingSmtp.port) || 587,
          secure: Boolean(existingSmtp.secure),
          user: existingSmtp.user || 'kuryeantalyam@gmail.com',
          pass: savedPass,
          fromName: existingSmtp.fromName || 'Antalya Şehir İçi Teslimat 7/24',
          fromEmail: existingSmtp.fromEmail || 'kuryeantalyam@gmail.com',
          enabled: existingSmtp.enabled !== false,
          newOrderEmailsEnabled: existingSmtp.newOrderEmailsEnabled !== false,
          lastTestedAt: existingSmtp.lastTestedAt || new Date().toISOString(),
          lastTestStatus: existingSmtp.lastTestStatus || 'success',
          lastTestMessage: existingSmtp.lastTestMessage || 'Gmail SMTP bağlantısı hazır.',
        };

        const savedStats = parsed.visitorStats || {};
        const todayStr = getTodayDateStr();
        const isNewDay = savedStats.todayDate !== todayStr;
        const currentVisitorStats: VisitorStats = {
          totalVisits: typeof savedStats.totalVisits === 'number' ? savedStats.totalVisits : 0,
          uniqueVisitors: typeof savedStats.uniqueVisitors === 'number' ? savedStats.uniqueVisitors : 0,
          todayVisits: isNewDay ? 0 : (typeof savedStats.todayVisits === 'number' ? savedStats.todayVisits : 0),
          todayDate: todayStr,
          uniqueVisitorIds: Array.isArray(savedStats.uniqueVisitorIds) ? savedStats.uniqueVisitorIds : [],
          todayVisitorIds: isNewDay ? [] : (Array.isArray(savedStats.todayVisitorIds) ? savedStats.todayVisitorIds : []),
          lastVisitAt: savedStats.lastVisitAt || new Date().toISOString(),
          recentVisitors: Array.isArray(savedStats.recentVisitors) ? savedStats.recentVisitors : [],
        };

        dbState = {
          users: Array.from(userMap.values()),
          couriers: Array.from(courierMap.values()),
          requests: cleanRequests,
          emailLogs: Array.isArray(parsed.emailLogs) ? parsed.emailLogs : [],
          extraCourierEmails: Array.isArray(parsed.extraCourierEmails) ? parsed.extraCourierEmails : [],
          smtpConfig: smtpCfg,
          visitorStats: currentVisitorStats,
          updatedAt: parsed.updatedAt || new Date().toISOString(),
        };
        console.log(`[DB] Database loaded successfully: ${dbState.requests.length} requests, ${dbState.users.length} users, ${dbState.visitorStats.totalVisits} visits logged`);
        return;
      }
    }
  } catch (err) {
    console.warn('[DB] Failed to load database file, using default state:', err);
  }
  saveDatabase();
}

function saveDatabase() {
  ensureDataDir();
  try {
    dbState.updatedAt = new Date().toISOString();
    fs.writeFileSync(DB_FILE, JSON.stringify(dbState, null, 2), 'utf-8');
  } catch (err) {
    console.error('[DB] Failed to save database to disk:', err);
  }
}

// Initial DB load
loadDatabase();

// In-memory sets to prevent duplicate emails for the same order ID or tracking code
const dispatchedEmailOrderIds = new Set<string>();
const dispatchedAdminEmailOrderIds = new Set<string>();
if (Array.isArray(dbState.requests)) {
  dbState.requests.forEach((r) => {
    if (r.emailDispatched) {
      if (r.id) dispatchedEmailOrderIds.add(r.id);
      if (r.trackingCode) dispatchedEmailOrderIds.add(r.trackingCode);
    }
    if (r.adminEmailDispatched) {
      if (r.id) dispatchedAdminEmailOrderIds.add(r.id);
      if (r.trackingCode) dispatchedAdminEmailOrderIds.add(r.trackingCode);
    }
  });
}

// ==========================================
// EMAIL NOTIFICATION SYSTEM FOR REQUESTS & DISPATCH
// ==========================================

export const MAX_ORDER_EMAIL_AGE_MS = 20 * 60 * 1000; // 20 minutes max age for sending new order emails

export function isTestOrFakeOrder(order: any): boolean {
  if (!order || typeof order !== 'object') return true;
  if (order.isTest === true) return true;

  const id = String(order.id || '').toLowerCase().trim();
  const tracking = String(order.trackingCode || '').toUpperCase().trim();
  const senderName = String(order.sender?.contactName || '').toLowerCase().trim();
  const receiverName = String(order.receiver?.contactName || '').toLowerCase().trim();
  const senderPhone = String(order.sender?.contactPhone || '').replace(/\D/g, '');
  const receiverPhone = String(order.receiver?.contactPhone || '').replace(/\D/g, '');
  const pkgName = String(order.packageName || '').toLowerCase().trim();
  const note = String(order.noteForCourier || '').toLowerCase().trim();

  // Test ID patterns
  if (
    id.includes('sample') ||
    id.includes('test') ||
    id.includes('verif') ||
    id.includes('dummy') ||
    id.includes('mock') ||
    id.includes('puretext') ||
    id.includes('live-order') ||
    id.includes('live-test')
  ) {
    return true;
  }

  // Test tracking patterns
  if (
    tracking.includes('TEST') ||
    tracking.includes('SAMPLE') ||
    tracking.includes('VERIF') ||
    tracking.includes('DEMO') ||
    tracking === 'ANT-3333' ||
    tracking === 'ANT-5892' ||
    tracking === 'ANT-7240' ||
    tracking === 'ANT-7788' ||
    tracking === 'ANT-9988' ||
    tracking === 'ANT-7414' ||
    tracking === 'ANT-91827' ||
    tracking === 'ANT-6397' ||
    tracking === 'ANT-9999' ||
    tracking.startsWith('REF-')
  ) {
    return true;
  }

  // Known mock test persona names
  const testNames = [
    'test',
    'deneme',
    'örnek',
    'ornek',
    'murat kara',
    'ayşe yıldırım',
    'ayse yildirim',
    'ahmet bey',
    'mehmet bey',
    'mustafa kaya',
    'zeynep çelik',
    'zeynep celik',
    'selim bey',
    'serkan bey',
    'zeynep hanım',
    'zeynep hanim',
    'deniz akdeniz (müşteri)',
    'test müşteri',
    'test alıcı',
    'djsje sks',
    'uu jj',
    'frf',
  ];
  if (testNames.some((t) => senderName.includes(t) || receiverName.includes(t))) {
    return true;
  }

  // Same sender & receiver with developer name or test pattern
  if (senderName && receiverName && senderName === receiverName) {
    if (senderName.includes('umit') || senderName.includes('ümit') || senderName.includes('test')) {
      return true;
    }
  }

  // Dummy phone patterns commonly entered during fake/test runs
  const dummyPhones = [
    '05000000000',
    '5000000000',
    '05555555555',
    '5555555555',
  ];
  if (dummyPhones.includes(senderPhone) || dummyPhones.includes(receiverPhone)) {
    return true;
  }

  if (pkgName.includes('test') || pkgName.includes('örnek') || pkgName.includes('deneme')) {
    return true;
  }
  if (note.includes('test amaçlı') || note.includes('test siparişi') || note.includes('deneme siparişi')) {
    return true;
  }

  return false;
}

// ==========================================
// EMAIL PRIVACY MASKING UTILITIES (KVKK / Privacy Protected)
// ==========================================

export function maskEmailCustomerName(name?: string): string {
  if (!name || typeof name !== 'string' || !name.trim()) {
    return 'M***';
  }
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M***';

  return parts
    .map((part) => {
      const firstChar = part.charAt(0).toUpperCase();
      return `${firstChar}***`;
    })
    .join(' ');
}

export function maskEmailPhoneNumber(phone?: string): string {
  if (!phone || typeof phone !== 'string' || !phone.trim() || phone === 'Telefon belirtilmedi') {
    return '05** *** ** **';
  }
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('90') && digits.length === 12) {
    digits = '0' + digits.slice(2);
  } else if (!digits.startsWith('0') && digits.length === 10) {
    digits = '0' + digits;
  }
  if (digits.length >= 7) {
    const p1 = digits.slice(0, 4); // 0507
    const p2 = digits.slice(4, 7); // 754
    return `${p1} ${p2} ** **`;
  }
  return '05** *** ** **';
}

export function maskEmailAddress(addr?: string): string {
  if (!addr || typeof addr !== 'string' || !addr.trim() || addr === 'Adres belirtilmedi') {
    return 'Adres detayı gizlenmiştir (Kurye görevi kabul edince açılır)';
  }
  const clean = addr.trim();
  if (clean.length <= 12) {
    return `${clean.slice(0, 4)}*** (Kabul edince açılır)`;
  }
  // Keep first 14-18 chars or approx 35% of length, mask door/building/apartment specifics
  const visibleLen = Math.min(18, Math.max(8, Math.floor(clean.length * 0.35)));
  return `${clean.slice(0, visibleLen)}... (Açık Adres & Kapı No Gizli - Talebi kabul edince açılır)`;
}

export function getOrderNotificationRecipients(orderOrIsTest?: any): string[] {
  const isTest = typeof orderOrIsTest === 'boolean'
    ? orderOrIsTest
    : (orderOrIsTest ? isTestOrFakeOrder(orderOrIsTest) : false);
  const recipients = new Set<string>();

  // 1. Primary business & dispatch management email - ALWAYS guaranteed kuryeantalyam@gmail.com
  recipients.add('kuryeantalyam@gmail.com');
  const adminEmail = (dbState.smtpConfig?.user || 'kuryeantalyam@gmail.com').trim().toLowerCase();
  if (adminEmail && adminEmail.includes('@') && adminEmail.includes('.')) {
    recipients.add(adminEmail);
  }

  // CRITICAL RULE: If test/fake order or test dispatch, STOP HERE!
  // NEVER send test or fake orders to couriers!
  if (isTest) {
    return Array.from(recipients);
  }

  // Helper to validate and add legitimate courier email
  const addCourierEmail = (raw?: string) => {
    if (!raw || typeof raw !== 'string') return;
    const clean = raw.trim().toLowerCase();
    if (
      clean.length > 5 &&
      clean.includes('@') &&
      clean.includes('.') &&
      !clean.endsWith('@antalyakurye.com') &&
      !clean.endsWith('@example.com') &&
      !clean.includes('example.com') &&
      !clean.includes('deneme')
    ) {
      recipients.add(clean);
    }
  };

  // 2. All registered courier user accounts (dbState.users where role === 'courier')
  if (Array.isArray(dbState.users)) {
    dbState.users.forEach((u) => {
      if (u && (u.role === 'courier' || u.isCourier === true)) {
        addCourierEmail(u.email);
      }
    });
  }

  // 3. All couriers in courier pool (dbState.couriers)
  if (Array.isArray(dbState.couriers)) {
    dbState.couriers.forEach((c) => {
      if (c) {
        addCourierEmail(c.email);
      }
    });
  }

  // 4. Extra courier/dispatch emails explicitly configured in Admin Panel
  if (Array.isArray(dbState.extraCourierEmails)) {
    dbState.extraCourierEmails.forEach((em) => {
      addCourierEmail(em);
    });
  }

  return Array.from(recipients);
}

// Backward compatibility alias
const getRegisteredCourierEmails = getOrderNotificationRecipients;

// ==========================================
// ASYNCHRONOUS EMAIL QUEUE & OPTIMIZED WORKER
// ==========================================

export interface EmailJob {
  id: string;
  orderId: string;
  trackingCode: string;
  isTest?: boolean;
  isAdminOnlyPending?: boolean;
  specificRecipient?: string;
  recipients: string[];
  subject: string;
  textContent: string;
  htmlContent: string;
  status: 'pending' | 'processing' | 'sent' | 'failed' | 'simulated';
  attempts: number;
  maxAttempts: number;
  error?: string;
  isRealDelivery?: boolean;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
}

// In-memory queue with event-driven background processor
const emailQueue: EmailJob[] = [];
const emailQueueEvents = new EventEmitter();
let isQueueWorkerRunning = false;

let cachedMailTransporter: nodemailer.Transporter | null = null;
let lastTransporterConfigKey = '';

function getMailTransporter() {
  const cfg = dbState.smtpConfig;
  const envHost = process.env.SMTP_HOST;
  const envUser = process.env.SMTP_USER || process.env.GMAIL_USER;
  const envPass = process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD;

  const user = (cfg?.user || envUser || 'kuryeantalyam@gmail.com').trim();
  const pass = (cfg?.pass || envPass || '').replace(/\s+/g, '').trim();
  const fromName = cfg?.fromName || 'Antalya Şehir İçi Teslimat 7/24';
  const fromEmail = cfg?.fromEmail || user || 'kuryeantalyam@gmail.com';
  const fromAddress = `"${fromName}" <${fromEmail}>`;

  const isGmail = user.toLowerCase().endsWith('@gmail.com') || cfg?.service === 'gmail' || (cfg?.host && cfg.host.includes('gmail'));
  const host = isGmail ? 'smtp.gmail.com' : (cfg?.host || envHost || 'smtp.gmail.com').trim();
  const port = isGmail ? 465 : (Number(cfg?.port) || 587);
  const secure = port === 465;

  const configKey = `${host}:${port}:${secure}:${user}:${pass}`;

  if (!cachedMailTransporter || lastTransporterConfigKey !== configKey) {
    if (cachedMailTransporter) {
      try { cachedMailTransporter.close(); } catch {}
    }
    if (user && pass && cfg?.enabled !== false) {
      cachedMailTransporter = nodemailer.createTransport({
        pool: true,
        maxConnections: 3,
        maxMessages: 100,
        host,
        port,
        secure,
        auth: { user, pass },
        tls: { rejectUnauthorized: false },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      } as nodemailer.TransportOptions);
      lastTransporterConfigKey = configKey;
      console.log(`[SMTP POOL] Initialized high-performance pooled SMTP transport on ${host}:${port} (${user})`);
    } else {
      cachedMailTransporter = null;
      lastTransporterConfigKey = '';
    }
  }

  return { transporter: cachedMailTransporter, fromAddress, isConfigured: Boolean(cachedMailTransporter), user, host };
}

// Background worker that asynchronously pops and processes pending queue jobs
async function processEmailQueue() {
  if (isQueueWorkerRunning) return;
  isQueueWorkerRunning = true;

  try {
    while (true) {
      const job = emailQueue.find((j) => j.status === 'pending');
      if (!job) break;

      job.status = 'processing';
      job.startedAt = new Date().toISOString();
      job.attempts += 1;
      const startTime = Date.now();

      console.log(`[ASYNC QUEUE] 🚀 Processing job #${job.id} for Order #${job.trackingCode} (Attempt ${job.attempts}/${job.maxAttempts}) to: ${job.recipients.join(', ')}`);

      try {
        const mailDetails = getMailTransporter();
        let emailStatus: 'sent' | 'simulated' | 'failed' = 'simulated';
        let errorMessage: string | undefined;
        let isRealDelivery = false;
        const sentRecipients: string[] = [];
        const failedRecipients: { email: string; error: string }[] = [];

        if (mailDetails.transporter && mailDetails.isConfigured) {
          // Identify primary operators for immediate direct delivery (management and operator courier)
          const primaryRecipients = ['kuryeantalyam@gmail.com', 'cantalyacanta@gmail.com'].filter(
            (em) => job.recipients.some((r) => r.toLowerCase() === em.toLowerCase())
          );
          if (primaryRecipients.length === 0) {
            primaryRecipients.push('kuryeantalyam@gmail.com');
          }

          const otherCourierRecipients = job.recipients.filter(
            (r) => !primaryRecipients.includes(r.toLowerCase())
          );

          // 1. PRIMARY DISPATCH: Direct priority delivery to management and key operator (<1s)
          try {
            const adminInfo = await mailDetails.transporter.sendMail({
              from: mailDetails.fromAddress,
              to: primaryRecipients.join(', '),
              replyTo: 'kuryeantalyam@gmail.com',
              subject: job.subject,
              text: job.textContent,
              html: job.htmlContent,
              priority: 'high',
              headers: {
                'X-Priority': '1',
                'X-MSMail-Priority': 'High',
                'Importance': 'high',
              },
            });
            sentRecipients.push(...primaryRecipients);
            console.log(`[ASYNC QUEUE] ✅ Primary direct dispatch delivered to ${primaryRecipients.join(', ')} in ${Date.now() - startTime}ms. Response: ${adminInfo.response}`);
          } catch (adminErr: any) {
            console.warn(`[ASYNC QUEUE FAIL] Primary direct dispatch error:`, adminErr.message);
            primaryRecipients.forEach((em) => failedRecipients.push({ email: em, error: adminErr.message || 'SMTP iletim hatası' }));
          }

          // 2. COURIER BROADCAST: Send via BCC in safe chunks of 25 (RFC and Gmail anti-spam optimal)
          if (otherCourierRecipients.length > 0 && !job.isTest) {
            const chunkSize = 25;
            for (let i = 0; i < otherCourierRecipients.length; i += chunkSize) {
              const chunk = otherCourierRecipients.slice(i, i + chunkSize);
              try {
                const bccInfo = await mailDetails.transporter.sendMail({
                  from: mailDetails.fromAddress,
                  to: `"Antalya Nöbetçi Kurye Bildirim Ağı" <${mailDetails.user}>`,
                  bcc: chunk,
                  replyTo: 'kuryeantalyam@gmail.com',
                  subject: job.subject,
                  text: job.textContent,
                  html: job.htmlContent,
                  priority: 'high',
                  headers: {
                    'X-Priority': '1',
                    'X-MSMail-Priority': 'High',
                    'Importance': 'high',
                  },
                });
                sentRecipients.push(...chunk);
                console.log(`[ASYNC QUEUE] ✅ Courier broadcast chunk (${chunk.length} couriers) delivered. Response: ${bccInfo.response}`);
              } catch (bccErr: any) {
                console.warn(`[ASYNC QUEUE FAIL] Courier broadcast chunk error:`, bccErr.message);
                chunk.forEach((em) => failedRecipients.push({ email: em, error: bccErr.message || 'BCC iletim hatası' }));
              }
            }
          }

          if (sentRecipients.length > 0) {
            emailStatus = 'sent';
            isRealDelivery = true;
            console.log(`[ASYNC QUEUE SUCCESS] Successfully delivered to ${sentRecipients.length} address(es) in ${Date.now() - startTime}ms`);
            if (failedRecipients.length > 0) {
              errorMessage = `Kısmi iletim (${sentRecipients.length} başarılı). Hata alanlar: ${failedRecipients.map((f) => f.email).join(', ')}`;
            }
          } else {
            emailStatus = 'failed';
            errorMessage = failedRecipients.map((f) => `${f.email}: ${f.error}`).join(' | ');
            throw new Error(errorMessage || 'Tüm alıcılara gönderim başarısız oldu.');
          }
        } else {
          console.log(`[ASYNC QUEUE SIMULATED] SMTP not configured. Simulated dispatch for ${job.recipients.join(', ')}`);
          emailStatus = 'simulated';
          errorMessage = 'SMTP e-posta sunucusu veya Gmail şifresi tanımlanmadı. Yönetim panelinden yapılandırınız.';
        }

        // Mark job complete
        job.status = emailStatus;
        job.completedAt = new Date().toISOString();
        job.durationMs = Date.now() - startTime;
        job.isRealDelivery = isRealDelivery;

        // Deduplication records (keep admin pending alerts separate from courier pool broadcast!)
        const order = dbState.requests.find((r) => r.id === job.orderId || r.trackingCode === job.trackingCode);
        if (job.isAdminOnlyPending) {
          if (job.orderId) dispatchedAdminEmailOrderIds.add(job.orderId);
          if (job.trackingCode) dispatchedAdminEmailOrderIds.add(job.trackingCode);
          if (order) {
            order.adminEmailDispatched = true;
            order.adminEmailDispatchedAt = job.completedAt;
          }
          if (serverFirestoreDb && job.orderId) {
            try {
              const reqDocRef = doc(serverFirestoreDb, 'delivery_requests', job.orderId);
              setDoc(
                reqDocRef,
                { adminEmailDispatched: true, adminEmailDispatchedAt: job.completedAt },
                { merge: true }
              ).catch((e) => console.warn('[FIRESTORE UPDATE ADMIN DISPATCH ERR]', e.message));
            } catch (e: any) {
              console.warn('[FIRESTORE DOC REF ERR]', e.message);
            }
          }
        } else {
          if (job.orderId) dispatchedEmailOrderIds.add(job.orderId);
          if (job.trackingCode) dispatchedEmailOrderIds.add(job.trackingCode);
          if (order) {
            order.emailDispatched = true;
            order.emailDispatchedAt = job.completedAt;
          }
          if (serverFirestoreDb && job.orderId) {
            try {
              const reqDocRef = doc(serverFirestoreDb, 'delivery_requests', job.orderId);
              const docPayload = order
                ? { ...order, emailDispatched: true, emailDispatchedAt: job.completedAt }
                : { emailDispatched: true, emailDispatchedAt: job.completedAt };
              setDoc(reqDocRef, JSON.parse(JSON.stringify(docPayload)), { merge: true })
                .catch((e) => console.warn('[FIRESTORE UPDATE DISPATCH ERR]', e.message));
            } catch (e: any) {
              console.warn('[FIRESTORE DOC REF ERR]', e.message);
            }
          }
        }

        // Record log entry
        const logEntry: EmailLogItem = {
          id: `mail-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          timestamp: job.completedAt,
          orderId: job.orderId,
          trackingCode: job.trackingCode,
          recipients: job.recipients,
          subject: job.subject,
          status: emailStatus,
          error: errorMessage,
          summary: job.subject,
        };

        if (!Array.isArray(dbState.emailLogs)) {
          dbState.emailLogs = [];
        }
        dbState.emailLogs.unshift(logEntry);
        if (dbState.emailLogs.length > 100) {
          dbState.emailLogs = dbState.emailLogs.slice(0, 100);
        }
        saveDatabase();

      } catch (jobErr: any) {
        console.warn(`[ASYNC QUEUE EXCEPTION] Job #${job.id} failed:`, jobErr.message);
        job.error = jobErr.message;
        job.durationMs = Date.now() - startTime;

        if (job.attempts < job.maxAttempts) {
          job.status = 'pending';
          console.log(`[ASYNC QUEUE RETRY] Scheduling retry for Job #${job.id} in 2s...`);
          await new Promise((resolve) => setTimeout(resolve, 2000));
        } else {
          job.status = 'failed';
          job.completedAt = new Date().toISOString();
        }
      }
    }
  } finally {
    isQueueWorkerRunning = false;
  }
}

// Queue trigger event handler
emailQueueEvents.on('job_enqueued', () => {
  setImmediate(() => {
    processEmailQueue().catch((err) => console.error('[ASYNC QUEUE WORKER CRITICAL]', err));
  });
});

// Non-blocking Enqueue helper
function enqueueNewOrderEmail(order: any, specificRecipient?: string, isForce = false) {
  const orderId = order.id || '';
  const trackingCode = order.trackingCode || orderId || 'ANT-0000';
  const isTest = isTestOrFakeOrder(order);

  // 0. GLOBAL NEW ORDER EMAILS GUARD (Active by default for all incoming requests)
  const newOrderEmailsEnabled = dbState.smtpConfig?.newOrderEmailsEnabled !== false;
  if (!newOrderEmailsEnabled && !isForce) {
    console.log(`[EMAIL GUARD] 🚫 Yeni talep mailleri kapalı. #${trackingCode} (${orderId}) için kimseye e-posta gönderilmedi.`);
    order.emailDispatched = true;
    order.emailDispatchedAt = 'disabled_by_config';
    if (orderId) dispatchedEmailOrderIds.add(orderId);
    if (trackingCode) dispatchedEmailOrderIds.add(trackingCode);
    return {
      success: true,
      isRealDelivery: false,
      status: 'disabled',
      message: 'Yeni talep e-posta bildirimleri kapatılmıştır. Hiç kimseye e-posta gönderilmedi.',
    };
  }

  // 1. REJECT TEST OR FAKE ORDERS COMPLETELY
  if (isTest && !isForce) {
    console.log(`[EMAIL GUARD] 🚫 Skipping test/fake order #${trackingCode} (${orderId}). No email will be sent.`);
    order.emailDispatched = true;
    order.emailDispatchedAt = 'test_skipped';
    if (orderId) dispatchedEmailOrderIds.add(orderId);
    if (trackingCode) dispatchedEmailOrderIds.add(trackingCode);
    return {
      success: true,
      isRealDelivery: false,
      status: 'test_skipped',
      message: 'Test/sahte talep tespit edildi, e-posta gönderilmedi.',
    };
  }

  // 2. STALE ORDER GUARD - NEVER SEND EMAILS FOR ORDERS OLDER THAN 20 MINUTES
  // This completely eliminates "Dünkü talepler bugün geliyor"
  // For pool orders, calculate freshness from when manager approved it into pool (order.approvedAt || order.createdAt)
  const referenceTimeIso = order.approvedAt || order.createdAt;
  if (!isForce && referenceTimeIso) {
    const orderRefTimeMs = new Date(referenceTimeIso).getTime();
    if (!isNaN(orderRefTimeMs)) {
      const ageMs = Date.now() - orderRefTimeMs;
      if (ageMs > MAX_ORDER_EMAIL_AGE_MS) {
        console.log(`[EMAIL GUARD] ⏰ Stale order #${trackingCode} (${orderId}) created/approved ${Math.round(ageMs / 60000)}m ago. Skipping email dispatch.`);
        order.emailDispatched = true;
        order.emailDispatchedAt = order.emailDispatchedAt || 'stale_skipped';
        if (orderId) dispatchedEmailOrderIds.add(orderId);
        if (trackingCode) dispatchedEmailOrderIds.add(trackingCode);
        return {
          success: true,
          isRealDelivery: false,
          status: 'stale_skipped',
          message: 'Eski tarihli sipariş için e-posta gönderimi atlandı.',
        };
      }
    }
  }

  // 3. PENDING ADMIN APPROVAL GUARD:
  // Courier notifications must NEVER be sent while an order is waiting for manager approval!
  // Orders only get emailed to couriers AFTER the manager approves them into 'pending_pool'.
  if (order.status === 'pending_admin' && !isForce) {
    console.log(`[EMAIL GUARD] ⏳ Order #${trackingCode} (${orderId}) is waiting for manager approval ('pending_admin'). Skipping courier email until manager approves.`);
    return {
      success: true,
      isRealDelivery: false,
      status: 'pending_admin_approval',
      message: 'Sipariş yönetici onayı bekliyor. Kuryelere mail gönderilmedi.',
    };
  }

  // Prevent duplicate jobs for non-force real requests
  if (!isForce) {
    const alreadyDispatched =
      order.emailDispatched === true ||
      (orderId && dispatchedEmailOrderIds.has(orderId)) ||
      (trackingCode && dispatchedEmailOrderIds.has(trackingCode)) ||
      emailQueue.some(
        (j) =>
          (j.orderId === orderId || j.trackingCode === trackingCode) &&
          (j.status === 'pending' || j.status === 'processing' || j.status === 'sent')
      );

    if (alreadyDispatched) {
      console.log(`[ASYNC QUEUE DEDUP] Order ${orderId} (#${trackingCode}) already enqueued or dispatched. Skipping.`);
      return {
        success: true,
        isRealDelivery: false,
        status: 'already_sent',
        message: 'Bu sipariş için bildirim e-postası daha önce sıraya alındı veya gönderildi.',
      };
    }
  }

  // Recipient resolution with courier protection
  let recipients: string[] = [];
  if (specificRecipient && specificRecipient.includes('@')) {
    const targetClean = specificRecipient.trim().toLowerCase();
    // If it is a test/fake order, ensure couriers NEVER receive it
    if (isTest) {
      const isRegisteredCourier = (dbState.users || []).some(
        (u) => u.role === 'courier' && u.email && u.email.toLowerCase() === targetClean && targetClean !== 'kuryeantalyam@gmail.com'
      );
      if (isRegisteredCourier) {
        console.warn(`[SAFETY] Prevented sending test email to courier ${targetClean}. Diverting to admin.`);
        recipients = ['kuryeantalyam@gmail.com'];
      } else {
        recipients = [targetClean];
      }
    } else {
      recipients = [targetClean];
    }
  } else {
    recipients = getOrderNotificationRecipients(order);
  }

  const senderDist = order.sender?.district || 'Antalya';
  const senderNeighborhood = order.sender?.neighborhood ? ` (${order.sender.neighborhood})` : '';
  const senderAddr = order.sender?.addressDetail || order.sender?.address || 'Adres belirtilmedi';
  const rawSenderPhone = order.sender?.contactPhone || order.sender?.phone || 'Telefon belirtilmedi';
  const rawSenderName = order.sender?.contactName || 'Müşteri';

  const receiverDist = order.receiver?.district || 'Antalya';
  const receiverNeighborhood = order.receiver?.neighborhood ? ` (${order.receiver.neighborhood})` : '';
  const receiverAddr = order.receiver?.addressDetail || order.receiver?.address || 'Adres belirtilmedi';
  const rawReceiverPhone = order.receiver?.contactPhone || order.receiver?.phone || 'Telefon belirtilmedi';
  const rawReceiverName = order.receiver?.contactName || 'Alıcı';

  // Apply privacy masking for broadcast email (full details available only after claiming in pool)
  const maskedSenderName = maskEmailCustomerName(rawSenderName);
  const maskedSenderPhone = maskEmailPhoneNumber(rawSenderPhone);
  const maskedSenderAddr = maskEmailAddress(senderAddr);

  const maskedReceiverName = maskEmailCustomerName(rawReceiverName);
  const maskedReceiverPhone = maskEmailPhoneNumber(rawReceiverPhone);
  const maskedReceiverAddr = maskEmailAddress(receiverAddr);

  const packageName = order.packageName || order.packageType || 'Standart Paket';
  const price = Number(order.price) || 0;
  const courierEarnings = Number(order.courierEarnings) || Math.round(price * 0.85);

  let paymentMethodLabel = 'Alıcı Ödemeli (Kapıda Nakit / Havale)';
  if (order.paymentMethod === 'sender_paid' || order.paymentMethod === 'gonderici_odemeli') {
    paymentMethodLabel = 'Gönderici Ödemeli (Alırken Tahsil Edilecek)';
  } else if (order.paymentMethod === 'online_credit_card' || order.isPaid) {
    paymentMethodLabel = 'Online Ödendi (Kredi Kartı)';
  } else if (order.paymentMethod === 'card_on_delivery') {
    paymentMethodLabel = 'Kapıda Kredi Kartı';
  }

  const urgencyLabel =
    order.urgency === 'vip' ? 'VIP Acil (30-45 dk)' : order.urgency === 'express' ? 'Ekspres (45-60 dk)' : 'Standart (90-120 dk)';

  const formattedDate = new Date().toLocaleString('tr-TR', {
    timeZone: 'Europe/Istanbul',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const rawDistKm = Number(order.estimatedDistanceKm) || 0;
  const approximateDistanceText = rawDistKm > 0 
    ? `~${rawDistKm} km`
    : (senderDist === receiverDist ? '~5-8 km' : '~12-18 km');

  const subjectPrefix = isTest ? '[TEST BİLDİRİMİ / YÖNETİCİ]' : '[YENİ MÜŞTERİ TALEBİ]';
  const subject = `${subjectPrefix} #${trackingCode} | ${senderDist} ➔ ${receiverDist} (${approximateDistanceText}) | ${price} TL (${paymentMethodLabel})`;

  const textContent = `
========================================
ANTALYA ŞEHİR İÇİ MOTO KURYE - YENİ TALEP
========================================
Takip Kodu     : #${trackingCode}
Talep Zamanı   : ${formattedDate}
Durum          : Kurye Havuzunda Bekliyor
Güzergah       : ${senderDist} ➔ ${receiverDist}
Yaklaşık Mesafe: ${approximateDistanceText}
Tahmini Süre   : ${urgencyLabel}
Ücret          : ${price} TL
Kurye Hakedişi : ${courierEarnings} TL
Ödeme Türü     : ${paymentMethodLabel}
Paket          : ${packageName}

--- GÖNDERİCİ BİLGİLERİ ---
İsim       : ${maskedSenderName}
Telefon    : ${maskedSenderPhone} (Talebi kabul edince açılır)
İlçe/Mah.  : ${senderDist}${senderNeighborhood}
Açık Adres : ${maskedSenderAddr}

--- TESLİMAT (ALICI) BİLGİLERİ ---
İsim       : ${maskedReceiverName}
Telefon    : ${maskedReceiverPhone} (Talebi kabul edince açılır)
İlçe/Mah.  : ${receiverDist}${receiverNeighborhood}
Açık Adres : ${maskedReceiverAddr}

--- KURYE NOTU ---
${order.noteForCourier ? order.noteForCourier : 'Özel bir not belirtilmedi.'}

Kurye Havuzu : https://www.antalyateslimat.com/#pakettalebi
Takip Sayfası: https://www.antalyateslimat.com/#tracker
========================================
${isTest ? 'NOT: Bu e-posta yalnızca yönetici kutusuna test olarak gönderilmiştir. Kuryelere bildirim iletilmez.' : ''}
`.trim();

  const htmlContent = `
<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${subject}</title>
</head>
<body style="margin: 0; padding: 16px; background-color: #03140e; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff;">
  <div style="max-width: 600px; margin: 0 auto; background: #022017; border: 1px solid #059669; border-radius: 18px; overflow: hidden; box-shadow: 0 10px 25px rgba(0,0,0,0.5);">
    
    <!-- Header -->
    <div style="background: linear-gradient(135deg, #047857 0%, #065f46 100%); padding: 20px 24px; text-align: left;">
      <div style="display: flex; align-items: center; justify-content: space-between;">
        <span style="font-size: 11px; font-weight: 800; letter-spacing: 1px; text-transform: uppercase; background: rgba(0,0,0,0.25); color: #a7f3d0; padding: 4px 10px; border-radius: 8px;">
          ${isTest ? '🧪 TEST / DOĞRULAMA' : '⚡ YENİ MÜŞTERİ TALEBİ'}
        </span>
        <span style="color: #d1fae5; font-size: 12px;">${formattedDate}</span>
      </div>
      <h1 style="margin: 12px 0 4px 0; font-size: 24px; font-weight: 900; color: #ffffff;">
        Takip No: #${trackingCode}
      </h1>
      <p style="margin: 0; font-size: 14px; color: #ecfdf5; font-weight: 600;">
        ${senderDist} ➔ ${receiverDist} | <span style="color: #6ee7b7; font-weight: 700;">📍 Yaklaşık: ${approximateDistanceText}</span> | <span style="color: #fde047; font-weight: 800;">${price} TL</span>
      </p>
    </div>

    <!-- Summary Badges -->
    <div style="padding: 16px 24px; background: #021a13; border-bottom: 1px solid rgba(16,185,129,0.2); display: flex; flex-wrap: wrap; gap: 8px;">
      <div style="background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.4); border-radius: 8px; padding: 8px 12px; margin: 4px;">
        <div style="font-size: 10px; color: #6ee7b7; font-weight: 700; text-transform: uppercase;">Yaklaşık Mesafe</div>
        <div style="font-size: 13px; color: #ffffff; font-weight: 700;">${approximateDistanceText}</div>
      </div>
      <div style="background: rgba(16,185,129,0.15); border: 1px solid rgba(16,185,129,0.4); border-radius: 8px; padding: 8px 12px; margin: 4px;">
        <div style="font-size: 10px; color: #6ee7b7; font-weight: 700; text-transform: uppercase;">Ödeme Türü</div>
        <div style="font-size: 13px; color: #ffffff; font-weight: 700;">${paymentMethodLabel}</div>
      </div>
      <div style="background: rgba(245,158,11,0.15); border: 1px solid rgba(245,158,11,0.4); border-radius: 8px; padding: 8px 12px; margin: 4px;">
        <div style="font-size: 10px; color: #fcd34d; font-weight: 700; text-transform: uppercase;">Öncelik</div>
        <div style="font-size: 13px; color: #ffffff; font-weight: 700;">${urgencyLabel}</div>
      </div>
      <div style="background: rgba(59,130,246,0.15); border: 1px solid rgba(59,130,246,0.4); border-radius: 8px; padding: 8px 12px; margin: 4px;">
        <div style="font-size: 10px; color: #93c5fd; font-weight: 700; text-transform: uppercase;">Paket</div>
        <div style="font-size: 13px; color: #ffffff; font-weight: 700;">${packageName}</div>
      </div>
    </div>

    <!-- Details Body -->
    <div style="padding: 24px;">

      <!-- Sender Card -->
      <div style="background: #032d20; border: 1px solid rgba(16,185,129,0.3); border-radius: 12px; padding: 16px; margin-bottom: 16px;">
        <div style="color: #34d399; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
          📍 ALINACAK YER (GÖNDERİCİ)
        </div>
        <div style="font-size: 16px; font-weight: 800; color: #ffffff; margin-bottom: 4px;">
          ${maskedSenderName}
        </div>
        <div style="font-size: 13px; color: #6ee7b7; font-weight: 700; margin-bottom: 8px;">
          📞 ${maskedSenderPhone} <span style="font-size: 11px; color: #a7f3d0; font-weight: normal;">(Talebi kabul edince açılır)</span>
        </div>
        <div style="font-size: 13px; color: #a7f3d0; line-height: 1.4;">
          <strong style="color: #ffffff;">${senderDist}${senderNeighborhood}</strong><br>
          <span style="color: #6ee7b7;">${maskedSenderAddr}</span>
        </div>
      </div>

      <!-- Receiver Card -->
      <div style="background: #032d20; border: 1px solid rgba(16,185,129,0.3); border-radius: 12px; padding: 16px; margin-bottom: 16px;">
        <div style="color: #f59e0b; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; margin-bottom: 8px;">
          🎯 TESLİMAT YERİ (ALICI)
        </div>
        <div style="font-size: 16px; font-weight: 800; color: #ffffff; margin-bottom: 4px;">
          ${maskedReceiverName}
        </div>
        <div style="font-size: 13px; color: #fcd34d; font-weight: 700; margin-bottom: 8px;">
          📞 ${maskedReceiverPhone} <span style="font-size: 11px; color: #fde68a; font-weight: normal;">(Talebi kabul edince açılır)</span>
        </div>
        <div style="font-size: 13px; color: #a7f3d0; line-height: 1.4;">
          <strong style="color: #ffffff;">${receiverDist}${receiverNeighborhood}</strong><br>
          <span style="color: #fcd34d;">${maskedReceiverAddr}</span>
        </div>
      </div>

      <!-- Customer Note -->
      ${
        order.noteForCourier
          ? `
      <div style="background: rgba(245,158,11,0.1); border: 1px dashed rgba(245,158,11,0.5); border-radius: 10px; padding: 12px; margin-bottom: 20px;">
        <div style="color: #fcd34d; font-size: 11px; font-weight: 800; margin-bottom: 4px;">💬 MÜŞTERİ NOTU:</div>
        <div style="color: #ffffff; font-size: 13px; font-style: italic;">"${order.noteForCourier}"</div>
      </div>
      `
          : ''
      }

      <!-- Action Button -->
      <div style="text-align: center; margin-top: 24px;">
        <a href="https://www.antalyateslimat.com/#pakettalebi" style="display: inline-block; background: #059669; color: #ffffff; font-weight: 800; font-size: 15px; padding: 14px 28px; border-radius: 12px; text-decoration: none; box-shadow: 0 4px 14px rgba(5,150,105,0.45);">
          🛵 Kurye Havuzunda Gör & Talebi Kabul Et
        </a>
      </div>

    </div>

    <!-- Footer -->
    <div style="background: #01150f; padding: 14px 24px; text-align: center; border-top: 1px solid rgba(16,185,129,0.2); font-size: 11px; color: #6ee7b7;">
      Antalya Şehir İçi Moto Kurye & Teslimat Ağı 7/24 • Bu e-posta sipariş yönetim bildirim sistemi tarafından otomatik oluşturulmuştur.
    </div>

  </div>
</body>
</html>
`.trim();

  const job: EmailJob = {
    id: `job-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    orderId,
    trackingCode,
    isTest,
    recipients,
    subject,
    textContent,
    htmlContent,
    status: 'pending',
    attempts: 0,
    maxAttempts: 3,
    createdAt: new Date().toISOString(),
  };

  emailQueue.unshift(job);
  if (emailQueue.length > 200) {
    emailQueue.splice(200);
  }

  // Trigger worker asynchronously
  emailQueueEvents.emit('job_enqueued');

  return {
    success: true,
    jobId: job.id,
    status: 'queued',
    recipients,
    message: 'E-posta bildirim görevi asenkron kuyruğa alındı ve anında iletiliyor.',
  };
}

// Admin-only notification for pending_admin (voice/guest) orders so manager is alerted immediately
// without notifying couriers until approval!
function enqueueAdminPendingOrderEmail(order: any, isForce = false) {
  const orderId = order.id || '';
  const trackingCode = order.trackingCode || orderId || 'ANT-0000';
  const isTest = isTestOrFakeOrder(order);

  const newOrderEmailsEnabled = dbState.smtpConfig?.newOrderEmailsEnabled !== false;
  if (!newOrderEmailsEnabled && !isForce) {
    return { success: true, status: 'disabled', message: 'Yeni talep e-posta bildirimleri kapalı.' };
  }

  if (isTest && !isForce) {
    return { success: true, status: 'test_skipped', message: 'Test siparişi atlandı.' };
  }

  if (!isForce) {
    const alreadySentAdmin =
      order.adminEmailDispatched === true ||
      (orderId && dispatchedAdminEmailOrderIds.has(orderId)) ||
      (trackingCode && dispatchedAdminEmailOrderIds.has(trackingCode)) ||
      emailQueue.some(
        (j) =>
          j.isAdminOnlyPending &&
          (j.orderId === orderId || j.trackingCode === trackingCode) &&
          (j.status === 'pending' || j.status === 'processing' || j.status === 'sent')
      );
    if (alreadySentAdmin) {
      return { success: true, status: 'already_sent_admin', message: 'Yönetici uyarısı daha önce gönderildi.' };
    }
  }

  const adminEmail = (dbState.smtpConfig?.user || 'kuryeantalyam@gmail.com').trim().toLowerCase();
  const recipients = Array.from(new Set(['kuryeantalyam@gmail.com', adminEmail].filter((e) => e.includes('@'))));
  const senderDist = order.sender?.district || 'Antalya';
  const receiverDist = order.receiver?.district || 'Antalya';
  const price = Number(order.price) || 200;
  const sourceTag = order.isVoiceOrder ? 'Sesli Asistan' : 'Misafir Müşteri';
  const subject = `[ONAY BEKLEYEN YENİ TALEP] #${trackingCode} | ${senderDist} ➔ ${receiverDist} | ${price} TL (${sourceTag})`;

  const textContent = [
    `ANTALYA TESLİMAT - ONAY BEKLEYEN YENİ SİPARİŞ (${sourceTag})`,
    `Takip Kodu : #${trackingCode}`,
    `Güzergah   : ${senderDist} -> ${receiverDist}`,
    `Ücret      : ${price} TL`,
    `Gönderici  : ${order.sender?.contactName || 'Müşteri'} (${order.sender?.contactPhone || '-'})`,
    `Alış Adres : ${order.sender?.addressDetail || order.sender?.address || '-'}`,
    `Alıcı      : ${order.receiver?.contactName || 'Alıcı'} (${order.receiver?.contactPhone || '-'})`,
    `Teslimat   : ${order.receiver?.addressDetail || order.receiver?.address || '-'}`,
    order.noteForCourier ? `Not        : ${order.noteForCourier}` : '',
    'Onaylamak için: https://antalyateslimat.com/yonetim',
  ]
    .filter(Boolean)
    .join('\n');

  const htmlContent = `<!DOCTYPE html><html lang="tr"><body style="margin:0;padding:16px;background:#03140e;font-family:Arial,sans-serif;color:#fff;">
    <div style="max-width:600px;margin:0 auto;background:#022017;border:1px solid #f59e0b;border-radius:16px;overflow:hidden;">
      <div style="background:linear-gradient(135deg,#b45309,#92400e);padding:18px 22px;">
        <div style="font-size:11px;font-weight:800;color:#fde68a;text-transform:uppercase;">⏳ ONAY BEKLEYEN YENİ TALEP (${sourceTag})</div>
        <h1 style="margin:8px 0 4px;font-size:22px;color:#fff;">Takip No: #${trackingCode}</h1>
        <p style="margin:0;font-size:13px;color:#fef3c7;">${senderDist} ➔ ${receiverDist} | <strong>${price} TL</strong></p>
      </div>
      <div style="padding:20px 22px;font-size:13px;line-height:1.5;color:#d1fae5;">
        <p><strong>Gönderici:</strong> ${order.sender?.contactName || 'Müşteri'} (${order.sender?.contactPhone || '-'})<br>${order.sender?.addressDetail || order.sender?.address || '-'}</p>
        <p><strong>Alıcı:</strong> ${order.receiver?.contactName || 'Alıcı'} (${order.receiver?.contactPhone || '-'})<br>${order.receiver?.addressDetail || order.receiver?.address || '-'}</p>
        ${order.noteForCourier ? `<p><strong>Not:</strong> ${order.noteForCourier}</p>` : ''}
        <div style="text-align:center;margin-top:20px;">
          <a href="https://antalyateslimat.com/yonetim" style="display:inline-block;background:#f59e0b;color:#0f172a;font-weight:800;font-size:14px;padding:12px 24px;border-radius:10px;text-decoration:none;">Talebi İncele & Kurye Havuzuna Onayla</a>
        </div>
      </div>
    </div>
  </body></html>`;

  const job: EmailJob = {
    id: `job-admin-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    orderId,
    trackingCode,
    isTest: true, // Prevents BCC broadcast; sends ONLY to admin primary recipient
    isAdminOnlyPending: true,
    recipients,
    subject,
    textContent,
    htmlContent,
    status: 'pending',
    attempts: 0,
    maxAttempts: 3,
    createdAt: new Date().toISOString(),
  };

  emailQueue.unshift(job);
  if (emailQueue.length > 200) emailQueue.splice(200);
  emailQueueEvents.emit('job_enqueued');

  return {
    success: true,
    jobId: job.id,
    status: 'queued_admin_pending',
    recipients,
    message: 'Onay bekleyen talep yönetici e-posta adresine iletilmek üzere sıraya alındı.',
  };
}

// ==========================================
// DIRECT FIRESTORE REAL-TIME SYNCHRONIZATION
// ==========================================

async function syncUsersFromFirestoreSnapshot(snapshotDocs: any[]) {
  let updatedCount = 0;
  snapshotDocs.forEach((docSnap) => {
    const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
    const docId = docSnap.id || data.id;
    if (!data || !docId) return;

    const u = { ...data, id: docId };
    const emailLower = (u.email || '').trim().toLowerCase();

    const existingIdx = dbState.users.findIndex(
      (x) => x.id === docId || (emailLower && x.email && x.email.trim().toLowerCase() === emailLower)
    );

    if (existingIdx >= 0) {
      dbState.users[existingIdx] = { ...dbState.users[existingIdx], ...u };
    } else {
      dbState.users.push(u);
      updatedCount++;
    }

    if (u.role === 'courier') {
      const cIdx = dbState.couriers.findIndex(
        (c) => c.id === docId || (emailLower && c.email && c.email.trim().toLowerCase() === emailLower)
      );
      const courierInfo = {
        id: u.id,
        name: u.name,
        phone: u.phone,
        email: u.email,
        district: u.district || 'Muratpaşa',
        rating: u.rating || 5.0,
        totalDeliveries: u.totalDeliveries || u.totalOrders || 0,
        currentLat: u.currentLat || 36.8860,
        currentLng: u.currentLng || 30.7065,
        isOnline: u.isOnline !== false,
      };
      if (cIdx >= 0) {
        dbState.couriers[cIdx] = { ...dbState.couriers[cIdx], ...courierInfo };
      } else {
        dbState.couriers.push(courierInfo);
      }
    }
  });

  if (updatedCount > 0) {
    saveDatabase();
  }
  console.log(`[FIRESTORE USERS SYNC] Synced Firestore users (${snapshotDocs.length} accounts). Active courier recipients: ${getRegisteredCourierEmails().join(', ')}`);
}

function initFirestoreSync() {
  if (!serverFirestoreDb) {
    console.warn('[FIRESTORE SYNC] Firestore DB not available on server, skipping real-time cloud sync.');
    return;
  }

  // 1. Synchronize Users Collection (Immediate Fetch + Real-time onSnapshot)
  try {
    const usersColRef = collection(serverFirestoreDb, 'users');
    
    // Immediate one-time hydration
    getDocs(usersColRef)
      .then((snap) => {
        if (snap && snap.docs.length > 0) {
          syncUsersFromFirestoreSnapshot(snap.docs);
        }
      })
      .catch((err) => console.warn('[FIRESTORE USERS GET ERR]', err.message));

    // Real-time listener for users
    onSnapshot(
      usersColRef,
      (snapshot) => {
        syncUsersFromFirestoreSnapshot(snapshot.docs);
      },
      (err) => {
        console.warn('[FIRESTORE USERS LISTENER ERR]', err.message);
      }
    );
  } catch (err: any) {
    console.warn('[FIRESTORE USERS SYNC INIT FAIL]', err.message);
  }

  // 2. Synchronize Delivery Requests Collection (Real-time onSnapshot)
  try {
    const colRef = collection(serverFirestoreDb, 'delivery_requests');
    onSnapshot(
      colRef,
      (snapshot) => {
        let newOrUpdatedCount = 0;
        snapshot.docChanges().forEach((change) => {
          const data: any = change.doc.data();
          if (!data || !data.id || String(data.id).startsWith('req-sample-')) return;

          const docId = change.doc.id || data.id;
          const trackingCode = data.trackingCode || 'ANT-0000';
          const fullOrder = { ...data, id: docId };

          // Upsert into local server database
          const existingIdx = dbState.requests.findIndex(
            (r) => r.id === docId || (r.trackingCode && r.trackingCode === trackingCode)
          );
          let previousStatus: string | undefined = undefined;
          let wasEmailDispatched = false;
          let wasAdminEmailDispatched = false;

          if (existingIdx >= 0) {
            const currentReq = dbState.requests[existingIdx];
            previousStatus = currentReq.status;
            wasEmailDispatched = Boolean(currentReq.emailDispatched);
            wasAdminEmailDispatched = Boolean(currentReq.adminEmailDispatched);
            dbState.requests[existingIdx] = { ...currentReq, ...fullOrder };
          } else {
            dbState.requests.unshift(fullOrder);
            newOrUpdatedCount++;
          }

          // Check if email needs to be dispatched:
          // - pending_admin: notify ONLY admin (kuryeantalyam@gmail.com) so they can approve
          // - pending_pool: notify admin + ALL registered couriers
          const isTest = isTestOrFakeOrder(fullOrder);
          const isOrderEmailsActive = dbState.smtpConfig?.newOrderEmailsEnabled !== false;
          const isApprovedPool = fullOrder.status === 'pending_pool';
          const isPendingAdmin = fullOrder.status === 'pending_admin';

          const approvedAtMs = fullOrder.approvedAt ? new Date(fullOrder.approvedAt).getTime() : 0;
          const createdAtMs = fullOrder.createdAt ? new Date(fullOrder.createdAt).getTime() : 0;
          const referenceMs = Math.max(approvedAtMs, createdAtMs);
          const isRecent = referenceMs > 0 && (Date.now() - referenceMs) <= (4 * 60 * 60 * 1000);

          if (
            isPendingAdmin &&
            !isTest &&
            isOrderEmailsActive &&
            isRecent &&
            !fullOrder.adminEmailDispatched &&
            !wasAdminEmailDispatched
          ) {
            console.log(`[FIRESTORE SYNC] ⏳ New pending_admin order #${trackingCode} (${docId}) detected! Alerting admin email...`);
            enqueueAdminPendingOrderEmail(fullOrder, false);
          }

          const isManagerApprovalTransition = previousStatus === 'pending_admin' && isApprovedPool;
          const isNewDirectPoolOrder =
            !previousStatus &&
            isApprovedPool &&
            isRecent &&
            !fullOrder.emailDispatched &&
            !wasEmailDispatched;
          const isForceEmail = fullOrder.forceDispatchEmail === true;

          const needsEmail =
            isApprovedPool &&
            !isTest &&
            isOrderEmailsActive &&
            (isForceEmail ||
              isManagerApprovalTransition ||
              isNewDirectPoolOrder ||
              (isRecent && !fullOrder.emailDispatched && !wasEmailDispatched));

          if (needsEmail) {
            const shouldForceDispatch = isForceEmail || isManagerApprovalTransition;
            if (shouldForceDispatch) {
              console.log(`[FIRESTORE SYNC] 🎯 Manager APPROVED/FORCED order #${trackingCode} (${docId})! Triggering courier email queue...`);
              dispatchedEmailOrderIds.delete(docId);
              dispatchedEmailOrderIds.delete(trackingCode);
              if (existingIdx >= 0) {
                dbState.requests[existingIdx].emailDispatched = false;
              }
              fullOrder.emailDispatched = false;
            } else {
              console.log(`[FIRESTORE SYNC] 🚀 New registered customer pool order #${trackingCode} (${docId}) detected! Triggering courier email queue...`);
            }

            enqueueNewOrderEmail(fullOrder, undefined, shouldForceDispatch);

            // Clean up force flag in Firestore if present
            if (isForceEmail && serverFirestoreDb) {
              const reqRef = doc(serverFirestoreDb, 'delivery_requests', docId);
              setDoc(reqRef, { forceDispatchEmail: false }, { merge: true }).catch(() => {});
            }
          }
        });

        saveDatabase();
        if (newOrUpdatedCount > 0) {
          console.log(`[FIRESTORE SYNC] Real-time synced ${newOrUpdatedCount} new orders from Cloud Firestore.`);
        }
      },
      (err) => {
        console.warn('[FIRESTORE SYNC ERROR]', err.message);
      }
    );
  } catch (err: any) {
    console.warn('[FIRESTORE SYNC INIT FAIL]', err.message);
  }

  // 3. Synchronize Site Visitor Counter (settings/site_counter)
  try {
    const counterDocRef = doc(serverFirestoreDb, 'settings', 'site_counter');
    onSnapshot(
      counterDocRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const cloudData: any = docSnap.data();
          if (cloudData && typeof cloudData.totalVisits === 'number') {
            if (!dbState.visitorStats) {
              dbState.visitorStats = { ...DEFAULT_VISITOR_STATS };
            }
            const cloudTotal = Number(cloudData.totalVisits) || 0;
            const currentTotal = dbState.visitorStats.totalVisits || 0;
            // Always keep the higher number so counts never decrease across reboots/instances
            if (cloudTotal > currentTotal) {
              dbState.visitorStats.totalVisits = cloudTotal;
              dbState.visitorStats.uniqueVisitors = Math.max(dbState.visitorStats.uniqueVisitors || 0, Number(cloudData.uniqueVisitors) || 0);
              if (cloudData.todayVisits && (!dbState.visitorStats.todayVisits || Number(cloudData.todayVisits) > dbState.visitorStats.todayVisits)) {
                dbState.visitorStats.todayVisits = Number(cloudData.todayVisits);
              }
              if (cloudData.lastVisitAt) {
                dbState.visitorStats.lastVisitAt = cloudData.lastVisitAt;
              }
              saveDatabase();
              console.log(`[FIRESTORE COUNTER SYNC] Site counter synced with Cloud Firestore: Total=${cloudTotal}`);
            }
          }
        }
      },
      (err) => {
        console.warn('[FIRESTORE COUNTER SYNC ERROR]', err.message);
      }
    );
  } catch (err: any) {
    console.warn('[FIRESTORE COUNTER SYNC INIT FAIL]', err.message);
  }

  // 4. Synchronize Password Reset Requests Collection (Real-time onSnapshot)
  try {
    const pwdReqColRef = collection(serverFirestoreDb, 'password_reset_requests');
    onSnapshot(
      pwdReqColRef,
      (snapshot) => {
        snapshot.docChanges().forEach(async (change) => {
          if (change.type === 'added' || change.type === 'modified') {
            const data: any = change.doc.data();
            if (data && data.status === 'pending') {
              console.log(`[FIRESTORE PWD RESET] 🔑 New password reset request detected: ${data.emailOrIdentifier} (${change.doc.id})`);
              const docRef = doc(serverFirestoreDb, 'password_reset_requests', change.doc.id);
              try {
                // Mark as processing
                await setDoc(docRef, { status: 'processing' }, { merge: true });
                const result = await processPasswordResetRequest({
                  emailOrIdentifier: data.emailOrIdentifier,
                  role: data.role,
                  userHint: data.userHint,
                });
                await setDoc(docRef, {
                  status: result.success ? 'completed' : 'failed',
                  error: result.error || null,
                  message: result.message || null,
                  email: result.email || null,
                  refCode: result.refCode || null,
                  isSelfSent: result.isSelfSent || false,
                  processedAt: new Date().toISOString(),
                }, { merge: true });
                console.log(`[FIRESTORE PWD RESET] Request ${change.doc.id} processed: ${result.success ? 'SUCCESS' : 'FAILED - ' + result.error}`);
              } catch (procErr: any) {
                console.error('[FIRESTORE PWD RESET PROC ERROR]', procErr);
                await setDoc(docRef, {
                  status: 'failed',
                  error: procErr?.message || 'İşlem sırasında hata meydana geldi.',
                  processedAt: new Date().toISOString(),
                }, { merge: true });
              }
            }
          }
        });
      },
      (err) => {
        console.warn('[FIRESTORE PWD RESET LISTENER ERROR]', err.message);
      }
    );
  } catch (err: any) {
    console.warn('[FIRESTORE PWD RESET INIT FAIL]', err.message);
  }

  // 5. Synchronize Email Dispatch Queue (Real-time onSnapshot from email_queue collection)
  try {
    const emailQueueColRef = collection(serverFirestoreDb, 'email_queue');
    onSnapshot(
      emailQueueColRef,
      (snapshot) => {
        snapshot.docChanges().forEach(async (change) => {
          if (change.type === 'added' || change.type === 'modified') {
            const data: any = change.doc.data();
            if (data && data.status === 'pending' && (data.orderId || data.trackingCode)) {
              console.log(`[FIRESTORE EMAIL QUEUE] 📨 New email job detected: #${data.trackingCode} (${data.orderId})`);
              const docRef = doc(serverFirestoreDb, 'email_queue', change.doc.id);
              try {
                await setDoc(docRef, { status: 'processing', startedAt: new Date().toISOString() }, { merge: true });

                const targetCode = data.trackingCode ? String(data.trackingCode).trim() : '';
                const targetId = data.orderId ? String(data.orderId).trim() : '';
                const cleanDigits = targetCode ? targetCode.replace(/\D/g, '') : '';

                let order = dbState.requests.find(
                  (r) =>
                    (targetId && r.id === targetId) ||
                    (targetCode && r.trackingCode && r.trackingCode.toUpperCase() === targetCode.toUpperCase()) ||
                    (cleanDigits && r.trackingCode && r.trackingCode.replace(/\D/g, '') === cleanDigits)
                );

                if (!order && serverFirestoreDb && targetId) {
                  try {
                    const docSnap = await getDoc(doc(serverFirestoreDb, 'delivery_requests', targetId));
                    if (docSnap.exists()) {
                      order = { ...docSnap.data(), id: docSnap.id } as any;
                      if (order) dbState.requests.unshift(order);
                    }
                  } catch {}
                }

                if (order) {
                  dispatchedEmailOrderIds.delete(order.id);
                  if (order.trackingCode) dispatchedEmailOrderIds.delete(order.trackingCode);
                  order.emailDispatched = false;
                  order.status = 'pending_pool';
                  order.approvedAt = order.approvedAt || new Date().toISOString();

                  const queueRes = enqueueNewOrderEmail(order, data.targetEmail, true);
                  await setDoc(
                    docRef,
                    {
                      status: 'completed',
                      completedAt: new Date().toISOString(),
                      queueResult: queueRes,
                    },
                    { merge: true }
                  );
                  console.log(`[FIRESTORE EMAIL QUEUE] ✅ Successfully processed mail dispatch for #${order.trackingCode} (${order.id})`);
                } else {
                  await setDoc(docRef, { status: 'failed', error: 'Sipariş bulunamadı', failedAt: new Date().toISOString() }, { merge: true });
                }
              } catch (qErr: any) {
                console.warn('[FIRESTORE EMAIL QUEUE ERR]', qErr.message);
                await setDoc(docRef, { status: 'failed', error: qErr.message, failedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
              }
            }
          }
        });
      },
      (err) => {
        console.warn('[FIRESTORE EMAIL QUEUE LISTENER ERR]', err.message);
      }
    );
  } catch (err: any) {
    console.warn('[FIRESTORE EMAIL QUEUE INIT FAIL]', err.message);
  }
}

// Initial Firestore connection trigger
initFirestoreSync();

// Periodic background sweep every 10 seconds for unsent fresh real customer orders
setInterval(() => {
  if (Array.isArray(dbState.requests)) {
    const now = Date.now();
    dbState.requests.forEach((r) => {
      if (!r || !r.id || isTestOrFakeOrder(r)) return;

      // DO NOT touch orders in pending_admin! They are awaiting manager review!
      if (r.status === 'pending_admin') return;

      const orderAgeRef = r.approvedAt || r.createdAt;
      const orderAgeMs = orderAgeRef ? (now - new Date(orderAgeRef).getTime()) : Infinity;

      // Only mark stale if it's pending_pool and older than 30 minutes
      if (orderAgeMs > MAX_ORDER_EMAIL_AGE_MS) {
        if (!r.emailDispatched && r.status === 'pending_pool') {
          r.emailDispatched = true;
          r.emailDispatchedAt = r.emailDispatchedAt || 'stale_skipped';
          if (r.id) dispatchedEmailOrderIds.add(r.id);
          if (r.trackingCode) dispatchedEmailOrderIds.add(r.trackingCode);
        }
        return;
      }

      const isOrderEmailsActive = dbState.smtpConfig?.newOrderEmailsEnabled !== false;
      if (!isOrderEmailsActive) return;

      const isApprovedPool = r.status === 'pending_pool';
      const isUnsent = isApprovedPool && !r.emailDispatched && !dispatchedEmailOrderIds.has(r.id) && (!r.trackingCode || !dispatchedEmailOrderIds.has(r.trackingCode));
      if (isUnsent) {
        console.log(`[AUTO SWEEP] 🚀 Auto-dispatching approved pool order #${r.trackingCode} (${r.id})...`);
        dispatchedEmailOrderIds.delete(r.id);
        if (r.trackingCode) dispatchedEmailOrderIds.delete(r.trackingCode);
        enqueueNewOrderEmail(r, undefined, true);
      }
    });
  }
}, 10000);

// ==========================================
// SEO & ROBOTS CRAWLER ROUTES
// ==========================================

app.get('/robots.txt', (req, res) => {
  res.type('text/plain');
  res.send(`# robots.txt for Antalya Teslimat 7/24
User-agent: *
Allow: /
Disallow: /api/

User-agent: Googlebot
Allow: /

Sitemap: https://www.antalyateslimat.com/sitemap.xml
`);
});

app.get('/sitemap.xml', (req, res) => {
  res.type('application/xml');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>https://www.antalyateslimat.com/</loc>
    <lastmod>${new Date().toISOString().split('T')[0]}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
    <image:image>
      <image:loc>https://www.antalyateslimat.com/app-logo.png</image:loc>
      <image:title>Antalya Paket Gönder &amp; Kurye Çağır</image:title>
      <image:caption>Antalya 7/24 Şehir İçi Acil Moto Kurye ve Paket Gönderim Servisi</image:caption>
    </image:image>
  </url>
</urlset>`);
});

// ==========================================
// REST API ENDPOINTS
// ==========================================

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', time: new Date().toISOString(), requestsCount: dbState.requests.length });
});

// Full Sync (Used by all clients for real-time polling across any device)
app.get('/api/sync', (req, res) => {
  const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
  const recentList = dbState.visitorStats?.recentVisitors || [];
  const activeNow = recentList.filter((v) => new Date(v.timestamp).getTime() >= tenMinutesAgo).length;

  res.json({
    success: true,
    requests: dbState.requests,
    users: dbState.users,
    couriers: dbState.couriers,
    visitorStats: dbState.visitorStats ? {
      totalVisits: dbState.visitorStats.totalVisits || 0,
      uniqueVisitors: dbState.visitorStats.uniqueVisitors || 0,
      todayVisits: dbState.visitorStats.todayVisits || 0,
      todayDate: dbState.visitorStats.todayDate,
      lastVisitAt: dbState.visitorStats.lastVisitAt,
      activeNow: Math.max(1, activeNow),
      recentVisitors: recentList.slice(0, 30),
    } : undefined,
    updatedAt: dbState.updatedAt,
  });
});

// Asynchronous Email Queue status endpoint
app.get('/api/email-queue', (req, res) => {
  const pendingCount = emailQueue.filter((j) => j.status === 'pending').length;
  const processingCount = emailQueue.filter((j) => j.status === 'processing').length;
  const sentCount = emailQueue.filter((j) => j.status === 'sent').length;
  const failedCount = emailQueue.filter((j) => j.status === 'failed').length;

  res.json({
    success: true,
    queueSummary: {
      total: emailQueue.length,
      pending: pendingCount,
      processing: processingCount,
      sent: sentCount,
      failed: failedCount,
      isWorkerActive: isQueueWorkerRunning,
    },
    recentJobs: emailQueue.slice(0, 30),
  });
});

// List all requests
app.get('/api/requests', (req, res) => {
  res.json(dbState.requests || []);
});

// In-memory geocode and distance caches
const geocodeCache = new Map<string, { lat: number; lng: number }>();
const routeDistanceCache = new Map<string, { distanceKm: number; durationMins: number }>();

const ANTALYA_DISTRICT_CENTERS: Record<string, { lat: number; lng: number }> = {
  'Muratpaşa': { lat: 36.8860, lng: 30.7065 },
  'Konyaaltı': { lat: 36.8732, lng: 30.6384 },
  'Kepez': { lat: 36.9250, lng: 30.6870 },
  'Lara (Muratpaşa)': { lat: 36.8520, lng: 30.7650 },
  'Lara': { lat: 36.8520, lng: 30.7650 },
};

function calculateHaversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

async function resolveAntalyaCoords(
  address: string,
  district: string,
  fallbackCoords?: { lat?: number; lng?: number }
): Promise<{ lat: number; lng: number }> {
  if (
    fallbackCoords &&
    typeof fallbackCoords.lat === 'number' &&
    typeof fallbackCoords.lng === 'number' &&
    fallbackCoords.lat > 35 &&
    fallbackCoords.lat < 38
  ) {
    return { lat: fallbackCoords.lat, lng: fallbackCoords.lng };
  }

  const cleanAddr = (address || '').trim();
  const cleanDist = (district || '').trim();
  const cacheKey = `${cleanAddr.toLowerCase()}_${cleanDist.toLowerCase()}`;
  if (geocodeCache.has(cacheKey)) {
    return geocodeCache.get(cacheKey)!;
  }

  const queries: string[] = [];
  if (cleanAddr) {
    queries.push(`${cleanAddr}, ${cleanDist}, Antalya`);
    const firstWord = cleanAddr.split(/[,;\s]/)[0];
    if (firstWord && firstWord.length > 3) {
      queries.push(`${firstWord}, ${cleanDist}, Antalya`);
    }
  }
  if (cleanDist) {
    queries.push(`${cleanDist}, Antalya`);
  }

  for (const q of queries) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(q)}&countrycodes=tr&limit=1`,
        {
          headers: { 'User-Agent': 'AntalyaKuryeTeslimat/1.0 (kuryeantalyam@gmail.com)' },
          signal: AbortSignal.timeout(3000),
        }
      );
      if (res.ok) {
        const data: any = await res.json();
        if (Array.isArray(data) && data.length > 0 && data[0].lat && data[0].lon) {
          const pos = { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
          geocodeCache.set(cacheKey, pos);
          return pos;
        }
      }
    } catch {}
  }

  const center = ANTALYA_DISTRICT_CENTERS[cleanDist] || ANTALYA_DISTRICT_CENTERS['Muratpaşa'];
  geocodeCache.set(cacheKey, center);
  return center;
}

// Real-time Road Distance Measurement Endpoint
app.post('/api/distance/measure', async (req, res) => {
  try {
    const { pickupAddress, pickupDistrict, destAddress, destDistrict, pickupCoords, destCoords } = req.body;

    const p1 = await resolveAntalyaCoords(pickupAddress, pickupDistrict, pickupCoords);
    const p2 = await resolveAntalyaCoords(destAddress, destDistrict, destCoords);

    const cacheKey = `${p1.lat.toFixed(4)},${p1.lng.toFixed(4)}_${p2.lat.toFixed(4)},${p2.lng.toFixed(4)}`;
    if (routeDistanceCache.has(cacheKey)) {
      const cached = routeDistanceCache.get(cacheKey)!;
      res.json({ success: true, ...cached, pickupCoords: p1, destCoords: p2, source: 'cached' });
      return;
    }

    let distanceKm = 0;
    let durationMins = 0;
    let source = 'osrm';

    try {
      const osrmRes = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${p1.lng},${p1.lat};${p2.lng},${p2.lat}?overview=false`,
        { signal: AbortSignal.timeout(3000) }
      );
      if (osrmRes.ok) {
        const data: any = await osrmRes.json();
        if (data?.routes?.[0]?.distance) {
          const meters = Number(data.routes[0].distance);
          const seconds = Number(data.routes[0].duration);
          distanceKm = Math.round((meters / 1000) * 10) / 10;
          durationMins = Math.max(15, Math.round(seconds / 60));
        }
      }
    } catch {}

    if (!distanceKm || distanceKm <= 0) {
      source = 'haversine_road_grid';
      const straight = calculateHaversineKm(p1.lat, p1.lng, p2.lat, p2.lng);
      distanceKm = Math.max(2.0, Math.round(straight * 1.32 * 10) / 10);
      durationMins = Math.max(15, Math.round(9 + distanceKm * 1.5));
    }

    const payload = { distanceKm, durationMins, pickupCoords: p1, destCoords: p2 };
    routeDistanceCache.set(cacheKey, { distanceKm, durationMins });

    res.json({ success: true, ...payload, source });
  } catch (err: any) {
    res.status(500).json({ error: 'Mesafe hesaplanamadı', message: err?.message });
  }
});

// Create new customer delivery request - Non-blocking asynchronous queue push
app.post('/api/requests', (req, res) => {
  try {
    const newRequest = req.body;
    if (!newRequest || !newRequest.id || !newRequest.sender || !newRequest.receiver) {
      res.status(400).json({ error: 'Geçersiz talep parametreleri' });
      return;
    }

    // Registered non-voice customer orders go directly into pending_pool; voice & guest orders require admin approval
    if (!newRequest.status) {
      const isGuest =
        newRequest.isGuestOrder === true ||
        !newRequest.senderUserId ||
        newRequest.senderUserId === 'user-guest-01' ||
        String(newRequest.senderUserId).startsWith('user-guest');
      const isVoice = newRequest.isVoiceOrder === true;
      newRequest.status = !isGuest && !isVoice ? 'pending_pool' : 'pending_admin';
    }
    if (newRequest.status === 'pending_pool' && !newRequest.approvedAt) {
      newRequest.approvedAt = new Date().toISOString();
    }
    if (!newRequest.createdAt) {
      newRequest.createdAt = new Date().toISOString();
    }
    newRequest.updatedAt = new Date().toISOString();

    // Check if duplicate ID or tracking code exists
    const existingIndex = dbState.requests.findIndex(
      (r) => r.id === newRequest.id || (r.trackingCode && r.trackingCode === newRequest.trackingCode)
    );

    let isAlreadyDispatched = false;
    if (existingIndex >= 0) {
      const existingReq = dbState.requests[existingIndex];
      isAlreadyDispatched = Boolean(existingReq.emailDispatched);
      newRequest.emailDispatched = existingReq.emailDispatched;
      newRequest.emailDispatchedAt = existingReq.emailDispatchedAt;
      dbState.requests[existingIndex] = { ...existingReq, ...newRequest };
    } else {
      dbState.requests.unshift(newRequest);
    }

    // If sender user exists, increment order count
    if (newRequest.senderUserId) {
      const user = dbState.users.find((u) => u.id === newRequest.senderUserId);
      if (user) {
        user.totalOrders = (user.totalOrders || 0) + 1;
      }
    }

    saveDatabase();
    console.log(`[ORDER SAVED] ID: ${newRequest.id}, Tracking: ${newRequest.trackingCode}, Status: ${newRequest.status}, Price: ${newRequest.price} TL`);

    if (serverFirestoreDb && newRequest.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', newRequest.id), JSON.parse(JSON.stringify(newRequest)), { merge: true }).catch((e: any) => console.warn('[SERVER FIRESTORE SAVE WARN]', e?.message));
    }

    // Dispatch email:
    // - pending_pool -> notify admin + all registered couriers
    // - pending_admin -> notify admin ONLY (kuryeantalyam@gmail.com) so they can approve
    let queueResult: any = { status: 'pending_admin_approval' };
    if (newRequest.status === 'pending_pool') {
      queueResult = enqueueNewOrderEmail(newRequest, undefined, isAlreadyDispatched ? false : false);
    } else if (newRequest.status === 'pending_admin') {
      queueResult = enqueueAdminPendingOrderEmail(newRequest, false);
    }

    // Return response immediately (<10ms)
    res.json({
      success: true,
      request: newRequest,
      queueResult,
      emailResult: {
        success: true,
        status: queueResult.status || 'queued',
        isRealDelivery: true,
        message: newRequest.status === 'pending_admin'
          ? 'Sipariş yönetici onayına iletildi ve yöneticiye bildirim gönderildi.'
          : 'Sipariş kurye havuzuna iletildi ve kuryelere bildirim gönderildi.',
      },
    });
  } catch (err: any) {
    console.error('Error creating request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Unified order email endpoint (mirrors netlify/functions/send-order-email.ts for Express/AI Studio)
app.post('/api/send-order-email', (req, res) => {
  try {
    const { order, mode = 'auto', force = false, targetEmail } = req.body || {};
    if (!order || !order.id) {
      return res.status(400).json({ success: false, error: 'Sipariş verisi eksik.' });
    }

    const effectiveMode =
      mode === 'admin_pending'
        ? 'admin_pending'
        : mode === 'pool_broadcast'
        ? 'pool_broadcast'
        : order.status === 'pending_admin'
        ? 'admin_pending'
        : 'pool_broadcast';

    if (effectiveMode === 'admin_pending') {
      const queueResult = enqueueAdminPendingOrderEmail(order, Boolean(force));
      return res.json({
        success: true,
        status: queueResult.status,
        recipientsCount: (queueResult as any).recipients?.length || 1,
        message: queueResult.message,
      });
    }

    if (force) {
      if (order.id) dispatchedEmailOrderIds.delete(order.id);
      if (order.trackingCode) dispatchedEmailOrderIds.delete(order.trackingCode);
    }
    const queueResult = enqueueNewOrderEmail(
      order,
      typeof targetEmail === 'string' ? targetEmail : undefined,
      Boolean(force)
    );
    return res.json({
      success: true,
      status: queueResult.status,
      recipientsCount: (queueResult as any).recipients?.length || 0,
      message: queueResult.message,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Sunucu hatası' });
  }
});

// Resend order notification email endpoint (asynchronous)
app.post('/api/requests/:id/resend-email', (req, res) => {
  try {
    const { id } = req.params;
    const targetEmail = req.body?.targetEmail;
    const order = dbState.requests.find((r) => r.id === id || r.trackingCode === id);
    if (!order) {
      res.status(404).json({ error: 'Sipariş bulunamadı.' });
      return;
    }

    if (order.id) dispatchedEmailOrderIds.delete(order.id);
    if (order.trackingCode) dispatchedEmailOrderIds.delete(order.trackingCode);
    order.emailDispatched = false;

    const queueResult = enqueueNewOrderEmail(order, targetEmail, true);
    res.json({
      success: true,
      orderId: order.id,
      trackingCode: order.trackingCode,
      queueResult,
      emailResult: {
        success: true,
        status: 'queued',
        isRealDelivery: true,
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Direct Force Dispatch Endpoint (GET or POST) - Guarantees instant mail delivery for any order
app.all(['/api/requests/force-dispatch/:idOrCode', '/api/requests/:idOrCode/force-dispatch'], (req, res) => {
  try {
    const { idOrCode } = req.params;
    const targetEmail = req.body?.targetEmail || req.query.targetEmail;
    const order = dbState.requests.find(
      (r) => r.id === idOrCode || r.trackingCode === idOrCode || (r.trackingCode && r.trackingCode.replace(/\D/g, '') === idOrCode.replace(/\D/g, ''))
    );

    if (!order) {
      res.status(404).json({ error: `Sipariş bulunamadı: ${idOrCode}` });
      return;
    }

    if (order.id) dispatchedEmailOrderIds.delete(order.id);
    if (order.trackingCode) dispatchedEmailOrderIds.delete(order.trackingCode);
    order.emailDispatched = false;

    // Force enqueue bypasses deduplication lock
    const queueResult = enqueueNewOrderEmail(order, typeof targetEmail === 'string' ? targetEmail : undefined, true);
    res.json({
      success: true,
      order,
      queueResult,
      message: `${order.trackingCode} için e-posta bildirimi anında sıraya alındı ve iletiliyor.`,
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Batch Synchronize Requests from Client (Ensures any offline or un-dispatched orders get saved and emailed)
app.post('/api/requests/sync-batch', (req, res) => {
  try {
    const { requests } = req.body || {};
    if (!Array.isArray(requests)) {
      res.status(400).json({ error: 'Geçersiz istek dizisi' });
      return;
    }

    let enqueuedCount = 0;
    const now = Date.now();
    requests.forEach((reqItem: any) => {
      if (!reqItem || !reqItem.id || isTestOrFakeOrder(reqItem)) return;

      const orderAgeMs = reqItem.createdAt ? (now - new Date(reqItem.createdAt).getTime()) : Infinity;
      const isFresh = orderAgeMs <= MAX_ORDER_EMAIL_AGE_MS;

      const idx = dbState.requests.findIndex(
        (r) => r.id === reqItem.id || (r.trackingCode && r.trackingCode === reqItem.trackingCode)
      );

      if (idx >= 0) {
        const existing = dbState.requests[idx];
        dbState.requests[idx] = { ...existing, ...reqItem };
        if (isFresh && reqItem.status === 'pending_pool' && !existing.emailDispatched && !reqItem.emailDispatched) {
          enqueueNewOrderEmail(dbState.requests[idx], undefined, false);
          enqueuedCount++;
        }
      } else {
        dbState.requests.unshift(reqItem);
        if (isFresh && reqItem.status === 'pending_pool' && !reqItem.emailDispatched) {
          enqueueNewOrderEmail(reqItem, undefined, false);
          enqueuedCount++;
        }
      }
    });

    saveDatabase();
    res.json({ success: true, count: requests.length, enqueuedCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Authentication Login Endpoint with strict role enforcement
app.post('/api/auth/login', (req, res) => {
  try {
    const { identifier, password, expectedRole } = req.body || {};
    if (!identifier) {
      res.status(400).json({ error: 'Kullanıcı adı, e-posta veya telefon giriniz.' });
      return;
    }

    const rawClean = identifier.trim().toLowerCase();
    const normalize = (str: string) =>
      (str || '')
        .toLowerCase()
        .trim()
        .replace(/ğ/g, 'g')
        .replace(/ü/g, 'u')
        .replace(/ş/g, 's')
        .replace(/ı/g, 'i')
        .replace(/ö/g, 'o')
        .replace(/ç/g, 'c');

    const clean = normalize(rawClean);
    const digitsOnly = rawClean.replace(/\D/g, '');

    // Match in dbState.users
    let found = dbState.users.find(
      (u) =>
        (u.email && (u.email.toLowerCase() === rawClean || normalize(u.email) === clean)) ||
        (u.name && (normalize(u.name) === clean || normalize(u.name).includes(clean))) ||
        (digitsOnly.length >= 7 && (u.phone || '').replace(/\D/g, '').endsWith(digitsOnly))
    );

    if (!found) {
      res.status(404).json({ error: 'Bu bilgilere ait kayıtlı kullanıcı bulunamadı.' });
      return;
    }

    // Role boundary checks
    if (expectedRole) {
      if (expectedRole === 'courier' && found.role === 'customer') {
        res.status(403).json({ error: 'Bu hesap Müşteri hesabıdır. Kurye paneline giriş yapamazsınız. Lütfen Müşteri Girişi ekranını kullanınız.' });
        return;
      }
      if (expectedRole === 'customer' && found.role === 'courier') {
        res.status(403).json({ error: 'Bu hesap Kurye hesabıdır. Müşteri paneline giriş yapamazsınız. Lütfen Kurye Girişi ekranını kullanınız.' });
        return;
      }
      if (expectedRole === 'admin' && found.role !== 'admin') {
        res.status(403).json({ error: 'Bu hesap Yönetici yetkisine sahip değildir.' });
        return;
      }
    }

    // Password verification - Strictly enforce user's registered password (no default/role bypasses)
    if (!password || password.trim() === '') {
      res.status(400).json({ error: 'Lütfen şifrenizi giriniz.' });
      return;
    }

    const userExpected = (found.password || '').trim();
    const entered = password.trim();

    if (entered !== userExpected) {
      res.status(401).json({ error: 'Girdiğiniz şifre hatalıdır! Lütfen kayıt olurken belirlediğiniz şifreyi giriniz.' });
      return;
    }

    res.json({ success: true, user: found });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Email Logs Endpoint
app.get('/api/email-logs', (req, res) => {
  res.json({
    success: true,
    emailLogs: dbState.emailLogs || [],
    courierRecipients: getRegisteredCourierEmails(),
  });
});

// GET SMTP Configuration
app.get('/api/smtp-config', (req, res) => {
  const cfg = dbState.smtpConfig || {};
  const hasPass = Boolean(cfg.pass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD);
  const user = cfg.user || process.env.SMTP_USER || process.env.GMAIL_USER || 'kuryeantalyam@gmail.com';
  
  res.json({
    success: true,
    config: {
      service: cfg.service || (user.toLowerCase().endsWith('@gmail.com') ? 'gmail' : 'custom'),
      host: cfg.host || 'smtp.gmail.com',
      port: Number(cfg.port) || 587,
      secure: Boolean(cfg.secure),
      user,
      fromName: cfg.fromName || 'Antalya Şehir İçi Teslimat 7/24',
      fromEmail: cfg.fromEmail || user || 'kuryeantalyam@gmail.com',
      enabled: cfg.enabled !== false,
      newOrderEmailsEnabled: Boolean(cfg.newOrderEmailsEnabled),
      hasPassword: hasPass,
      lastTestedAt: cfg.lastTestedAt,
      lastTestStatus: cfg.lastTestStatus,
      lastTestMessage: cfg.lastTestMessage,
    },
    isConfigured: hasPass && Boolean(user),
  });
});

// Quick toggle for New Order Emails (Admin Quick Switch)
app.post('/api/notifications/toggle-order-emails', (req, res) => {
  try {
    const { enabled } = req.body || {};
    if (!dbState.smtpConfig) {
      dbState.smtpConfig = { ...DEFAULT_SMTP_CONFIG };
    }
    const currentStatus = dbState.smtpConfig.newOrderEmailsEnabled === true;
    const newStatus = typeof enabled === 'boolean' ? enabled : !currentStatus;
    dbState.smtpConfig.newOrderEmailsEnabled = newStatus;
    saveDatabase();
    console.log(`[ORDER EMAILS TOGGLED] Yeni talep mailleri durumu: ${newStatus ? 'AÇIK' : 'KAPALI'}`);
    res.json({
      success: true,
      newOrderEmailsEnabled: newStatus,
      message: newStatus ? 'Yeni sipariş e-posta bildirimleri açıldı.' : 'Yeni sipariş e-posta bildirimleri kapatıldı (kimseye mail gitmeyecek).',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// SAVE & VERIFY SMTP Configuration
app.post('/api/smtp-config', async (req, res) => {
  try {
    const { service, host, port, secure, user, pass, fromName, fromEmail, enabled, newOrderEmailsEnabled } = req.body;
    const existing = dbState.smtpConfig || {};
    const finalPass = (pass && pass.trim() !== '') ? pass.trim() : (existing.pass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '');
    const cleanUser = (user || existing.user || 'kuryeantalyam@gmail.com').trim();

    const newConfig: SmtpConfig = {
      service: service || (cleanUser.toLowerCase().endsWith('@gmail.com') ? 'gmail' : 'custom'),
      host: host || 'smtp.gmail.com',
      port: Number(port) || 587,
      secure: Boolean(secure),
      user: cleanUser,
      pass: finalPass,
      fromName: (fromName || 'Antalya Şehir İçi Teslimat 7/24').trim(),
      fromEmail: (fromEmail || cleanUser || 'kuryeantalyam@gmail.com').trim(),
      enabled: enabled !== false,
      newOrderEmailsEnabled: typeof newOrderEmailsEnabled === 'boolean' ? newOrderEmailsEnabled : Boolean(existing.newOrderEmailsEnabled),
    };

    let testVerified = false;
    let testMessage = '';

    if (newConfig.user && newConfig.pass && newConfig.enabled) {
      try {
        let testTransporter;
        if (newConfig.service === 'gmail' || newConfig.user.toLowerCase().endsWith('@gmail.com')) {
          testTransporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: newConfig.user, pass: newConfig.pass },
          });
        } else {
          testTransporter = nodemailer.createTransport({
            host: newConfig.host,
            port: newConfig.port,
            secure: newConfig.secure,
            auth: { user: newConfig.user, pass: newConfig.pass },
            tls: { rejectUnauthorized: false },
          });
        }
        await testTransporter.verify();
        testVerified = true;
        testMessage = 'SMTP sunucu bağlantısı ve kimlik doğrulama başarıyla onaylandı. E-postalar artık gerçek kutulara gönderilecek.';
        newConfig.lastTestStatus = 'success';
        newConfig.lastTestMessage = testMessage;
      } catch (verifyErr: any) {
        testVerified = false;
        let errMsg = verifyErr.message || 'Bilinmeyen hata';
        if (errMsg.includes('535') || errMsg.includes('BadCredentials') || errMsg.includes('Username and Password not accepted') || errMsg.includes('Invalid login')) {
          errMsg = 'E-posta veya şifre hatalı! Gmail için normal şifre yerine Google Hesabınızdan oluşturacağınız 16 haneli "Uygulama Şifresi" (App Password) gereklidir.';
        }
        testMessage = `Bağlantı hatası: ${errMsg}`;
        newConfig.lastTestStatus = 'error';
        newConfig.lastTestMessage = testMessage;
      }
    } else {
      testMessage = 'Şifre girilmedi; yapılandırma kaydedildi.';
    }

    newConfig.lastTestedAt = new Date().toISOString();
    dbState.smtpConfig = newConfig;
    saveDatabase();

    res.json({
      success: true,
      verified: testVerified,
      message: testMessage,
      config: {
        ...newConfig,
        pass: undefined,
        hasPassword: Boolean(newConfig.pass),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Test Email Dispatch Endpoint - STRICTLY ADMIN ONLY, NEVER TO COURIERS!
app.post('/api/notifications/test-email', async (req, res) => {
  try {
    const { targetEmail } = req.body || {};
    let effectiveTarget = 'kuryeantalyam@gmail.com';

    if (targetEmail && targetEmail !== 'all' && targetEmail.includes('@')) {
      const cleanTarget = targetEmail.trim().toLowerCase();
      // Safeguard: Check if this address belongs to a registered courier
      const isRegisteredCourier = (dbState.users || []).some(
        (u) => u.role === 'courier' && u.email && u.email.toLowerCase() === cleanTarget && cleanTarget !== 'kuryeantalyam@gmail.com'
      );
      if (isRegisteredCourier) {
        console.warn(`[SAFETY] Prevented test email to courier ${cleanTarget}. Redirecting to admin email.`);
        effectiveTarget = 'kuryeantalyam@gmail.com';
      } else {
        effectiveTarget = cleanTarget;
      }
    }

    const sampleOrder = {
      id: `req-test-${Date.now()}`,
      trackingCode: `ANT-TEST`,
      isTest: true,
      packageName: 'Örnek Test Paketi (Sistem Doğrulama)',
      price: 250,
      courierEarnings: 215,
      paymentMethod: 'alici_odemeli',
      sender: {
        district: 'Muratpaşa',
        neighborhood: 'Şirinyalı',
        addressDetail: 'İsmet Gökşen Cad. No:45/B',
        contactName: 'Antalya Test Gönderici',
        contactPhone: '0532 000 11 22',
      },
      receiver: {
        district: 'Konyaaltı',
        neighborhood: 'Gürsu',
        addressDetail: 'Gürsu Mah. 304. Sok. No:12',
        contactName: 'Antalya Test Alıcı',
        contactPhone: '0544 333 44 55',
      },
      noteForCourier: 'Bu bir sistem kontrol ve doğrulama e-postasıdır. Kuryelere bildirim iletilmez.',
    };

    const result = enqueueNewOrderEmail(sampleOrder, effectiveTarget, true);
    res.json({ success: true, result, target: effectiveTarget });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Endpoint: Send APK Promotion Email
app.post('/api/notifications/send-apk-promo-email', async (req, res) => {
  try {
    const { targetEmail } = req.body || {};
    const recipient = (targetEmail || 'cantalyacanta@gmail.com').trim().toLowerCase();
    if (!recipient || !recipient.includes('@')) {
      return res.status(400).json({ error: 'Geçersiz e-posta adresi.' });
    }

    const mailDetails = getMailTransporter();
    const transporter = mailDetails.transporter;
    const fromAddress = mailDetails.fromAddress;

    const apkUrl = 'https://www.antalyateslimat.com/downloads/Antalya-Kurye-Talep-Havuzu.apk';
    const webUrl = 'https://www.antalyateslimat.com/';

    const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <title>Antalya Kurye Mobil Uygulaması</title>
    </head>
    <body style="margin: 0; padding: 20px 10px; background-color: #0f172a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #f8fafc;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 600px; margin: 0 auto; background-color: #022019; border-radius: 16px; overflow: hidden; border: 1px solid #059669; box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);">
        <tr>
          <td style="background: linear-gradient(135deg, #047857 0%, #0d9488 100%); padding: 32px 24px; text-align: center;">
            <div style="display: inline-block; width: 64px; height: 64px; background-color: rgba(255, 255, 255, 0.15); border-radius: 18px; margin-bottom: 12px; line-height: 64px; text-align: center;">
              <span style="font-size: 36px;">🚴</span>
            </div>
            <h1 style="margin: 0; font-size: 24px; font-weight: 800; color: #ffffff; letter-spacing: 0.5px;">Antalya Kurye Ekspres</h1>
            <p style="margin: 8px 0 0 0; font-size: 15px; color: #a7f3d0; font-weight: 500;">Kuryeler İçin Özel Android Mobil Uygulaması (APK)</p>
          </td>
        </tr>
        <tr>
          <td style="padding: 32px 24px; color: #e2e8f0;">
            <p style="font-size: 16px; margin-top: 0; color: #ffffff; font-weight: 700;">Merhaba Sayın Kuryemiz (${recipient}),</p>
            <p style="font-size: 14px; line-height: 1.7; color: #cbd5e1; margin-bottom: 24px;">
              Antalya genelindeki paket ve teslimat taleplerini anında yakalamanız için geliştirilen <strong>Antalya Kurye Android Mobil Uygulaması (v1.5.0)</strong> kullanıma sunuldu!
            </p>
            
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom: 24px;">
              <tr>
                <td style="padding: 12px; background-color: #032d24; border: 1px solid #065f46; border-radius: 12px; margin-bottom: 10px;">
                  <strong style="color: #34d399; font-size: 14px;">🔔 Ekran Kapalıyken Sesli & Titreşimli Çağrı</strong>
                  <p style="margin: 4px 0 0 0; font-size: 13px; color: #94a3b8; line-height: 1.5;">
                    Telefonunuz cebinizdeyken veya ekranı kilitliyken yeni paket düştüğünde yüksek sesli siren ve titreşim ile anında uyarır.
                  </p>
                </td>
              </tr>
              <tr><td style="height: 10px;"></td></tr>
              <tr>
                <td style="padding: 12px; background-color: #032d24; border: 1px solid #065f46; border-radius: 12px; margin-bottom: 10px;">
                  <strong style="color: #34d399; font-size: 14px;">⚡ Üst Bildirim Çubuğu Canlı Durumu</strong>
                  <p style="margin: 4px 0 0 0; font-size: 13px; color: #94a3b8; line-height: 1.5;">
                    Bildirim çubuğunda sürekli canlı kalarak arka planda kapanmaz, paket kaçırmanızı engeller.
                  </p>
                </td>
              </tr>
              <tr><td style="height: 10px;"></td></tr>
              <tr>
                <td style="padding: 12px; background-color: #032d24; border: 1px solid #065f46; border-radius: 12px;">
                  <strong style="color: #34d399; font-size: 14px;">🚴 Yenilenen Yeşil Bisiklet İkonu</strong>
                  <p style="margin: 4px 0 0 0; font-size: 13px; color: #94a3b8; line-height: 1.5;">
                    Telefonunuzun ana ekranında kolayca fark edebileceğiniz zümrüt yeşili zemin üzerine beyaz bisiklet ikonu uygulandı.
                  </p>
                </td>
              </tr>
            </table>
            
            <!-- Main CTA Button -->
            <table align="center" border="0" cellpadding="0" cellspacing="0" style="margin: 28px auto 24px auto;">
              <tr>
                <td align="center" style="border-radius: 14px; background: linear-gradient(135deg, #10b981 0%, #059669 100%); box-shadow: 0 4px 15px rgba(16, 185, 129, 0.4);">
                  <a href="${apkUrl}" target="_blank" style="display: inline-block; padding: 16px 36px; font-size: 15px; font-weight: 800; color: #ffffff; text-decoration: none; letter-spacing: 0.3px;">
                    📲 Antalya Kurye APK'yı İndir (v1.5.0)
                  </a>
                </td>
              </tr>
            </table>
            
            <div style="background-color: #061e18; border: 1px solid #0f4c3a; border-radius: 12px; padding: 18px; margin-top: 24px;">
              <h4 style="margin: 0 0 10px 0; font-size: 13px; color: #6ee7b7; text-transform: uppercase; letter-spacing: 0.5px;">📌 Kurulum Talimatları:</h4>
              <ol style="margin: 0; padding-left: 20px; font-size: 13px; color: #cbd5e1; line-height: 1.7;">
                <li>Yukarıdaki <strong>"APK'yı İndir"</strong> butonuna tıklayarak dosyayı telefonunuza kaydedin.</li>
                <li>İndirme tamamlandığında bildirime tıklayıp kurulumu başlatın. <em>("Bilinmeyen kaynaklar" uyarısı çıkarsa izin veriniz)</em>.</li>
                <li><strong>Önemli:</strong> Telefonunuzda uygulamanın daha önceki bir sürümü yüklüyse, imza uyuşmazlığı yaşamamak için lütfen önce eski uygulamayı kaldırıp ardından yenisini kurunuz.</li>
                <li>Uygulama açıldığında kurye bilgilerinizle oturum açıp çağrıları almaya başlayabilirsiniz.</li>
              </ol>
            </div>

            <p style="font-size: 12px; color: #64748b; margin-top: 20px; text-align: center;">
              Doğrudan APK Bağlantısı: <a href="${apkUrl}" style="color: #34d399; text-decoration: none; word-break: break-all;">${apkUrl}</a>
            </p>
          </td>
        </tr>
        <tr>
          <td style="background-color: #011410; padding: 20px 24px; text-align: center; border-top: 1px solid #064e3b;">
            <p style="margin: 0 0 6px 0; font-size: 12px; color: #94a3b8;">
              Antalya Şehir İçi Moto Kurye Hizmetleri • 7/24 Kesintisiz Teslimat
            </p>
            <p style="margin: 0; font-size: 12px; color: #64748b;">
              İletişim & Destek: <a href="mailto:kuryeantalyam@gmail.com" style="color: #34d399; text-decoration: none;">kuryeantalyam@gmail.com</a>
            </p>
          </td>
        </tr>
      </table>
    </body>
    </html>
    `;

    const info = await transporter.sendMail({
      from: fromAddress,
      to: recipient,
      subject: 'Antalya Kurye Mobil Uygulaması (APK) Yayınlandı - Hemen İndirin 🚴',
      html: htmlContent,
      headers: {
        'X-Priority': '1',
        'X-MSMail-Priority': 'High',
      },
    });

    dbState.emailLogs.unshift({
      id: `mail-apk-${Date.now()}`,
      timestamp: new Date().toISOString(),
      orderId: 'APK-PROMO',
      trackingCode: 'APK-v1.5.0',
      recipients: [recipient],
      subject: 'Antalya Kurye Mobil Uygulaması (APK) Yayınlandı - Hemen İndirin 🚴',
      status: 'sent',
      summary: `APK Tanıtım Bildirimi -> ${recipient}`,
    });
    if (dbState.emailLogs.length > 60) dbState.emailLogs = dbState.emailLogs.slice(0, 60);
    saveDatabase();

    res.json({
      success: true,
      message: `APK tanıtım e-postası ${recipient} adresine başarıyla iletildi.`,
      info,
    });
  } catch (err: any) {
    console.error('Send APK promo email error:', err);
    res.status(500).json({ error: err.message || 'E-posta gönderilemedi.' });
  }
});

// GET all registered courier recipients and custom emails
app.get('/api/couriers/emails', (req, res) => {
  const allRecipients = getRegisteredCourierEmails();
  const courierUsers = (dbState.users || []).filter((u) => u.role === 'courier');
  res.json({
    success: true,
    allRecipients,
    courierUsers,
    extraEmails: dbState.extraCourierEmails || [],
  });
});

// POST add a custom courier notification email
app.post('/api/couriers/emails', (req, res) => {
  try {
    const { email } = req.body || {};
    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Geçersiz e-posta adresi' });
      return;
    }
    const cleanEmail = email.trim().toLowerCase();
    if (!Array.isArray(dbState.extraCourierEmails)) {
      dbState.extraCourierEmails = [];
    }
    if (!dbState.extraCourierEmails.includes(cleanEmail)) {
      dbState.extraCourierEmails.push(cleanEmail);
      saveDatabase();
      if (serverFirestoreDb) {
        setDoc(doc(serverFirestoreDb, 'settings', 'notifications'), { extraCourierEmails: dbState.extraCourierEmails }, { merge: true }).catch(() => {});
      }
    }
    res.json({
      success: true,
      extraEmails: dbState.extraCourierEmails,
      allRecipients: getRegisteredCourierEmails(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE remove a custom courier notification email
app.delete('/api/couriers/emails/:email', (req, res) => {
  try {
    const emailToDelete = decodeURIComponent(req.params.email).trim().toLowerCase();
    if (Array.isArray(dbState.extraCourierEmails)) {
      dbState.extraCourierEmails = dbState.extraCourierEmails.filter((em) => em.toLowerCase() !== emailToDelete);
      saveDatabase();
      if (serverFirestoreDb) {
        setDoc(doc(serverFirestoreDb, 'settings', 'notifications'), { extraCourierEmails: dbState.extraCourierEmails }, { merge: true }).catch(() => {});
      }
    }
    res.json({
      success: true,
      extraEmails: dbState.extraCourierEmails || [],
      allRecipients: getRegisteredCourierEmails(),
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Manual Resend / Specific Order Email Dispatch
app.post('/api/notifications/send-order-email', (req, res) => {
  try {
    const { orderId } = req.body;
    const order = dbState.requests.find((r) => r.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Sipariş bulunamadı' });
      return;
    }
    const result = enqueueNewOrderEmail(order, undefined, true);
    res.json({ success: true, result });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Update an existing request (status, courier, rating, notes, etc.)
app.patch('/api/requests/:id', (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    const current = dbState.requests[reqIndex];
    const updated = {
      ...current,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    // If marked delivered, update courier stats
    if (updates.status === 'delivered' && current.status !== 'delivered') {
      if (updated.assignedCourier?.id) {
        const courierUser = dbState.users.find((u) => u.id === updated.assignedCourier.id);
        if (courierUser) {
          courierUser.totalOrders = (courierUser.totalOrders || 0) + 1;
          courierUser.totalEarnings = (courierUser.totalEarnings || 0) + (updated.courierEarnings || 0);
        }
        const courierInfo = dbState.couriers.find((c) => c.id === updated.assignedCourier.id);
        if (courierInfo) {
          courierInfo.totalDeliveries = (courierInfo.totalDeliveries || 0) + 1;
        }
      }
    }

    dbState.requests[reqIndex] = updated;
    saveDatabase();
    if (serverFirestoreDb && updated.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', updated.id), JSON.parse(JSON.stringify(updated)), { merge: true }).catch(() => {});
    }
    res.json({ success: true, request: updated });
  } catch (err: any) {
    console.error('Error updating request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Accept request by courier
app.post('/api/requests/:id/accept', (req, res) => {
  try {
    const { id } = req.params;
    const { courierId } = req.body;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    // Verify courier exists and is courier or admin
    let courier = dbState.couriers.find((c) => c.id === courierId);
    if (!courier && courierId) {
      const userCourier = dbState.users.find((u) => u.id === courierId && (u.role === 'courier' || u.role === 'admin'));
      if (userCourier) {
        courier = {
          id: userCourier.id,
          name: userCourier.name,
          phone: userCourier.phone,
          email: userCourier.email,
          district: userCourier.district || 'Muratpaşa',
          rating: 5.0,
          totalDeliveries: userCourier.totalOrders || 0,
          currentLat: 36.8860,
          currentLng: 30.7065,
        };
        dbState.couriers.push(courier);
      }
    }

    if (!courier) {
      res.status(403).json({ error: 'Siparişi kabul etmek için geçerli bir kurye girişi gereklidir. Kurye olmayanlar havuzdan talep seçemez.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const updated = {
      ...dbState.requests[reqIndex],
      status: 'courier_assigned',
      assignedCourier: courier,
      courier: courier,
      acceptedAt: dbState.requests[reqIndex].acceptedAt || nowIso,
      updatedAt: nowIso,
    };

    dbState.requests[reqIndex] = updated;
    saveDatabase();
    if (serverFirestoreDb && updated.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', updated.id), JSON.parse(JSON.stringify(updated)), { merge: true }).catch(() => {});
    }
    res.json({ success: true, request: updated });
  } catch (err: any) {
    console.error('Error accepting request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Release request back to pool
app.post('/api/requests/:id/release', (req, res) => {
  try {
    const { id } = req.params;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id || r.trackingCode === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    const updated = {
      ...dbState.requests[reqIndex],
      status: 'pending_pool',
      assignedCourier: undefined,
      courier: undefined,
      updatedAt: new Date().toISOString(),
    };

    dbState.requests[reqIndex] = updated;
    saveDatabase();
    if (serverFirestoreDb && updated.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', updated.id), JSON.parse(JSON.stringify(updated)), { merge: true }).catch(() => {});
    }
    res.json({ success: true, request: updated });
  } catch (err: any) {
    console.error('Error releasing request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Approve request by admin and drop into courier pool
app.post('/api/requests/:id/approve-pool', (req, res) => {
  try {
    const { id } = req.params;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id || r.trackingCode === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    const now = new Date().toISOString();
    const updated = {
      ...dbState.requests[reqIndex],
      status: 'pending_pool',
      approvedAt: now,
      updatedAt: now,
      emailDispatched: false,
    };

    dbState.requests[reqIndex] = updated;
    saveDatabase();

    // Clear any previous dedup entries for this order so approval ALWAYS enqueues fresh courier email
    if (updated.id) dispatchedEmailOrderIds.delete(updated.id);
    if (updated.trackingCode) dispatchedEmailOrderIds.delete(updated.trackingCode);

    // Now dispatch notification email to all registered couriers with isForce: true
    const queueResult = enqueueNewOrderEmail(updated, undefined, true);

    if (serverFirestoreDb && updated.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', updated.id), JSON.parse(JSON.stringify(updated)), { merge: true }).catch(() => {});
    }

    console.log(`[ORDER APPROVED TO POOL] ID: ${updated.id}, Tracking: ${updated.trackingCode}, Email Status: ${queueResult.status}`);
    res.json({ success: true, request: updated, queueResult });
  } catch (err: any) {
    console.error('Error approving request for pool:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Cancel request (by id or trackingCode)
app.post('/api/requests/:id/cancel', (req, res) => {
  try {
    const { id } = req.params;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id || r.trackingCode === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    const updated = {
      ...dbState.requests[reqIndex],
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    };

    dbState.requests[reqIndex] = updated;
    saveDatabase();
    if (serverFirestoreDb && updated.id) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', updated.id), JSON.parse(JSON.stringify(updated)), { merge: true }).catch(() => {});
    }
    res.json({ success: true, request: updated });
  } catch (err: any) {
    console.error('Error cancelling request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Delete request (by id or trackingCode)
app.delete('/api/requests/:id', (req, res) => {
  try {
    const { id } = req.params;
    const reqIndex = dbState.requests.findIndex((r) => r.id === id || r.trackingCode === id);

    if (reqIndex === -1) {
      res.status(404).json({ error: 'Talep bulunamadı' });
      return;
    }

    const removed = dbState.requests.splice(reqIndex, 1)[0];
    saveDatabase();
    if (serverFirestoreDb && removed.id) {
      // Set to cancelled in firestore so clients know it is cancelled/deleted
      setDoc(doc(serverFirestoreDb, 'delivery_requests', removed.id), { status: 'cancelled', isDeleted: true, updatedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
    }
    res.json({ success: true, removed });
  } catch (err: any) {
    console.error('Error deleting request:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Register / Create new User or Courier
app.post('/api/users', (req, res) => {
  try {
    const userData = req.body;
    if (!userData || !userData.name || !userData.phone) {
      res.status(400).json({ error: 'Kullanıcı bilgileri eksik' });
      return;
    }

    const newUser = {
      id: userData.id || `user-custom-${Date.now()}`,
      createdAt: new Date().toISOString(),
      totalOrders: 0,
      totalEarnings: 0,
      isOnline: userData.role === 'courier' ? true : undefined,
      ...userData,
    };

    const existingIndex = dbState.users.findIndex((u) => u.id === newUser.id || (newUser.email && u.email === newUser.email));
    if (existingIndex >= 0) {
      dbState.users[existingIndex] = { ...dbState.users[existingIndex], ...newUser };
    } else {
      dbState.users.push(newUser);
    }

    // If role is courier, also add/update to couriers list
    if (newUser.role === 'courier') {
      const courierInfo = {
        id: newUser.id,
        name: newUser.name,
        phone: newUser.phone,
        email: newUser.email,
        district: newUser.district || 'Muratpaşa',
        rating: 5.0,
        totalDeliveries: 0,
        currentLat: 36.8860,
        currentLng: 30.7065,
      };
      const existingCIndex = dbState.couriers.findIndex((c) => c.id === newUser.id);
      if (existingCIndex >= 0) {
        dbState.couriers[existingCIndex] = { ...dbState.couriers[existingCIndex], ...courierInfo };
      } else {
        dbState.couriers.push(courierInfo);
      }
    }

    saveDatabase();
    res.json({ success: true, user: newUser });
  } catch (err: any) {
    console.error('Error creating user:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Batch Synchronize Users from Client or Cloud
app.post('/api/users/sync-batch', (req, res) => {
  try {
    const { users } = req.body || {};
    if (!Array.isArray(users)) {
      res.status(400).json({ error: 'users dizisi bekleniyor.' });
      return;
    }

    let changed = false;
    users.forEach((userData: any) => {
      if (!userData || !userData.id) return;
      const emailLower = (userData.email || '').trim().toLowerCase();

      const existingIndex = dbState.users.findIndex(
        (u) => u.id === userData.id || (emailLower && u.email && u.email.trim().toLowerCase() === emailLower)
      );

      if (existingIndex >= 0) {
        dbState.users[existingIndex] = { ...dbState.users[existingIndex], ...userData };
      } else {
        dbState.users.push(userData);
        changed = true;
      }

      if (userData.role === 'courier') {
        const cIdx = dbState.couriers.findIndex(
          (c) => c.id === userData.id || (emailLower && c.email && c.email.trim().toLowerCase() === emailLower)
        );
        const courierInfo = {
          id: userData.id,
          name: userData.name,
          phone: userData.phone,
          email: userData.email,
          district: userData.district || 'Muratpaşa',
          rating: userData.rating || 5.0,
          totalDeliveries: userData.totalDeliveries || userData.totalOrders || 0,
          currentLat: userData.currentLat || 36.8860,
          currentLng: userData.currentLng || 30.7065,
          isOnline: userData.isOnline !== false,
        };
        if (cIdx >= 0) {
          dbState.couriers[cIdx] = { ...dbState.couriers[cIdx], ...courierInfo };
        } else {
          dbState.couriers.push(courierInfo);
          changed = true;
        }
      }
    });

    if (changed) {
      saveDatabase();
    }

    const allRecipients = getRegisteredCourierEmails();
    res.json({
      success: true,
      syncedCount: users.length,
      allRecipients,
      courierCount: (dbState.users || []).filter((u) => u.role === 'courier').length,
    });
  } catch (err: any) {
    console.error('Error syncing batch users:', err);
    res.status(500).json({ error: err.message });
  }
});

// Update User
app.patch('/api/users/:id', (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;
    const userIndex = dbState.users.findIndex((u) => u.id === id);

    if (userIndex === -1) {
      res.status(404).json({ error: 'Kullanıcı bulunamadı' });
      return;
    }

    dbState.users[userIndex] = { ...dbState.users[userIndex], ...updates };

    // If courier, update courier list as well
    const courierIndex = dbState.couriers.findIndex((c) => c.id === id);
    if (courierIndex >= 0) {
      dbState.couriers[courierIndex] = {
        ...dbState.couriers[courierIndex],
        name: updates.name || dbState.couriers[courierIndex].name,
        phone: updates.phone || dbState.couriers[courierIndex].phone,
        email: updates.email || dbState.couriers[courierIndex].email,
        district: updates.district || dbState.couriers[courierIndex].district,
      };
    }

    saveDatabase();
    res.json({ success: true, user: dbState.users[userIndex] });
  } catch (err: any) {
    console.error('Error updating user:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Delete Courier / User
app.delete('/api/users/:id', (req, res) => {
  try {
    const { id } = req.params;
    dbState.users = dbState.users.filter((u) => u.id !== id);
    dbState.couriers = dbState.couriers.filter((c) => c.id !== id);
    saveDatabase();
    res.json({ success: true });
  } catch (err: any) {
    console.error('Error deleting user:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası' });
  }
});

// Core logic for processing password reset requests (shared between HTTP API and Firestore Real-Time Queue)
async function processPasswordResetRequest(params: {
  emailOrIdentifier: string;
  role?: string;
  userHint?: any;
}): Promise<{
  success: boolean;
  status?: number;
  email?: string;
  sentReal?: boolean;
  refCode?: number;
  isSelfSent?: boolean;
  userName?: string;
  userRole?: string;
  message?: string;
  error?: string;
}> {
  const { emailOrIdentifier, role, userHint } = params;
  if (!emailOrIdentifier || !emailOrIdentifier.trim()) {
    return { success: false, status: 400, error: 'Lütfen kayıtlı e-posta veya telefon numaranızı giriniz.' };
  }

  const raw = String(emailOrIdentifier).trim().toLowerCase();
  const digitsOnly = raw.replace(/\D/g, '');

  // 1. Search in server memory database (with role match if provided)
  let found = dbState.users.find((u) => {
    if (role && u.role !== role) return false;
    if (u.email && u.email.trim().toLowerCase() === raw) return true;
    if (digitsOnly.length >= 7) {
      const uDigits = (u.phone || '').replace(/\D/g, '');
      if (uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits) || uDigits === digitsOnly) return true;
    }
    return false;
  });

  // 2. Search without role constraint if not found
  if (!found) {
    found = dbState.users.find((u) => {
      if (u.email && u.email.trim().toLowerCase() === raw) return true;
      if (digitsOnly.length >= 7) {
        const uDigits = (u.phone || '').replace(/\D/g, '');
        if (uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits) || uDigits === digitsOnly) return true;
      }
      return false;
    });
  }

  // 3. Search directly in Firestore if available and not found in memory
  if (!found && serverFirestoreDb) {
    try {
      const usersSnap = await getDocs(collection(serverFirestoreDb, 'users'));
      for (const docSnap of usersSnap.docs) {
        const d = docSnap.data();
        if (!d) continue;
        const dEmail = (d.email || '').trim().toLowerCase();
        const dPhoneDigits = (d.phone || '').replace(/\D/g, '');
        if (dEmail && dEmail === raw) {
          found = { ...d, id: docSnap.id };
          break;
        }
        if (digitsOnly.length >= 7 && (dPhoneDigits.endsWith(digitsOnly) || digitsOnly.endsWith(dPhoneDigits) || dPhoneDigits === digitsOnly)) {
          found = { ...d, id: docSnap.id };
          break;
        }
      }

      // Also check couriers collection in Firestore if still not found
      if (!found) {
        const couriersSnap = await getDocs(collection(serverFirestoreDb, 'couriers'));
        for (const docSnap of couriersSnap.docs) {
          const d = docSnap.data();
          if (!d) continue;
          const dEmail = (d.email || '').trim().toLowerCase();
          const dPhoneDigits = (d.phone || '').replace(/\D/g, '');
          if (dEmail && dEmail === raw) {
            found = { ...d, id: docSnap.id, role: 'courier' };
            break;
          }
          if (digitsOnly.length >= 7 && (dPhoneDigits.endsWith(digitsOnly) || digitsOnly.endsWith(dPhoneDigits) || dPhoneDigits === digitsOnly)) {
            found = { ...d, id: docSnap.id, role: 'courier' };
            break;
          }
        }
      }

      if (found) {
        const existingIdx = dbState.users.findIndex(x => x.id === found.id || (found.email && x.email === found.email));
        if (existingIdx >= 0) dbState.users[existingIdx] = { ...dbState.users[existingIdx], ...found };
        else dbState.users.push(found);
      }
    } catch (fErr: any) {
      console.warn('[FORGOT PASSWORD FIRESTORE LOOKUP ERR]', fErr?.message);
    }
  }

  // 4. Fallback to client userHint if available
  if (!found && userHint && userHint.email) {
    found = userHint;
  }

  if (!found) {
    return {
      success: false,
      status: 404,
      error: 'Bu bilgilere ait kayıtlı kullanıcı bulunamadı. Lütfen e-posta veya telefon bilginizi kontrol ediniz.',
    };
  }

  const targetEmail = (found.email || '').trim();
  if (!targetEmail || !targetEmail.includes('@')) {
    return {
      success: false,
      status: 400,
      error: 'Kullanıcının kayıtlı geçerli bir e-posta adresi bulunmuyor. Lütfen destek hattımızla (0507 754 74 84) iletişime geçiniz.',
    };
  }

  const userName = found.name || 'Değerli Kullanıcımız';
  const userRoleText = found.role === 'courier' ? 'Moto Kurye Hesabı' : (found.role === 'admin' ? 'Yönetici Hesabı' : 'Müşteri Hesabı');
  const userPassword = (found.password || found.sifre || found.pass || '1234').trim();

  // Prepare dynamic codes & timestamps to ensure high deliverability and avoid Gmail conversation bundling
  const refCode = Math.floor(100000 + Math.random() * 900000);
  const now = new Date();
  const timeStr = now.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const dateStr = now.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });

  const cfg = dbState.smtpConfig;
  const smtpUser = (cfg?.user || process.env.SMTP_USER || process.env.GMAIL_USER || 'kuryeantalyam@gmail.com').trim();
  const smtpPass = (cfg?.pass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  const fromName = cfg?.fromName || 'Antalya Şehir İçi Teslimat 7/24';
  const fromAddress = `"${fromName}" <${smtpUser}>`;
  const isSelfSent = targetEmail.toLowerCase() === smtpUser.toLowerCase();

  // Subject and clean, high-deliverability light transactional template
  const subject = `Antalya Kurye Ekspres: Şifre Hatırlatma Bilgileriniz (#${refCode})`;
  const htmlContent = `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
    </head>
    <body style="margin: 0; padding: 20px 10px; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
      <table align="center" border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width: 580px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; overflow: hidden; border: 1px solid #e2e8f0; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
        <!-- Header -->
        <tr>
          <td style="background-color: #047857; padding: 24px 20px; text-align: center;">
            <h1 style="margin: 0; font-size: 20px; font-weight: 700; color: #ffffff; letter-spacing: 0.3px;">Antalya Şehir İçi Moto Kurye</h1>
            <p style="margin: 4px 0 0 0; font-size: 13px; color: #d1fae5;">Şifre Hatırlatma Bildirimi</p>
          </td>
        </tr>
        
        <!-- Content -->
        <tr>
          <td style="padding: 28px 24px;">
            <p style="font-size: 15px; margin-top: 0; color: #0f172a; font-weight: 600;">Merhaba Sayın ${userName},</p>
            <p style="font-size: 14px; line-height: 1.6; color: #334155; margin-bottom: 20px;">
              Antalya Kurye Ekspres platformundaki hesabınız için şifre hatırlatma talebinde bulundunuz. Kayıtlı hesap bilgileriniz ve şifreniz aşağıda yer almaktadır:
            </p>
            
            <!-- Info Box -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; margin: 16px 0; padding: 16px;">
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 13px; width: 130px; font-weight: 600;">Hesap Türü:</td>
                <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 700;">${userRoleText}</td>
              </tr>
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 600;">E-Posta:</td>
                <td style="padding: 6px 0; color: #0f172a; font-size: 13px; font-weight: 600;">${targetEmail}</td>
              </tr>
              ${found.phone ? `
              <tr>
                <td style="padding: 6px 0; color: #64748b; font-size: 13px; font-weight: 600;">Telefon:</td>
                <td style="padding: 6px 0; color: #0f172a; font-size: 13px;">${found.phone}</td>
              </tr>` : ''}
              <tr>
                <td style="padding: 12px 0 4px 0; color: #047857; font-size: 14px; font-weight: 700;">Giriş Şifreniz:</td>
                <td style="padding: 12px 0 4px 0;">
                  <span style="display: inline-block; background-color: #ecfdf5; border: 1.5px solid #059669; color: #065f46; font-size: 18px; font-weight: 800; padding: 6px 14px; border-radius: 6px; letter-spacing: 1px;">
                    ${userPassword}
                  </span>
                </td>
              </tr>
            </table>

            <!-- Notice -->
            <div style="background-color: #fef3c7; border-left: 4px solid #f59e0b; padding: 12px 14px; border-radius: 4px; margin: 20px 0;">
              <p style="margin: 0; font-size: 12px; color: #92400e; line-height: 1.5;">
                <strong>Güvenlik Uyarısı:</strong> Bu talebi siz gerçekleştirmediyseniz lütfen müşteri hizmetlerimiz ile (0507 754 74 84) iletişime geçiniz. Giriş yaptıktan sonra şifrenizi profil ayarlarınızdan değiştirebilirsiniz.
              </p>
            </div>

            <p style="font-size: 12px; color: #94a3b8; text-align: center; margin: 20px 0 0 0;">
              Güvenlik Doğrulama: <strong>#${refCode}</strong> • ${dateStr} ${timeStr}
            </p>
          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background-color: #f8fafc; padding: 16px; text-align: center; border-top: 1px solid #e2e8f0; font-size: 12px; color: #64748b;">
            © ${now.getFullYear()} Antalya Şehir İçi Moto Kurye & Teslimat A.Ş.<br>
            Destek: <strong>0507 754 74 84</strong> • <a href="mailto:kuryeantalyam@gmail.com" style="color: #047857; text-decoration: none;">kuryeantalyam@gmail.com</a>
          </td>
        </tr>
      </table>
    </body>
    </html>
  `;

  const textContent = `
Antalya Şehir İçi Moto Kurye - Şifre Hatırlatma

Merhaba Sayın ${userName},

Hesabınız için şifre hatırlatma talebinde bulundunuz.

Hesap Türü: ${userRoleText}
Kayıtlı E-Posta: ${targetEmail}
Şifreniz: ${userPassword}

Güvenlik Referans Kodu: #${refCode} (${dateStr} ${timeStr})

Bu talebi siz yapmadıysanız lütfen dikkate almayınız.
Destek & İletişim: 0507 754 74 84 | kuryeantalyam@gmail.com
  `.trim();

  console.log(`[PASSWORD RESET REQUEST] Processing for: ${emailOrIdentifier}, targetEmail: ${targetEmail}`);

  const mailDetails = getMailTransporter();
  const transporter = mailDetails.transporter;

  let sentReal = false;
  let errDetail = '';
  let sendResultInfo: any = null;

  try {
    if (!transporter) throw new Error('SMTP transporter is not configured');
    sendResultInfo = await transporter.sendMail({
      from: fromAddress,
      to: targetEmail,
      replyTo: smtpUser,
      subject,
      text: textContent,
      html: htmlContent,
      priority: 'high',
      headers: {
        'X-Priority': '1',
        'X-MSMail-Priority': 'High',
        'Importance': 'high',
      },
    });
    sentReal = true;
    console.log(`[PASSWORD RESET] Email sent successfully to ${targetEmail}. Google SMTP response: ${sendResultInfo?.response}`);

    // Record in system email logs so it appears in Admin panel
    dbState.emailLogs.unshift({
      id: `mail-pwd-${Date.now()}-${refCode}`,
      timestamp: new Date().toISOString(),
      orderId: `pwd-reset-${found.id || 'user'}`,
      trackingCode: `REF-${refCode}`,
      recipients: [targetEmail],
      subject,
      status: 'sent',
      summary: `Şifre Hatırlatma (${userRoleText}) -> ${targetEmail}`,
      response: sendResultInfo?.response || '250 OK',
    });
    if (dbState.emailLogs.length > 60) dbState.emailLogs = dbState.emailLogs.slice(0, 60);
    saveDatabase();
  } catch (sendErr: any) {
    console.error(`[PASSWORD RESET FAIL] Error delivering email:`, sendErr);
    errDetail = sendErr?.message || 'SMTP iletim hatası';

    dbState.emailLogs.unshift({
      id: `mail-pwd-${Date.now()}-${refCode}`,
      timestamp: new Date().toISOString(),
      orderId: `pwd-reset-${found.id || 'user'}`,
      trackingCode: `REF-${refCode}`,
      recipients: [targetEmail],
      subject,
      status: 'failed',
      summary: `Şifre Hatırlatma Başarısız: ${errDetail}`,
    });
    saveDatabase();
  }

  if (!sentReal) {
    return {
      success: false,
      status: 500,
      error: `E-posta sunucusuna bağlanırken hata oluştu: ${errDetail}. Lütfen destek hattımızla (0507 754 74 84) iletişime geçiniz.`,
    };
  }

  return {
    success: true,
    email: targetEmail,
    sentReal: true,
    refCode,
    isSelfSent,
    userName,
    userRole: found.role,
    message: `Şifre hatırlatma bilgileri ${targetEmail} adresinize başarıyla iletildi.`,
  };
}

// Password Reminder / Forgot Password Endpoint
app.post('/api/auth/forgot-password', async (req, res) => {
  try {
    const { emailOrIdentifier, role, userHint } = req.body || {};
    const result = await processPasswordResetRequest({ emailOrIdentifier, role, userHint });
    if (result.success) {
      res.json(result);
    } else {
      res.status(result.status || 400).json({ error: result.error || result.message });
    }
  } catch (err: any) {
    console.error('Forgot password error:', err);
    res.status(500).json({ error: err.message || 'Sunucu hatası oluştu.' });
  }
});

// Courier Location Update
app.post('/api/couriers/location', (req, res) => {
  try {
    const { courierId, lat, lng } = req.body;
    const courier = dbState.couriers.find((c) => c.id === courierId);
    if (courier && typeof lat === 'number' && typeof lng === 'number') {
      courier.currentLat = lat;
      courier.currentLng = lng;
      res.json({ success: true });
    } else {
      res.json({ success: false });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Database Import / Reset
app.post('/api/database/backup', (req, res) => {
  try {
    const { data } = req.body;
    if (data && Array.isArray(data.users) && Array.isArray(data.requests)) {
      dbState = {
        users: data.users,
        couriers: data.couriers || DEFAULT_COURIERS,
        requests: data.requests,
        updatedAt: new Date().toISOString(),
      };
      saveDatabase();
      res.json({ success: true });
    } else {
      res.status(400).json({ error: 'Geçersiz yedek verisi' });
    }
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// SITE SAYACI & ZİYARETÇİ ANALİTİĞİ (ANALYTICS)
// ==========================================

// Log a site visit
app.post('/api/analytics/visit', (req, res) => {
  try {
    const { visitorId, path: pagePath, referrer, device } = req.body || {};
    if (!dbState.visitorStats) {
      dbState.visitorStats = { ...DEFAULT_VISITOR_STATS };
    }

    const todayStr = getTodayDateStr();
    if (dbState.visitorStats.todayDate !== todayStr) {
      dbState.visitorStats.todayDate = todayStr;
      dbState.visitorStats.todayVisits = 0;
      dbState.visitorStats.todayVisitorIds = [];
    }

    const vId = typeof visitorId === 'string' && visitorId.trim() ? visitorId.trim() : `anon_${Date.now()}`;
    const isUniqueEver = !dbState.visitorStats.uniqueVisitorIds.includes(vId);
    const isUniqueToday = !dbState.visitorStats.todayVisitorIds.includes(vId);

    dbState.visitorStats.totalVisits = (dbState.visitorStats.totalVisits || 0) + 1;
    dbState.visitorStats.todayVisits = (dbState.visitorStats.todayVisits || 0) + 1;

    if (isUniqueEver) {
      dbState.visitorStats.uniqueVisitors = (dbState.visitorStats.uniqueVisitors || 0) + 1;
      dbState.visitorStats.uniqueVisitorIds.push(vId);
      if (dbState.visitorStats.uniqueVisitorIds.length > 5000) {
        dbState.visitorStats.uniqueVisitorIds = dbState.visitorStats.uniqueVisitorIds.slice(-5000);
      }
    }

    if (isUniqueToday) {
      dbState.visitorStats.todayVisitorIds.push(vId);
      if (dbState.visitorStats.todayVisitorIds.length > 2000) {
        dbState.visitorStats.todayVisitorIds = dbState.visitorStats.todayVisitorIds.slice(-2000);
      }
    }

    // Determine device type
    let detectedDevice: 'mobile' | 'desktop' | 'tablet' = 'desktop';
    const userAgent = (req.headers['user-agent'] as string) || '';
    if (device === 'mobile' || /Android|iPhone|iPod|Mobile/i.test(userAgent)) {
      detectedDevice = 'mobile';
    } else if (device === 'tablet' || /iPad|Tablet/i.test(userAgent)) {
      detectedDevice = 'tablet';
    }

    const nowIso = new Date().toISOString();
    dbState.visitorStats.lastVisitAt = nowIso;

    const newRecord: VisitorRecord = {
      id: `vis_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      timestamp: nowIso,
      path: typeof pagePath === 'string' && pagePath ? pagePath.slice(0, 100) : '/',
      deviceType: detectedDevice,
      referrer: typeof referrer === 'string' && referrer ? referrer.slice(0, 150) : undefined,
      isUnique: isUniqueEver,
    };

    if (!Array.isArray(dbState.visitorStats.recentVisitors)) {
      dbState.visitorStats.recentVisitors = [];
    }
    dbState.visitorStats.recentVisitors.unshift(newRecord);
    if (dbState.visitorStats.recentVisitors.length > 50) {
      dbState.visitorStats.recentVisitors = dbState.visitorStats.recentVisitors.slice(0, 50);
    }

    saveDatabase();

    // Firestore background sync if connected
    if (serverFirestoreDb) {
      setDoc(
        doc(serverFirestoreDb, 'settings', 'site_counter'),
        {
          totalVisits: dbState.visitorStats.totalVisits,
          uniqueVisitors: dbState.visitorStats.uniqueVisitors,
          todayVisits: dbState.visitorStats.todayVisits,
          todayDate: dbState.visitorStats.todayDate,
          lastVisitAt: dbState.visitorStats.lastVisitAt,
          updatedAt: nowIso,
        },
        { merge: true }
      ).catch(() => {});
    }

    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    const activeNow = dbState.visitorStats.recentVisitors.filter(
      (v) => new Date(v.timestamp).getTime() >= tenMinutesAgo
    ).length;

    res.json({
      success: true,
      stats: {
        totalVisits: dbState.visitorStats.totalVisits,
        uniqueVisitors: dbState.visitorStats.uniqueVisitors,
        todayVisits: dbState.visitorStats.todayVisits,
        todayDate: dbState.visitorStats.todayDate,
        lastVisitAt: dbState.visitorStats.lastVisitAt,
        activeNow: Math.max(1, activeNow),
        recentVisitors: dbState.visitorStats.recentVisitors.slice(0, 20),
      },
    });
  } catch (err: any) {
    console.error('[ANALYTICS] Error logging visit:', err);
    res.status(500).json({ error: err.message });
  }
});

// Get site counter & visitor stats
app.get('/api/analytics/stats', (req, res) => {
  try {
    if (!dbState.visitorStats) {
      dbState.visitorStats = { ...DEFAULT_VISITOR_STATS };
    }
    const todayStr = getTodayDateStr();
    if (dbState.visitorStats.todayDate !== todayStr) {
      dbState.visitorStats.todayDate = todayStr;
      dbState.visitorStats.todayVisits = 0;
      dbState.visitorStats.todayVisitorIds = [];
      saveDatabase();
    }

    const tenMinutesAgo = Date.now() - 10 * 60 * 1000;
    const recentList = dbState.visitorStats.recentVisitors || [];
    const activeNow = recentList.filter(
      (v) => new Date(v.timestamp).getTime() >= tenMinutesAgo
    ).length;

    res.json({
      success: true,
      stats: {
        totalVisits: dbState.visitorStats.totalVisits || 0,
        uniqueVisitors: dbState.visitorStats.uniqueVisitors || 0,
        todayVisits: dbState.visitorStats.todayVisits || 0,
        todayDate: dbState.visitorStats.todayDate,
        lastVisitAt: dbState.visitorStats.lastVisitAt,
        activeNow: Math.max(1, activeNow),
        recentVisitors: recentList.slice(0, 30),
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Reset or calibrate site counter (Admin only feature)
app.post('/api/analytics/reset', (req, res) => {
  try {
    const { initialVisits } = req.body || {};
    const count = typeof initialVisits === 'number' && initialVisits >= 0 ? initialVisits : 0;

    const todayStr = getTodayDateStr();
    dbState.visitorStats = {
      totalVisits: count,
      uniqueVisitors: count > 0 ? Math.round(count * 0.75) : 0,
      todayVisits: count > 0 ? Math.min(count, 5) : 0,
      todayDate: todayStr,
      uniqueVisitorIds: [],
      todayVisitorIds: [],
      lastVisitAt: new Date().toISOString(),
      recentVisitors: [],
    };
    saveDatabase();

    res.json({
      success: true,
      message: 'Site sayacı başarıyla sıfırlandı.',
      stats: {
        totalVisits: dbState.visitorStats.totalVisits,
        uniqueVisitors: dbState.visitorStats.uniqueVisitors,
        todayVisits: dbState.visitorStats.todayVisits,
        todayDate: dbState.visitorStats.todayDate,
        lastVisitAt: dbState.visitorStats.lastVisitAt,
        activeNow: 1,
        recentVisitors: [],
      },
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// SESLİ YAPAY ZEKA MÜŞTERİ TEMSİLCİSİ (VOICE AI ASSISTANT)
// ==========================================

function detectAntalyaDistrict(text: string): 'Muratpaşa' | 'Konyaaltı' | 'Kepez' | 'Lara (Muratpaşa)' {
  const lower = (text || '').toLowerCase();
  if (lower.includes('lara') || lower.includes('güzeloba') || lower.includes('örnekköy') || lower.includes('kundu') || lower.includes('barınaklar')) {
    return 'Lara (Muratpaşa)';
  }
  if (lower.includes('konyaaltı') || lower.includes('konyaalti') || lower.includes('gürsu') || lower.includes('altınkum') || lower.includes('toros') || lower.includes('uncalı') || lower.includes('uncali') || lower.includes('arapsuyu') || lower.includes('liman') || lower.includes('hurma') || lower.includes('sarısu') || lower.includes('sarisu') || lower.includes('uluç') || lower.includes('uluc') || lower.includes('molla yusuf')) {
    return 'Konyaaltı';
  }
  if (lower.includes('kepez') || lower.includes('dokuma') || lower.includes('varsak') || lower.includes('yeşilyurt') || lower.includes('yesilyurt') || lower.includes('kültür') || lower.includes('kultur') || lower.includes('şafak') || lower.includes('safak') || lower.includes('barış') || lower.includes('baris') || lower.includes('fabrikalar') || lower.includes('gülveren') || lower.includes('gulveren')) {
    return 'Kepez';
  }
  return 'Muratpaşa';
}

function parseTurkishPhoneNumber(text: string): string | null {
  if (!text) return null;
  const cleanDigits = text.replace(/\D/g, '');
  if (cleanDigits.length >= 10) {
    let num = cleanDigits;
    if (num.startsWith('90')) num = num.slice(2);
    if (!num.startsWith('0') && num.length === 10) num = '0' + num;
    if (num.length >= 11 && num.startsWith('05')) {
      return num.slice(0, 11).replace(/(\d{4})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4');
    }
  }

  const wordMap: Record<string, string> = {
    'sıfır': '0', 'sifir': '0',
    'bir': '1', 'iki': '2', 'üç': '3', 'uc': '3', 'dört': '4', 'dort': '4',
    'beş': '5', 'bes': '5', 'altı': '6', 'alti': '6', 'yedi': '7', 'sekiz': '8', 'dokuz': '9',
    'on': '1', 'yirmi': '2', 'otuz': '3', 'kırk': '4', 'kirk': '4',
    'elli': '5', 'altmış': '6', 'altmis': '6', 'yetmiş': '7', 'yetmis': '7',
    'seksen': '8', 'doksan': '9', 'yüz': '', 'yuz': ''
  };

  const tokens = text.toLowerCase().split(/[\s,.-]+/);
  let digitStr = '';
  for (const token of tokens) {
    if (wordMap[token] !== undefined) {
      digitStr += wordMap[token];
    } else if (/^\d+$/.test(token)) {
      digitStr += token;
    }
  }

  if (digitStr.length >= 10) {
    if (!digitStr.startsWith('0')) digitStr = '0' + digitStr;
    if (digitStr.length >= 11 && digitStr.startsWith('05')) {
      return digitStr.slice(0, 11).replace(/(\d{4})(\d{3})(\d{2})(\d{2})/, '$1 $2 $3 $4');
    }
  }
  return null;
}

function calculateEstimatedPrice(_fromDist: string, _toDist: string): number {
  return 200;
}

app.post('/api/ai-voice/chat', async (req, res) => {
  try {
    const { message = '', state = {} } = req.body;
    const userText = (message || '').trim();

    const currentState = {
      step: state.step || 'greeting',
      pickupAddress: state.pickupAddress || '',
      pickupDistrict: state.pickupDistrict || '',
      destAddress: state.destAddress || '',
      destDistrict: state.destDistrict || '',
      packageContent: state.packageContent || '',
      phone: state.phone || '',
      customerName: state.customerName || 'Değerli Müşterimiz',
      estimatedPrice: state.estimatedPrice || 200,
      estimatedDistanceKm: state.estimatedDistanceKm || 8,
      estimatedDurationMins: state.estimatedDurationMins || 35,
    };

    // Helper to strictly sanitize any response from asking for email or confirmation code
    const cleanCustomerServiceSpeech = (rawText: string, step?: string): { text: string; step?: string } => {
      if (!rawText) return { text: '' };
      let cleaned = rawText
        .replace(/\b(harika|acaba)\b[.,!?]?/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

      const lower = cleaned.toLowerCase();
      // Filter out any phrase attempting to ask for email or confirmation codes
      if (
        lower.includes('mail') ||
        lower.includes('e-posta') ||
        lower.includes('eposta') ||
        lower.includes('onay kodu') ||
        lower.includes('güvenlik kodu') ||
        lower.includes('doğrulama kodu') ||
        lower.includes('kodunuz') ||
        lower.includes('4 haneli') ||
        lower.includes('kodu gir') ||
        lower.includes('kodu söyle')
      ) {
        cleaned = 'Onaylıyorsanız adresinize hemen en yakın kuryeyi yönlendireceğim.';
        return { text: cleaned, step: 'confirm' };
      }

      if (cleaned.length > 0) {
        cleaned = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      }
      return { text: cleaned, step };
    };

    // If Gemini client is active, try calling Gemini 2.5 Flash with a fast 2.5s timeout
    if (geminiClient && userText) {
      try {
        const systemPrompt = `Sen Antalya Kurye (antalyateslimat.com) müşteri hizmetleri sesli temsilcisisin. Hızlı, dinamik ve profesyonel bir erkek müşteri temsilcisi olarak konuşursun.
Görevin sesli olarak kullanıcıyla konuşup Antalya içinde moto kurye yönlendirmektir.
Sipariş Adımları:
1. Alış Adresi (Nereden alınacak?)
2. Teslimat Adresi (Nereye götürülecek?)
3. Paket İçeriği (Paketin içeriği nedir?)
4. İletişim Telefonu (05XX XXX XX XX)
5. Onay ('Onaylıyorsanız adresinize hemen en yakın kuryeyi yönlendireceğim.')

KESİNLİKLE UYULMASI GEREKEN ZORUNLU KURALLAR:
- ASLA VE KESİNLİKLE e-posta (email, mail adresi) İSTEME! E-posta sormak KESİNLİKLE YASAKTIR.
- ASLA VE KESİNLİKLE onay kodu, güvenlik kodu, doğrulama kodu, SMS kodu veya PIN kodu SORMAMA VE İSTEMEME! Kod sormak KESİNLİKLE YASAKTIR.
- Telefon numarası alındıktan sonra başka hiçbir şey sorma! Doğrudan sadece şunu söyle: 'Onaylıyorsanız adresinize hemen en yakın kuryeyi yönlendireceğim.' ve step: 'confirm' yap.
- Onay aşamasında kullanıcı 'evet', 'onaylıyorum', 'tamam', 'çağır', 'gönder' gibi bir onay verirse doğrudan: 'Siparişiniz oluşturuldu, en yakın kuryemiz hemen yönlendirildi. Sizi müşteri panelinize aktarıyorum, iyi günler dilerim!' de, shouldCreateOrder: true ve step: 'completed' yap.
- 'nöbetçi' kelimesini asla kullanma, sadece 'kurye' de.
- 'harika', 'acaba' kelimelerini KESİNLİKLE kullanma! Doğrudan, profesyonel, net ve kibar konuş.
- Açılış sorusu: 'Adresinize hemen kurye gönderebilirim. Paketiniz nereden, hangi mahalle veya adresten alınacak?'
- Alış adresi alındıktan sonra sadece şunu sor: 'Paketiniz nereye, hangi adrese teslim edilecek?' (kesinlikle adres tekrarı yapma).
- Teslimat adresi alındıktan sonra kesinlikle sadece şunu sor: 'Paketinizin içeriği nedir?'
- Paket içeriği sorulduktan sonra 'anladım' deme, içeriği tekrarlama! Doğrudan sadece şunu sor: 'Kuryemizin size ulaşabilmesi ve takip SMS'i için telefon numaranız nedir?'
- Onay aşamasında sipariş özetindeki detayları okuma! Sadece şunu söyle: 'Onaylıyorsanız adresinize hemen en yakın kuryeyi yönlendireceğim.'
Antalya ilçeleri: Muratpaşa, Konyaaltı, Kepez, Lara (Muratpaşa).

Şu anki durum: ${JSON.stringify(currentState)}
Kullanıcının son söylediği: "${userText}"

JSON formatında yanıt ver:
{
  "replyText": "Kullanıcıya sesli söylenecek samimi, profesyonel Türkçe cümle",
  "step": "ask_pickup" | "ask_destination" | "ask_package_content" | "ask_phone" | "confirm" | "completed",
  "pickupAddress": "adres metni veya mevcut",
  "pickupDistrict": "Muratpaşa" | "Konyaaltı" | "Kepez" | "Lara (Muratpaşa)",
  "destAddress": "adres metni veya mevcut",
  "destDistrict": "Muratpaşa" | "Konyaaltı" | "Kepez" | "Lara (Muratpaşa)",
  "packageContent": "paket içeriği veya mevcut",
  "phone": "05XX XXX XX XX veya mevcut",
  "shouldCreateOrder": true | false
}`;

        // Fast 2.5s timeout promise so user never experiences any delay or lag
        const geminiPromise = geminiClient.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: systemPrompt,
          config: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        });

        const timeoutPromise = new Promise<null>((_, reject) =>
          setTimeout(() => reject(new Error('Gemini timeout')), 2500)
        );

        const geminiRes: any = await Promise.race([geminiPromise, timeoutPromise]);

        const rawJson = geminiRes?.text?.trim() || '';
        if (rawJson) {
          const parsed = JSON.parse(rawJson);
          let targetStep = parsed.step || currentState.step;
          if (targetStep === 'ask_email' || targetStep === 'ask_code') {
            targetStep = 'confirm';
          }
          const sanitized = cleanCustomerServiceSpeech(parsed.replyText, targetStep);
          if (sanitized.step) {
            targetStep = sanitized.step;
          }

          return res.json({
            success: true,
            replyText: sanitized.text,
            state: {
              step: targetStep,
              pickupAddress: parsed.pickupAddress || currentState.pickupAddress,
              pickupDistrict: parsed.pickupDistrict || currentState.pickupDistrict || 'Muratpaşa',
              destAddress: parsed.destAddress || currentState.destAddress,
              destDistrict: parsed.destDistrict || currentState.destDistrict || 'Muratpaşa',
              packageContent: parsed.packageContent || currentState.packageContent,
              phone: parsed.phone || currentState.phone,
              customerName: currentState.customerName,
              estimatedPrice: calculateEstimatedPrice(parsed.pickupDistrict || 'Muratpaşa', parsed.destDistrict || 'Muratpaşa'),
              estimatedDistanceKm: 10,
              estimatedDurationMins: 35,
            },
            shouldCreateOrder: Boolean(parsed.shouldCreateOrder) || targetStep === 'completed',
          });
        }
      } catch (geminiErr: any) {
        console.warn('[GEMINI AI CHAT FALLBACK TO DETERMINISTIC ENGINE]', geminiErr.message);
      }
    }

    // Deterministic Instant Turkish Conversational Engine (0ms Delay, 100% Reliable)
    const lower = userText.toLowerCase();
    let replyText = '';
    let shouldCreateOrder = false;

    // Check for negation or reset
    if (lower.includes('iptal') || lower.includes('vazgeçtim') || lower.includes('kapat')) {
      return res.json({
        success: true,
        replyText: 'Talebiniz iptal edildi. Yeni bir kurye çağırmak isterseniz mikrofona dokunarak bana seslenebilirsiniz. İyi günler dilerim!',
        state: { ...currentState, step: 'greeting' },
        shouldCreateOrder: false,
      });
    }

    // Step 1: Greeting or Pickup Address
    if (!userText || currentState.step === 'greeting' || currentState.step === 'ask_pickup') {
      if (!currentState.pickupAddress && !userText) {
        replyText = 'Adresinize hemen kurye gönderebilirim. Paketiniz nereden, hangi mahalle veya adresten alınacak?';
        currentState.step = 'ask_pickup';
      } else if (!currentState.pickupAddress && userText) {
        currentState.pickupAddress = userText;
        currentState.pickupDistrict = detectAntalyaDistrict(userText);
        currentState.step = 'ask_destination';
        replyText = 'Paketiniz nereye, hangi adrese teslim edilecek?';
      } else {
        currentState.step = 'ask_destination';
        replyText = 'Paketiniz nereye, hangi adrese teslim edilecek?';
      }
    }
    // Step 2: Destination Address -> Then Ask Package Content
    else if (currentState.step === 'ask_destination') {
      if (!currentState.destAddress) {
        currentState.destAddress = userText;
        currentState.destDistrict = detectAntalyaDistrict(userText);
      }
      currentState.step = 'ask_package_content';
      replyText = 'Paketinizin içeriği nedir?';
    }
    // Step 3: Package Content -> Then Ask Phone Number (Do NOT repeat content or say Anladım)
    else if (currentState.step === 'ask_package_content') {
      currentState.packageContent = userText.trim();
      currentState.step = 'ask_phone';
      replyText = 'Kuryemizin size kolayca ulaşabilmesi için telefon numaranızı öğrenebilir miyim?';
    }
    // Step 4: Phone Number -> Direct Confirmation (Email verification removed)
    else if (currentState.step === 'ask_phone') {
      const extractedPhone = parseTurkishPhoneNumber(userText);
      if (extractedPhone) {
        currentState.phone = extractedPhone;
      } else if (userText.replace(/\D/g, '').length >= 7) {
        currentState.phone = userText.trim();
      } else {
        currentState.phone = '0500 000 00 00';
      }

      currentState.estimatedPrice = calculateEstimatedPrice(currentState.pickupDistrict, currentState.destDistrict);
      currentState.step = 'confirm';
      replyText = 'Bilgilerinizi aldım. Onaylıyorsanız adresinize hemen en yakın kuryeyi yönlendireceğim.';
    }
    // Step 5: Confirmation (Direct voice or button confirmation)
    else if (currentState.step === 'confirm' || currentState.step === 'ask_email' || currentState.step === 'ask_code') {
      currentState.step = 'confirm';
      const positiveWords = ['evet', 'onay', 'onaylıyorum', 'onayliyorum', 'tamam', 'tamamdır', 'tamamdir', 'olur', 'gönder', 'gonder', 'çağır', 'cagir', 'gelsin', 'yolla'];
      const isPositive = positiveWords.some((w) => lower.includes(w));

      if (isPositive) {
        shouldCreateOrder = true;
        currentState.step = 'completed';
        replyText = 'Siparişiniz oluşturuldu, en yakın kuryemiz hemen yönlendirildi. Sizi müşteri panelinize aktarıyorum, iyi günler dilerim!';
      } else {
        replyText = 'Anladım. Değiştirmek istediğiniz bilgiyi söyleyebilir ya da onaylıyorsanız "Evet" diyebilirsiniz.';
      }
    } else {
      replyText = 'Siparişiniz başarıyla alındı. Yeni bir kurye talebi için dilediğiniz zaman bana seslenebilirsiniz.';
    }

    // Strict sanitize: eliminate any occurrence of 'harika', 'acaba', or email/code requests
    const sanitized = cleanCustomerServiceSpeech(replyText, currentState.step);
    replyText = sanitized.text;
    if (sanitized.step) {
      currentState.step = sanitized.step;
    }

    res.json({
      success: true,
      replyText,
      state: currentState,
      shouldCreateOrder,
    });
  } catch (err: any) {
    console.error('[AI VOICE CHAT ERROR]', err);
    res.status(500).json({ error: err.message || 'Sesli asistan hatası' });
  }
});

// Endpoint to send 4-digit security code via email
app.post('/api/ai-voice/send-code', async (req, res) => {
  try {
    const { email, code, orderSummary } = req.body || {};
    if (!email || !code) {
      return res.status(400).json({ error: 'E-posta ve güvenlik kodu zorunludur.' });
    }

    const cleanEmail = String(email).trim().toLowerCase();
    const cleanCode = String(code).trim();

    const subject = `Antalya Kurye - 4 Haneli Güvenlik Kodunuz: ${cleanCode}`;
    const textContent = `Sayın Müşterimiz,\n\nMüşteri hizmetleri sesli asistanımız üzerinden oluşturduğunuz kurye talebini onaylamak için 4 haneli güvenlik kodunuz: ${cleanCode}\n\nBu kod 10 dakika süreyle geçerlidir.\n\nAntalya Şehir İçi Moto Kurye Teslimat 7/24`;

    const htmlContent = `
      <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; background: #021a14; color: #f8fafc; border-radius: 16px; border: 1px solid #059669; padding: 24px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <h2 style="color: #34d399; margin: 0; font-size: 22px;">🛵 Antalya Kurye</h2>
          <p style="color: #94a3b8; font-size: 13px; margin: 4px 0 0;">7/24 Şehir İçi Hızlı Moto Kurye Hizmeti</p>
        </div>
        <div style="background: #032d23; border: 1px solid #10b981; border-radius: 12px; padding: 20px; text-align: center; margin-bottom: 20px;">
          <p style="color: #a7f3d0; font-size: 14px; margin: 0 0 10px;">Sesli asistan kurye talebinizi onaylamak için 4 haneli güvenlik kodunuz:</p>
          <div style="font-size: 38px; font-weight: 900; letter-spacing: 10px; color: #fbbf24; background: #011611; padding: 12px 24px; border-radius: 10px; display: inline-block; border: 2px dashed #f59e0b;">
            ${cleanCode}
          </div>
          <p style="color: #94a3b8; font-size: 12px; margin: 10px 0 0;">Bu kod 10 dakika süreyle geçerlidir.</p>
        </div>
        ${orderSummary ? `
        <div style="background: #011611; border-radius: 10px; padding: 14px; font-size: 13px; margin-bottom: 16px; color: #cbd5e1;">
          <div style="margin-bottom: 6px;"><strong style="color: #34d399;">📍 Alış:</strong> ${orderSummary.pickup || 'Belirtildi'}</div>
          <div style="margin-bottom: 6px;"><strong style="color: #fbbf24;">🏁 Teslim:</strong> ${orderSummary.destination || 'Belirtildi'}</div>
          <div><strong style="color: #a7f3d0;">💰 Ücret:</strong> ${orderSummary.price || 200} TL</div>
        </div>` : ''}
        <p style="font-size: 12px; color: #64748b; text-align: center; margin: 0;">Bu işlemi siz başlatmadıysanız bu e-postayı dikkate almayınız.</p>
      </div>
    `;

    // Direct high-reliability SSL dispatch via port 465
    const senderUser = (dbState.smtpConfig?.user || process.env.SMTP_USER || process.env.GMAIL_USER || 'kuryeantalyam@gmail.com').trim();
    const senderPass = (dbState.smtpConfig?.pass || process.env.SMTP_PASS || process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
    const directTransporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      port: 465,
      secure: true,
      auth: { user: senderUser, pass: senderPass },
      tls: { rejectUnauthorized: false },
      connectionTimeout: 10000,
    });

    const info = await directTransporter.sendMail({
      from: `"Antalya Şehir İçi Teslimat 7/24" <${senderUser}>`,
      to: cleanEmail,
      replyTo: 'kuryeantalyam@gmail.com',
      subject,
      text: textContent,
      html: htmlContent,
      priority: 'high',
    });

    console.log(`[AI VOICE CODE REAL DISPATCH] ✅ Sent code ${cleanCode} to ${cleanEmail}. MessageId: ${info.messageId}`);
    return res.json({ success: true, message: `${cleanEmail} adresine 4 haneli güvenlik kodu gönderildi.` });
  } catch (err: any) {
    console.error('[AI VOICE SEND CODE ERROR]', err?.message);
    return res.status(500).json({ error: 'Kod gönderilemedi: ' + err?.message });
  }
});

// Endpoint to directly create order from Voice AI Assistant
app.post('/api/ai-voice/create-order', (req, res) => {
  try {
    const { pickupAddress, pickupDistrict, destAddress, destDistrict, packageContent, phone, customerName, price = 200 } = req.body;

    if (!pickupAddress || !destAddress) {
      return res.status(400).json({ error: 'Alım ve teslim adresleri zorunludur.' });
    }

    const cleanFrom = pickupDistrict || detectAntalyaDistrict(pickupAddress);
    const cleanTo = destDistrict || detectAntalyaDistrict(destAddress);
    const cleanPhone = phone || '0500 000 00 00';
    const cleanName = customerName || 'Sesli Asistan Müşterisi';

    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderId = `req-voice-${Date.now()}`;
    const trackingCode = `ANT-V${randomSuffix}`;

    const newRequest: any = {
      id: orderId,
      trackingCode,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      sender: {
        district: cleanFrom,
        neighborhood: '',
        addressDetail: pickupAddress,
        contactName: cleanName,
        contactPhone: cleanPhone,
        lat: 36.8860,
        lng: 30.7065,
      },
      receiver: {
        district: cleanTo,
        neighborhood: '',
        addressDetail: destAddress,
        contactName: 'Alıcı',
        contactPhone: cleanPhone,
        lat: 36.8732,
        lng: 30.6384,
      },
      packageType: 'other',
      packageName: packageContent ? `Sesli Kurye: ${packageContent}` : 'Sesli Asistan Acil Paket',
      packageWeightKg: 1,
      urgency: 'express_vip',
      price: Number(price) || 200,
      courierEarnings: Number(price) || 200,
      paymentMethod: 'gonderici_odemeli',
      isPaid: false,
      isVoiceOrder: true,
      status: 'pending_admin',
      noteForCourier: `[🎙️ Sesli Kurye Talebi] İçerik: ${packageContent || 'Belirtilmedi'}. 30-45 Dk Acil Kurye. Müşteri Tel: ${cleanPhone}`,
      estimatedDistanceKm: 10,
      estimatedDurationMins: 35,
    };

    dbState.requests.unshift(newRequest);
    saveDatabase();

    if (serverFirestoreDb) {
      setDoc(doc(serverFirestoreDb, 'delivery_requests', newRequest.id), JSON.parse(JSON.stringify(newRequest)), { merge: true })
        .catch((e) => console.warn('[FIRESTORE VOICE ORDER ERR]', e.message));
    }

    res.json({
      success: true,
      message: 'Sesli sipariş başarıyla yönetici onayına iletildi.',
      order: newRequest,
      trackingCode: newRequest.trackingCode,
    });
  } catch (err: any) {
    console.error('[AI VOICE CREATE ORDER ERR]', err);
    res.status(500).json({ error: err.message || 'Sipariş oluşturulamadı.' });
  }
});

// High-Definition Realistic Turkish Voice Endpoint (Multi-engine: Gemini TTS + Google Neural Speech + EdgeTTS)
interface CachedTtsAudio {
  buffer: Buffer;
  mimeType: string;
}
const ttsAudioCache = new Map<string, CachedTtsAudio>();

// Fallback Engine: Fast, reliable Google Neural Speech (Returns MP3 audio/mpeg)
async function fetchGoogleTts(text: string): Promise<Buffer> {
  const chunks: string[] = [];
  if (text.length <= 180) {
    chunks.push(text);
  } else {
    const parts = text.split(/(?<=[.?!,;:])\s+/);
    let cur = '';
    for (const p of parts) {
      if ((cur + ' ' + p).trim().length <= 180) {
        cur = (cur + ' ' + p).trim();
      } else {
        if (cur) chunks.push(cur);
        cur = p;
      }
    }
    if (cur) chunks.push(cur);
  }

  const buffers = await Promise.all(
    chunks.map(
      (chunk) =>
        new Promise<Buffer>((resolve, reject) => {
          const url =
            'https://translate.google.com/translate_tts?ie=UTF-8&q=' +
            encodeURIComponent(chunk) +
            '&tl=tr&client=tw-ob';
          https
            .get(
              url,
              { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' } },
              (res) => {
                if (res.statusCode !== 200) {
                  return reject(new Error('Google TTS status ' + res.statusCode));
                }
                const data: Buffer[] = [];
                res.on('data', (c) => data.push(c));
                res.on('end', () => resolve(Buffer.concat(data)));
              }
            )
            .on('error', reject);
        })
    )
  );
  return Buffer.concat(buffers);
}

// Engine 1: Gemini 3.8 Flash Lite TTS via @google/genai SDK (gemini-api skill)
async function generateGeminiTtsAudio(
  text: string,
  voiceParam: string
): Promise<{ buffer: Buffer; mimeType: string; engine: string } | null> {
  if (!geminiClient) return null;
  try {
    // 'Puck' delivers a warm, lively, natural conversational male tone (unlike heavy/slow 'Fenrir')
    const voiceName = voiceParam === 'female' ? 'Kore' : 'Puck';
    const response = await geminiClient.models.generateContent({
      model: 'gemini-3.8-flash-lite-tts',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text,
              speechMetadata: {
                style:
                  voiceParam === 'female'
                    ? 'Warm, natural, friendly Turkish female customer service representative speaking fluently at a brisk, lively everyday conversational pace.'
                    : 'Warm, natural, friendly Turkish male customer service representative speaking fluently at a brisk, lively everyday conversational pace with natural intonation, never slow or robotic.',
              },
            },
          ],
        },
      ] as any,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
      },
    });

    const parts = response.candidates?.[0]?.content?.parts || [];
    const audioPart = parts.find((p: any) => p?.inlineData?.data);
    const base64Audio = audioPart?.inlineData?.data;
    if (base64Audio) {
      const mimeType = audioPart?.inlineData?.mimeType || 'audio/wav';
      return {
        buffer: Buffer.from(base64Audio, 'base64'),
        mimeType,
        engine: 'gemini',
      };
    }
  } catch (err: any) {
    console.warn('[GEMINI TTS] Fallback to secondary TTS engine:', err?.message || err);
  }
  return null;
}

// Engine 2: Edge Neural TTS (@andresaya/edge-tts with v2 endpoint, Sec-MS-GEC, and 1 transient retry)
async function generateEdgeTtsAudio(
  text: string,
  voiceName: string,
  pitch: string = '+0Hz',
  rate: string = '+14%'
): Promise<Buffer | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const tts = new EdgeTTS();
      await tts.synthesize(text, voiceName, {
        rate,
        pitch,
        outputFormat: 'audio-24khz-96kbitrate-mono-mp3',
      });
      const buf = tts.toBuffer();
      if (buf && buf.length > 100) {
        return buf;
      }
    } catch (err: any) {
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 420));
        continue;
      }
      console.debug('[EDGE TTS NOTICE] EdgeTTS unavailable (will use fallback TTS):', err?.message);
    }
  }
  return null;
}

app.get('/api/ai-voice/tts', async (req, res) => {
  try {
    const rawText = String(req.query.text || '').trim();
    const voiceParam = String(req.query.voice || '').toLowerCase();
    const voiceName = voiceParam === 'female' ? 'tr-TR-EmelNeural' : 'tr-TR-AhmetNeural';
    // Keep pitch at +0Hz to avoid metallic robotic distortion; use brisk +14% conversational pace
    const pitch = '+0Hz';
    const rate = voiceParam === 'female' ? '+13%' : '+14%';

    if (!rawText) {
      return res.status(400).send('Text parameter is required');
    }

    // Clean and normalize for smooth, continuous natural Turkish speech
    let s = rawText;
    s = s.replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA00}-\u{1FA6F}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '');
    s = s.replace(/[#*•_~`]/g, '');
    s = s.replace(/\bTL\b/gi, 'lira');
    s = s.replace(/\btl\b/gi, 'lira');
    s = s.replace(/\bDk\b/gi, 'dakika');
    s = s.replace(/\bdk\b/gi, 'dakika');
    s = s.replace(/\bCad\./gi, 'Caddesi');
    s = s.replace(/\bMah\./gi, 'Mahallesi');
    s = s.replace(/\bSok\./gi, 'Sokağı');
    s = s.replace(/\bNo:\s*(\d+)/gi, 'numara $1');
    s = s.replace(/ANT-V(\d+)/gi, (m, d) => 'A N T V ' + d.split('').join(' '));
    s = s.replace(/\s*,\s*/g, ', ');
    s = s.replace(/\s+/g, ' ');
    const cleanSpeech = s.trim();

    if (!cleanSpeech) {
      return res.status(400).send('No speakable text');
    }

    const cacheKey = `${voiceName}:${pitch}:${rate}:${cleanSpeech.toLowerCase()}:v9_natural_male_ahmet`;
    if (ttsAudioCache.has(cacheKey)) {
      const cached = ttsAudioCache.get(cacheKey)!;
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('Content-Length', cached.buffer.length);
      res.setHeader('X-TTS-Engine', (cached as any).engine || 'edge');
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
      return res.send(cached.buffer);
    }

    let audioResult: (CachedTtsAudio & { engine?: string }) | null = null;

    // 1. Primary: Gemini 3.8 Flash Lite TTS (natural brisk Turkish male voice: Puck)
    if (geminiClient) {
      const geminiResult = await generateGeminiTtsAudio(cleanSpeech, voiceParam);
      if (geminiResult) {
        audioResult = geminiResult;
      }
    }

    // 2. Secondary: Edge Neural TTS (tr-TR-AhmetNeural, natural pitch +0Hz, brisk +14%)
    if (!audioResult) {
      const edgeBuf = await generateEdgeTtsAudio(cleanSpeech, voiceName, pitch, rate);
      if (edgeBuf) {
        audioResult = { buffer: edgeBuf, mimeType: 'audio/mpeg', engine: 'edge' };
      }
    }

    // 3. Last-resort fallback: Google TTS
    if (!audioResult) {
      const googleBuf = await fetchGoogleTts(cleanSpeech);
      if (googleBuf && googleBuf.length > 0) {
        audioResult = { buffer: googleBuf, mimeType: 'audio/mpeg', engine: 'google-fallback' };
      }
    }

    if (!audioResult) {
      throw new Error('All TTS generation providers returned empty audio');
    }

    // Only cache high-quality neural audio (gemini or edge), never permanently cache google-fallback
    if (audioResult.engine !== 'google-fallback') {
      if (ttsAudioCache.size > 300) {
        const firstKey = ttsAudioCache.keys().next().value;
        if (firstKey) ttsAudioCache.delete(firstKey);
      }
      ttsAudioCache.set(cacheKey, audioResult);
      res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }

    res.setHeader('Content-Type', audioResult.mimeType);
    res.setHeader('Content-Length', audioResult.buffer.length);
    res.setHeader('X-TTS-Engine', audioResult.engine || 'unknown');
    res.send(audioResult.buffer);
  } catch (err: any) {
    console.warn('[AI VOICE TTS NOTICE] Using fallback synthesis:', err?.message);
    try {
      // Emergency fallback: generate short friendly audio so client never gets an error
      const emergencyBuf = await fetchGoogleTts('Tamam, sizi dinliyorum.');
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Content-Length', emergencyBuf.length);
      res.setHeader('X-TTS-Engine', 'google-fallback');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(emergencyBuf);
    } catch {
      res.status(200).json({ error: 'TTS audio could not be generated' });
    }
  }
});

// ==========================================
// APK & MOBILE APP DISTRIBUTION
// ==========================================
// Customer Courier Request APK (Antalya Kurye Çağır - Google Play Store Ready)
app.get(
  [
    '/api/download-customer-apk',
    '/downloads/Antalya-Kurye-Cagir.apk',
    '/downloads/antalya-kurye-cagir.apk',
    '/downloads/Antalya-Kurye-Cagir-PlayStore.apk',
  ],
  (req, res) => {
    const possiblePaths = [
      path.join(process.cwd(), 'public', 'downloads', 'Antalya-Kurye-Cagir.apk'),
      path.join(process.cwd(), 'dist', 'downloads', 'Antalya-Kurye-Cagir.apk'),
    ];
    let apkPath = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        apkPath = p;
        break;
      }
    }

    if (!apkPath) {
      return res.status(404).send('Antalya Kurye Çağır APK dosyası hazırlanıyor, lütfen birkaç saniye sonra tekrar deneyiniz.');
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Antalya-Kurye-Cagir.apk"');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(apkPath);
  }
);

app.get('/api/customer-apk-info', (req, res) => {
  const apkPath = path.join(process.cwd(), 'public', 'downloads', 'Antalya-Kurye-Cagir.apk');
  let sizeMb = '0.30 MB';
  let exists = false;
  if (fs.existsSync(apkPath)) {
    exists = true;
    const stats = fs.statSync(apkPath);
    sizeMb = (stats.size / (1024 * 1024)).toFixed(2) + ' MB';
  }
  res.json({
    success: true,
    name: 'Antalya Kurye Çağır APK',
    packageName: 'com.antalyakurye.cagir',
    version: '1.0.0',
    versionCode: 1,
    size: sizeMb,
    exists,
    downloadUrl: '/downloads/Antalya-Kurye-Cagir.apk',
    directApiUrl: '/api/download-customer-apk',
    playStoreReady: true,
    releaseDate: '2026-10-06',
    permissions: [
      'INTERNET (Canlı Kurye Çağırma ve Radar Takip)',
      'ACCESS_NETWORK_STATE (Ağ Durumu Kontrolü)',
      'POST_NOTIFICATIONS (Kurye Geldi ve Teslimat Durumu Bildirimleri)',
      'ACCESS_FINE_LOCATION (Tek Dokunuşla Adres ve Konum Bulma)',
      'VIBRATE (Durum Güncelleme Titreşimi)',
    ],
  });
});

app.get(
  [
    '/api/download-admin-apk',
    '/downloads/Antalya-Yonetim.apk',
    '/downloads/antalya-yonetim.apk',
    '/downloads/Antalya-Kurye-Yonetim.apk',
  ],
  (req, res) => {
    const possiblePaths = [
      path.join(process.cwd(), 'public', 'downloads', 'Antalya-Yonetim.apk'),
      path.join(process.cwd(), 'dist', 'downloads', 'Antalya-Yonetim.apk'),
    ];
    let apkPath = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        apkPath = p;
        break;
      }
    }

    if (!apkPath) {
      return res.status(404).send('Yönetim APK dosyası hazırlanıyor, lütfen birkaç saniye sonra tekrar deneyiniz.');
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Antalya-Yonetim.apk"');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(apkPath);
  }
);

app.get('/api/admin-apk-info', (req, res) => {
  const apkPath = path.join(process.cwd(), 'public', 'downloads', 'Antalya-Yonetim.apk');
  let sizeMb = '0.29 MB';
  let exists = false;
  if (fs.existsSync(apkPath)) {
    exists = true;
    const stats = fs.statSync(apkPath);
    sizeMb = (stats.size / (1024 * 1024)).toFixed(2) + ' MB';
  }
  res.json({
    success: true,
    name: 'Antalya Kurye Yönetim APK',
    version: '1.5.0',
    versionCode: 15,
    size: sizeMb,
    exists,
    downloadUrl: '/downloads/Antalya-Yonetim.apk',
    directApiUrl: '/api/download-admin-apk',
    releaseDate: '2026-09-30',
    permissions: [
      'POST_NOTIFICATIONS (Anlık Yönetici Onay Bildirimi)',
      'VIBRATE (Acil Talep Titreşimi)',
      'WAKE_LOCK (Ekran Kapalıyken Sesli Çağrı ve Uyanma)',
      'INTERNET (7/24 Kesintisiz Yönetim Senkronizasyonu)',
    ],
  });
});

app.get(
  [
    '/api/download-apk',
    '/downloads/Antalya-Kurye-Talep-Havuzu.apk',
    '/downloads/antalya-kurye-talep-havuzu.apk',
  ],
  (req, res) => {
    const possiblePaths = [
      path.join(process.cwd(), 'public', 'downloads', 'Antalya-Kurye-Talep-Havuzu.apk'),
      path.join(process.cwd(), 'dist', 'downloads', 'Antalya-Kurye-Talep-Havuzu.apk'),
    ];
    let apkPath = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        apkPath = p;
        break;
      }
    }

    if (!apkPath) {
      return res.status(404).send('APK dosyası hazırlanıyor, lütfen birkaç saniye sonra tekrar deneyiniz.');
    }

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="Antalya-Kurye-Talep-Havuzu.apk"');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(apkPath);
  }
);

app.get(
  [
    '/api/download-zip',
    '/downloads/Antalya-Kurye-Uygulama.zip',
    '/downloads/antalya-kurye-uygulama.zip',
  ],
  (req, res) => {
    const possiblePaths = [
      path.join(process.cwd(), 'public', 'downloads', 'Antalya-Kurye-Uygulama.zip'),
      path.join(process.cwd(), 'dist', 'downloads', 'Antalya-Kurye-Uygulama.zip'),
    ];
    let zipPath = '';
    for (const p of possiblePaths) {
      if (fs.existsSync(p)) {
        zipPath = p;
        break;
      }
    }

    if (!zipPath) {
      return res.status(404).send('ZIP paketi hazırlanıyor, lütfen birkaç saniye sonra tekrar deneyiniz.');
    }

    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Antalya-Kurye-Uygulama.zip"');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    res.sendFile(zipPath);
  }
);

app.get('/api/apk-info', (req, res) => {
  const apkPath = path.join(process.cwd(), 'public', 'downloads', 'Antalya-Kurye-Talep-Havuzu.apk');
  let sizeMb = '0.12 MB';
  let exists = false;
  if (fs.existsSync(apkPath)) {
    exists = true;
    const stats = fs.statSync(apkPath);
    sizeMb = (stats.size / (1024 * 1024)).toFixed(2) + ' MB';
  }
  res.json({
    success: true,
    name: 'Antalya Kurye Talep Havuzu',
    version: '1.3.0',
    versionCode: 13,
    size: sizeMb,
    exists,
    downloadUrl: '/downloads/Antalya-Kurye-Talep-Havuzu.apk',
    directApiUrl: '/api/download-apk',
    releaseDate: '2026-09-26',
    permissions: [
      'POST_NOTIFICATIONS (Anlık Yeni Talep Bildirimi)',
      'VIBRATE (Acil Çağrı Titreşimi)',
      'WAKE_LOCK (Ekran Kapalıyken Bildirim Alma)',
      'ACCESS_FINE_LOCATION (Haritada Canlı Konum Takibi)',
      'INTERNET (7/24 Kesintisiz Sunucu & Havuz Senkronizasyonu)',
    ],
  });
});

// ==========================================
// VITE MIDDLEWARE & STATIC SERVING
// ==========================================

let viteServerInstance: any = null;
const viteInitPromise =
  process.env.NODE_ENV !== 'production'
    ? createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      })
        .then((vite) => {
          viteServerInstance = vite;
          console.log('[VITE] Vite dev middleware loaded and active.');
          return vite;
        })
        .catch((err) => {
          console.error('[VITE INIT ERROR]', err);
          return null;
        })
    : null;

if (process.env.NODE_ENV !== 'production') {
  app.use(async (req, res, next) => {
    try {
      // If an unexpected non-API POST/PUT/DELETE arrives (e.g. form submission), redirect to GET / to prevent blank screen
      if (req.method !== 'GET' && req.method !== 'HEAD' && !req.path.startsWith('/api')) {
        return res.redirect(303, '/');
      }

      if (viteServerInstance) {
        return viteServerInstance.middlewares(req, res, next);
      }
      const vite = await viteInitPromise;
      if (vite) {
        return vite.middlewares(req, res, next);
      }
      next();
    } catch (err) {
      next(err);
    }
  });
} else {
  const distPath = path.join(process.cwd(), 'dist');
  app.use(
    express.static(distPath, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('index.html') || filePath.endsWith('sw.js') || filePath.endsWith('registerSW.js')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    })
  );
  app.all('*', (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD' && !req.path.startsWith('/api')) {
      return res.redirect(303, '/');
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SERVER] Antalya Kurye Express server running on port ${PORT}`);
});

server.on('error', (err: any) => {
  if (err && err.code === 'EADDRINUSE') {
    console.warn(`[SERVER WARNING] Port ${PORT} temporarily busy, retrying in 1000ms...`);
    setTimeout(() => {
      try {
        server.close();
      } catch {}
      server.listen(PORT, '0.0.0.0');
    }, 1000);
    return;
  }
  console.error('[SERVER ERROR]', err);
});

process.on('SIGTERM', () => {
  console.log('[SERVER] SIGTERM received, closing server...');
  try {
    server.close(() => process.exit(0));
  } catch {
    process.exit(0);
  }
});

process.on('SIGINT', () => {
  console.log('[SERVER] SIGINT received, closing server...');
  try {
    server.close(() => process.exit(0));
  } catch {
    process.exit(0);
  }
});

