import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import confetti from 'canvas-confetti';
import { CourierInfo, DeliveryRequest, DeliveryStatus, DistrictName, UserAccount, UserRole, VisitorStats } from '../types';
import { INITIAL_COURIERS, INITIAL_REQUESTS, INITIAL_USERS } from '../data/mockData';
import { calculateDeliveryEstimate } from '../data/antalyaDistricts';
import { playAcceptSound, playNewOrderSound, playSuccessSound } from '../utils/audio';
import {
  dispatchOrderStatusNotification,
  getNotificationPermission,
  requestNotificationPermission,
  dismissApkForegroundNotificationOnLogout,
} from '../services/notificationService';
import {
  subscribeToDeliveryRequests,
  subscribeToUsers,
  subscribeToSiteCounter,
  updateSiteCounterInFirestore,
  saveRequestToFirestore,
  updateRequestInFirestore,
  saveUserToFirestore,
  deleteUserFromFirestore,
  requestPasswordResetViaFirestore,
  enqueueEmailToFirestore,
} from '../services/firestoreService';

interface DeliveryContextType {
  // Users & Auth
  currentUser: UserAccount;
  users: UserAccount[];
  courierUsers: UserAccount[];
  customerUsers: UserAccount[];
  switchUser: (userId: string) => void;
  setCurrentUser: (user: UserAccount) => void;
  loginUser: (identifier: string, passwordInput?: string, expectedRole?: 'customer' | 'courier' | 'admin') => { success: boolean; user?: UserAccount; message?: string };
  login: (identifier: string, passwordInput?: string, expectedRole?: 'customer' | 'courier' | 'admin') => { success: boolean; user?: UserAccount; message?: string };
  registerCustomer: (data: { name: string; phone: string; email: string; district?: DistrictName; address?: string; company?: string; password?: string }) => { success: boolean; message?: string; user?: UserAccount };
  registerCourier: (data: { name: string; phone: string; email: string; vehicle?: string; password?: string }) => { success: boolean; message?: string; user?: UserAccount };
  switchRole: (role: UserRole) => void;
  registerUser: (userData: Omit<UserAccount, 'id' | 'createdAt' | 'totalOrders' | 'totalEarnings'>) => UserAccount;
  updateCurrentUserProfile: (data: Partial<UserAccount>) => void;
  logout: () => void;
  addCourier: (data: { name: string; phone: string; email: string; password?: string; district?: DistrictName }) => UserAccount;
  deleteCourier: (courierId: string) => void;
  updateCourier: (courierId: string, data: Partial<UserAccount>) => void;
  addCustomer: (data: { name: string; phone: string; email: string; password?: string; district?: DistrictName; address?: string; companyName?: string }) => UserAccount;
  deleteCustomer: (customerId: string) => void;
  updateCustomer: (customerId: string, data: Partial<UserAccount>) => void;
  isImpersonating: boolean;
  returnToAdmin: () => void;

  // Auth Modal Controls
  isAuthModalOpen: boolean;
  setIsAuthModalOpen: (open: boolean) => void;
  authModalTab: 'login' | 'register' | 'courier_login' | 'courier_register' | 'forgot_password' | 'courier_forgot_password';
  setAuthModalTab: (tab: 'login' | 'register' | 'courier_login' | 'courier_register' | 'forgot_password' | 'courier_forgot_password') => void;
  authModalNotice: string | null;
  setAuthModalNotice: (notice: string | null) => void;
  openAuthModal: (tab?: 'login' | 'register' | 'courier_login' | 'courier_register' | 'forgot_password' | 'courier_forgot_password', notice?: string | null) => void;
  closeAuthModal: () => void;

  // Quick Courier Modal Controls (Acil Kurye Çağır)
  isQuickCourierOpen: boolean;
  setIsQuickCourierOpen: (open: boolean) => void;
  openQuickCourierModal: () => void;
  closeQuickCourierModal: () => void;

  // Voice Customer Services Controls (Sesli Müşteri Hizmetleri & Üyeliksiz Kurye Çağır)
  isVoiceAssistantOpen: boolean;
  setIsVoiceAssistantOpen: (open: boolean) => void;
  openVoiceAssistant: () => void;
  closeVoiceAssistant: () => void;
  requestPasswordReset: (identifier: string, role?: 'customer' | 'courier' | 'admin') => Promise<{
    success: boolean;
    message: string;
    email?: string;
    refCode?: number;
    isSelfSent?: boolean;
  }>;

  // Requests
  requests: DeliveryRequest[];
  couriers: CourierInfo[];
  activeCourier: CourierInfo;
  isCourierOnline: boolean;
  setIsCourierOnline: (online: boolean) => void;
  setActiveCourierId: (id: string) => void;
  
  // Navigation & selection
  currentView: 'home' | 'customer' | 'courier' | 'tracker' | 'history' | 'admin' | 'profile';
  setCurrentView: (view: 'home' | 'customer' | 'courier' | 'tracker' | 'history' | 'admin' | 'profile') => void;
  selectedTrackingId: string | null;
  setSelectedTrackingId: (id: string | null) => void;
  
  // Actions
  createNewRequest: (
    params: Omit<
      DeliveryRequest,
      | 'id'
      | 'trackingCode'
      | 'createdAt'
      | 'updatedAt'
      | 'status'
      | 'deliveryCode'
      | 'estimatedDistanceKm'
      | 'estimatedDurationMins'
      | 'price'
      | 'courierEarnings'
    > & {
      estimatedDistanceKm?: number;
      estimatedDurationMins?: number;
    }
  ) => DeliveryRequest;
  acceptRequest: (requestId: string, courierOverride?: CourierInfo | string) => void;
  updateStatus: (requestId: string, nextStatus: DeliveryStatus) => { success: boolean; message?: string };
  rateDelivery: (requestId: string, rating: number, feedback: string) => void;
  addTipToRequest: (requestId: string, extraTip: number) => { success: boolean; newPrice?: number; message?: string };
  cancelRequest: (requestId: string) => void;
  approveRequestForPool: (requestId: string) => void;
  releaseRequestBackToPool: (requestId: string) => void;
  updateRequestDetails: (requestId: string, updates: Partial<DeliveryRequest>) => void;
  addDemoRequest: () => void;
  exportDatabaseBackup: () => void;
  importDatabaseBackup: (jsonString: string) => boolean;
  resetDefaultData: () => void;
  
  // Notification Service Controls
  notificationPermission: NotificationPermission | 'unsupported';
  requestNotifications: () => Promise<boolean>;
  syncWithServer: () => Promise<void>;
  resendOrderEmail: (orderIdOrCode: string) => Promise<{ success: boolean; message?: string }>;
  
  // Analytics & Site Visitor Counter
  visitorStats: VisitorStats | null;
  recordSiteVisit: (pagePath?: string) => Promise<void>;
  resetSiteCounter: (initialVisits?: number) => Promise<boolean>;

  // Filtered lists
  poolRequests: DeliveryRequest[];
  activeCourierDeliveries: DeliveryRequest[];
  myCourierDeliveries: DeliveryRequest[];
  myCustomerOrders: DeliveryRequest[];
  activeStats: {
    poolCount: number;
    inTransitCount: number;
    completedTodayCount: number;
    courierEarningsToday: number;
    myOrdersCount: number;
    courierCount: number;
  };
}

const DeliveryContext = createContext<DeliveryContextType | undefined>(undefined);

// Persistent Local Database Keys (permanent keys with backwards migration)
const STORAGE_ORDERS_KEY = 'antalya_kurye_database_orders';
const STORAGE_USERS_KEY = 'antalya_kurye_database_users';
const STORAGE_ACTIVE_USER_ID_KEY = 'antalya_kurye_database_active_user_id';
const STORAGE_CURRENT_VIEW_KEY = 'antalya_kurye_database_current_view';

const ALL_USER_KEYS = [
  STORAGE_USERS_KEY,
  'antalya_kurye_database_v7_users',
  'antalya_kurye_database_v6_users',
  'antalya_kurye_database_v5_users',
  'antalya_kurye_database_v4_users',
];

const ALL_ORDER_KEYS = [
  STORAGE_ORDERS_KEY,
  'antalya_kurye_database_v7_orders',
  'antalya_kurye_database_v6_orders',
  'antalya_kurye_database_v5_orders',
  'antalya_kurye_database_v4_orders',
];

// Helper to safely determine initial view from URL hash, pathname, or localStorage
const getInitialView = (): 'home' | 'customer' | 'courier' | 'tracker' | 'history' | 'profile' | 'admin' => {
  try {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace('#', '').trim().toLowerCase();
      const path = window.location.pathname.toLowerCase();
      const search = window.location.search.toLowerCase();
      
      if (['admin', 'yonetim', 'yonetimpaneli', 'panel', 'yonetici'].some(k => hash.includes(k) || path.includes(k) || search.includes(k))) {
        return 'admin';
      }

      if (['home', 'customer', 'courier', 'tracker', 'history', 'profile', 'admin'].includes(hash)) {
        return hash as any;
      }
      const saved = localStorage.getItem(STORAGE_CURRENT_VIEW_KEY) || sessionStorage.getItem(STORAGE_CURRENT_VIEW_KEY);
      if (saved && ['home', 'customer', 'courier', 'tracker', 'history', 'profile', 'admin'].includes(saved)) {
        return saved as any;
      }
    }
  } catch (e) {
    console.warn('Initial view load error:', e);
  }
  return 'home';
};

// Helper to safely load and merge users ensuring system accounts NEVER disappear
const loadPersistentUsers = (): UserAccount[] => {
  let savedUsers: UserAccount[] = [];
  try {
    for (const key of ALL_USER_KEYS) {
      const saved = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            savedUsers = parsed;
            break;
          }
        } catch {}
      }
    }
  } catch (e) {
    console.warn('User storage read error:', e);
  }

  // Combine initial system accounts and saved custom accounts
  const userMap = new Map<string, UserAccount>();
  
  // 1. Initial standard system accounts
  INITIAL_USERS.forEach((u) => {
    userMap.set(u.id, u);
    if (u.email) userMap.set(u.email.toLowerCase(), u);
  });

  // 2. Merge saved users (filter out fake/mock couriers)
  savedUsers
    .filter(
      (u) =>
        u &&
        u.id !== 'user-courier-01' &&
        u.id !== 'user-courier-02' &&
        u.id !== 'user-customer-sample-1' &&
        !u.name?.includes('Ahmet Yılmaz') &&
        !u.name?.includes('Mustafa Demir') &&
        !u.name?.includes('Deniz Akdeniz')
    )
    .forEach((u) => {
      if (u && u.id) {
        const existing = userMap.get(u.id);
        if (existing) {
          userMap.set(u.id, { ...existing, ...u });
        } else {
          userMap.set(u.id, u);
        }
      }
    });

  // Return unique user objects
  const uniqueUsers = Array.from(new Set(Array.from(userMap.values())));
  return uniqueUsers;
};

// Helper to safely load orders and ensure pending requests exist
const loadPersistentOrders = (): DeliveryRequest[] => {
  try {
    for (const key of ALL_ORDER_KEYS) {
      const saved = localStorage.getItem(key) || sessionStorage.getItem(key);
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.length > 0) {
            // Filter out old legacy sample requests so only real customer orders are shown
            const realOrders = parsed.filter(
              (r: DeliveryRequest) => r && r.id && typeof r.id === 'string' && !r.id.startsWith('req-sample-')
            );
            if (realOrders.length > 0) {
              return realOrders;
            }
          }
        } catch {}
      }
    }
  } catch (e) {
    console.warn('Orders storage read error:', e);
  }
  return [];
};

export const DeliveryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // 1. Persistent Users (Always resilient)
  const [users, setUsers] = useState<UserAccount[]>(loadPersistentUsers);

  // 2. Active Authenticated User
  const [currentUserId, setCurrentUserId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_ACTIVE_USER_ID_KEY) || sessionStorage.getItem(STORAGE_ACTIVE_USER_ID_KEY);
      if (saved && saved !== 'user-courier-01' && saved !== 'user-courier-02' && saved !== 'user-customer-sample-1') {
        // Otomatik oluşturulmuş misafir hesaplarını temizle ve misafir oturumuna dön
        if (saved.startsWith('user-cust-')) {
          localStorage.removeItem(STORAGE_ACTIVE_USER_ID_KEY);
          sessionStorage.removeItem(STORAGE_ACTIVE_USER_ID_KEY);
          return INITIAL_USERS[0].id;
        }
        return saved;
      }
    } catch (e) {
      console.warn('Active user id read error:', e);
    }
    return INITIAL_USERS[0].id;
  });

  const currentUser = users.find((u) => u.id === currentUserId) || users[0] || INITIAL_USERS[0];

  // Admin impersonation state (when admin previews as courier or customer)
  const [adminImpersonatorId, setAdminImpersonatorId] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem('admin_impersonator_id') || null;
    } catch {
      return null;
    }
  });

  // 3. Persistent Orders
  const [requests, setRequests] = useState<DeliveryRequest[]>(loadPersistentOrders);

  const [couriers, setCouriers] = useState<CourierInfo[]>(INITIAL_COURIERS);
  const [activeCourierId, setActiveCourierId] = useState<string>(INITIAL_COURIERS[0]?.id || '');
  const [isCourierOnline, setIsCourierOnline] = useState<boolean>(true);
  
  // 4. Persistent Current View (Preserved across page refreshes!)
  const [currentView, setCurrentViewInternal] = useState<'home' | 'customer' | 'courier' | 'tracker' | 'history' | 'admin' | 'profile'>(getInitialView as any);
  const [selectedTrackingId, setSelectedTrackingId] = useState<string | null>(null);

  // 5. Global Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register' | 'courier_login' | 'courier_register' | 'forgot_password' | 'courier_forgot_password'>('courier_login');
  const [authModalNotice, setAuthModalNotice] = useState<string | null>(null);

  // 6. Global Quick Courier Modal State (Acil Kurye Çağır)
  const [isQuickCourierOpen, setIsQuickCourierOpen] = useState<boolean>(false);

  // 7. Global Voice Assistant State (Sesli Müşteri Hizmetleri & Üyeliksiz Kurye Çağır)
  const [isVoiceAssistantOpen, setIsVoiceAssistantOpen] = useState<boolean>(false);
  const openVoiceAssistant = useCallback(() => {
    setIsVoiceAssistantOpen(true);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('open-voice-assistant'));
    }
  }, []);

  const closeVoiceAssistant = useCallback(() => {
    setIsVoiceAssistantOpen(false);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('close-voice-assistant'));
    }
  }, []);

  // Ref to track active user and requests for real-time notifications & vibration across devices
  const currentUserRef = React.useRef<UserAccount>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  const prevRequestsMapRef = React.useRef<Map<string, DeliveryRequest>>(new Map());
  const prevPoolCountRef = React.useRef<number>(0);

  // Helper to detect new orders or status updates for vibration & notifications
  const processIncomingRequests = useCallback((incoming: DeliveryRequest[]) => {
    const prevMap = prevRequestsMapRef.current;
    const isInitial = prevMap.size === 0;

    if (!isInitial) {
      incoming.forEach((order) => {
        if (!order || (!order.id && !order.trackingCode)) return;
        const prevOrder = prevMap.get(order.id) || (order.trackingCode ? prevMap.get(order.trackingCode) : undefined);
        if (!prevOrder) {
          if (order.status === 'pending_admin') {
            dispatchOrderStatusNotification({
              order,
              newStatus: 'pending_admin',
              currentUserId: currentUserRef.current.id,
              userRole: currentUserRef.current.role,
            });
          } else if (order.status === 'pending_pool') {
            dispatchOrderStatusNotification({
              order,
              newStatus: 'pending_pool',
              currentUserId: currentUserRef.current.id,
              userRole: currentUserRef.current.role,
            });
          }
        } else if (prevOrder.status !== order.status) {
          dispatchOrderStatusNotification({
            order,
            previousStatus: prevOrder.status,
            newStatus: order.status,
            currentUserId: currentUserRef.current.id,
            userRole: currentUserRef.current.role,
          });
        }
      });
    }

    const newMap = new Map<string, DeliveryRequest>();
    incoming.forEach((r) => {
      if (r.id) newMap.set(r.id, r);
      if (r.trackingCode) newMap.set(r.trackingCode, r);
    });
    prevRequestsMapRef.current = newMap;
  }, []);

  // 6. Notification Controls
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(getNotificationPermission);

  const requestNotifications = useCallback(async () => {
    const granted = await requestNotificationPermission();
    setNotificationPermission(getNotificationPermission());
    return granted;
  }, []);

  // 6.5 Analytics & Site Visitor Counter with Local Cache
  const [visitorStats, setVisitorStats] = useState<VisitorStats | null>(() => {
    try {
      const saved = localStorage.getItem('antalya_visitor_stats_cache');
      if (saved) return JSON.parse(saved);
    } catch {}
    return null;
  });

  const updateVisitorStatsState = useCallback((newStats: Partial<VisitorStats> | null) => {
    if (!newStats) return;
    setVisitorStats((prev) => {
      const updated: VisitorStats = {
        totalVisits: Math.max(prev?.totalVisits || 0, Number(newStats.totalVisits) || 0),
        uniqueVisitors: Math.max(prev?.uniqueVisitors || 0, Number(newStats.uniqueVisitors) || 0),
        todayVisits: typeof newStats.todayVisits === 'number' ? newStats.todayVisits : (prev?.todayVisits || 0),
        todayDate: newStats.todayDate || prev?.todayDate || new Date().toISOString().split('T')[0],
        lastVisitAt: newStats.lastVisitAt || prev?.lastVisitAt || new Date().toISOString(),
        activeNow: typeof newStats.activeNow === 'number' ? newStats.activeNow : (prev?.activeNow || 1),
        recentVisitors: Array.isArray(newStats.recentVisitors) ? newStats.recentVisitors : (prev?.recentVisitors || []),
      };
      try {
        localStorage.setItem('antalya_visitor_stats_cache', JSON.stringify(updated));
      } catch {}
      return updated;
    });
  }, []);

  const lastRecordedRef = React.useRef<{ path: string; time: number }>({ path: '', time: 0 });

  const recordSiteVisit = useCallback(async (pagePath?: string) => {
    const currentPath = pagePath || (typeof window !== 'undefined' ? (window.location.pathname + window.location.hash) || '/' : '/');
    const now = Date.now();
    // Debounce duplicate recordings for the exact same path within 1.5s
    if (lastRecordedRef.current.path === currentPath && now - lastRecordedRef.current.time < 1500) {
      return;
    }
    lastRecordedRef.current = { path: currentPath, time: now };

    try {
      let visitorId = '';
      try {
        visitorId = localStorage.getItem('antalya_visitor_uuid') || '';
        if (!visitorId) {
          visitorId = `vid_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
          localStorage.setItem('antalya_visitor_uuid', visitorId);
        }
      } catch {
        visitorId = `vid_${Date.now()}`;
      }

      const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPod|Mobile/i.test(navigator.userAgent);
      const isTablet = typeof navigator !== 'undefined' && /iPad|Tablet/i.test(navigator.userAgent);
      const device = isTablet ? 'tablet' : isMobile ? 'mobile' : 'desktop';
      const referrer = typeof document !== 'undefined' ? document.referrer : '';

      const res = await fetch('/api/analytics/visit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          visitorId,
          path: currentPath,
          device,
          referrer,
        }),
      });

      if (res.ok) {
        const data = await res.json();
        if (data && data.success && data.stats) {
          updateVisitorStatsState(data.stats);
        }
      }
    } catch (e) {
      console.debug('Visitor tracking info:', e);
    }
  }, [updateVisitorStatsState]);

  const resetSiteCounter = useCallback(async (initialVisits = 0) => {
    try {
      const res = await fetch('/api/analytics/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ initialVisits }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data && data.success && data.stats) {
          updateVisitorStatsState(data.stats);
          // Also sync to Cloud Firestore
          updateSiteCounterInFirestore({
            totalVisits: data.stats.totalVisits,
            uniqueVisitors: data.stats.uniqueVisitors,
            todayVisits: data.stats.todayVisits,
            todayDate: data.stats.todayDate,
            lastVisitAt: data.stats.lastVisitAt,
          }).catch(() => {});
          return true;
        }
      }
    } catch (e) {
      console.warn('Counter reset failed:', e);
    }
    return false;
  }, [updateVisitorStatsState]);

// Helper to safely merge order lists without losing newly created or pending orders
const mergeOrderLists = (existingList: DeliveryRequest[], incomingList: DeliveryRequest[]): DeliveryRequest[] => {
  const map = new Map<string, DeliveryRequest>();
  (existingList || []).forEach((r) => {
    if (r && r.id) map.set(r.id, r);
    if (r && r.trackingCode) map.set(r.trackingCode, r);
  });
  (incomingList || []).forEach((r) => {
    if (r && r.id) {
      const existing = map.get(r.id) || (r.trackingCode ? map.get(r.trackingCode) : undefined);
      if (!existing) {
        map.set(r.id, r);
        if (r.trackingCode) map.set(r.trackingCode, r);
      } else {
        const existingTime = new Date(existing.updatedAt || existing.createdAt || 0).getTime();
        const incomingTime = new Date(r.updatedAt || r.createdAt || 0).getTime();
        const winner = incomingTime >= existingTime ? { ...existing, ...r } : { ...r, ...existing };
        map.set(r.id, winner);
        if (winner.trackingCode) map.set(winner.trackingCode, winner);
      }
    }
  });
  const unique = Array.from(new Set(Array.from(map.values())));
  unique.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  return unique;
};

  // 7. Full Server Sync Callback (Cross-Device API Polling & Sync)
  const syncWithServer = useCallback(async () => {
    try {
      const res = await fetch('/api/sync');
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.success) {
        if (data.visitorStats) {
          setVisitorStats(data.visitorStats);
        }
        if (Array.isArray(data.requests)) {
          processIncomingRequests(data.requests);
          setRequests((prev) => {
            const merged = mergeOrderLists(prev, data.requests);
            if (JSON.stringify(prev) !== JSON.stringify(merged)) {
              try {
                localStorage.setItem(STORAGE_ORDERS_KEY, JSON.stringify(merged));
              } catch {}
              return merged;
            }
            return prev;
          });
        }
        if (Array.isArray(data.users) && data.users.length > 0) {
          setUsers((prev) => {
            const userMap = new Map();
            INITIAL_USERS.forEach((u) => userMap.set(u.id, u));
            prev.forEach((u) => userMap.set(u.id, u));
            data.users.forEach((u: any) => userMap.set(u.id, { ...(userMap.get(u.id) || {}), ...u }));
            const merged = Array.from(userMap.values());
            try {
              localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(merged));
            } catch {}
            return merged;
          });
        }
        if (data.visitorStats && typeof data.visitorStats.totalVisits === 'number') {
          updateVisitorStatsState(data.visitorStats);
        }
      }
    } catch (e) {
      console.debug('Server sync status:', e);
    }
  }, [processIncomingRequests, updateVisitorStatsState]);

  // =========================================================================
  // REAL-TIME FIRESTORE & SERVER SYNC (Cross-Device Cloud Synchronization)
  // =========================================================================
  useEffect(() => {
    // 1. Cloud Firestore Real-time Listener for instant cross-device updates
    const unsubscribeRequests = subscribeToDeliveryRequests((cloudRequests) => {
      if (cloudRequests && cloudRequests.length > 0) {
        processIncomingRequests(cloudRequests);
        setRequests((prev) => {
          const merged = mergeOrderLists(prev, cloudRequests);
          try {
            localStorage.setItem(STORAGE_ORDERS_KEY, JSON.stringify(merged));
          } catch {}
          return merged;
        });

        // Ensure only un-emailed fresh requests (under 20 min) from cloud are synced to backend email queue
        const now = Date.now();
        const unemailedFresh = cloudRequests.filter((r) => {
          if (r.emailDispatched || (r.status && r.status !== 'pending_pool')) return false;
          const ageMs = r.createdAt ? now - new Date(r.createdAt).getTime() : Infinity;
          return ageMs <= 20 * 60 * 1000;
        });
        if (unemailedFresh.length > 0) {
          fetch('/api/requests/sync-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ requests: unemailedFresh }),
          }).catch(() => {});
        }
      }
    });

    const unsubscribeUsers = subscribeToUsers((cloudUsers) => {
      if (cloudUsers && cloudUsers.length > 0) {
        setUsers((prev) => {
          const userMap = new Map();
          INITIAL_USERS.forEach((u) => userMap.set(u.id, u));
          prev.forEach((u) => userMap.set(u.id, u));
          cloudUsers.forEach((u) => userMap.set(u.id, { ...(userMap.get(u.id) || {}), ...u }));
          const merged = Array.from(userMap.values());
          try {
            localStorage.setItem(STORAGE_USERS_KEY, JSON.stringify(merged));
          } catch {}

          // Ensure cloud users (especially couriers) are synchronized with server email dispatcher
          fetch('/api/users/sync-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ users: merged }),
          }).catch(() => {});

          return merged;
        });
      }
    });

    // 2. Real-time Firestore Listener for Site Visitor Counter
    const unsubscribeSiteCounter = subscribeToSiteCounter((cloudStats) => {
      if (cloudStats && typeof cloudStats.totalVisits === 'number') {
        updateVisitorStatsState(cloudStats);
      }
    });

    // 3. Also poll Express API as additional resilient fallback every 2 seconds
    syncWithServer();
    if (typeof window !== 'undefined') {
      (window as any).__syncDeliveryServer = syncWithServer;
    }
    const interval = setInterval(syncWithServer, 2000);

    // 4. Record initial site visit for analytics
    recordSiteVisit();

    return () => {
      unsubscribeRequests();
      unsubscribeUsers();
      unsubscribeSiteCounter();
      clearInterval(interval);
    };
  }, [processIncomingRequests, syncWithServer, recordSiteVisit, updateVisitorStatsState]);

  // Record site visit when navigating between views
  useEffect(() => {
    if (currentView) {
      recordSiteVisit(`/${currentView}`);
    }
  }, [currentView, recordSiteVisit]);

  const openAuthModal = useCallback((tab: 'login' | 'register' | 'courier_login' | 'courier_register' | 'forgot_password' | 'courier_forgot_password' = 'login', notice: string | null = null) => {
    setAuthModalTab(tab);
    setAuthModalNotice(notice);
    setIsAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setIsAuthModalOpen(false);
    setAuthModalNotice(null);
  }, []);

  const openQuickCourierModal = useCallback(() => {
    setIsQuickCourierOpen(true);
  }, []);

  const closeQuickCourierModal = useCallback(() => {
    setIsQuickCourierOpen(false);
  }, []);

  // Set Current View with persistence and URL history pushState for mobile back-button support
  const setCurrentView = useCallback((view: 'home' | 'customer' | 'courier' | 'tracker' | 'history' | 'admin' | 'profile') => {
    setCurrentViewInternal(view);
    try {
      localStorage.setItem(STORAGE_CURRENT_VIEW_KEY, view);
      sessionStorage.setItem(STORAGE_CURRENT_VIEW_KEY, view);
      if (typeof window !== 'undefined') {
        const targetHash = view === 'home' ? '' : `#${view}`;
        const currentHash = window.location.hash;
        if (currentHash !== targetHash) {
          window.history.pushState({ view }, '', targetHash || window.location.pathname);
        }
      }
    } catch (e) {
      console.warn('Failed to save current view:', e);
    }
  }, []);

  // Listen to popstate and hashchange events for browser / mobile back button
  useEffect(() => {
    const handleNavigationChange = () => {
      const hash = window.location.hash.replace('#', '').trim().toLowerCase();
      if (['home', 'customer', 'courier', 'tracker', 'history', 'admin', 'profile'].includes(hash)) {
        setCurrentViewInternal(hash as any);
        localStorage.setItem(STORAGE_CURRENT_VIEW_KEY, hash);
      } else {
        setCurrentViewInternal('home');
        localStorage.setItem(STORAGE_CURRENT_VIEW_KEY, 'home');
      }
    };
    window.addEventListener('popstate', handleNavigationChange);
    window.addEventListener('hashchange', handleNavigationChange);
    return () => {
      window.removeEventListener('popstate', handleNavigationChange);
      window.removeEventListener('hashchange', handleNavigationChange);
    };
  }, []);

  // Real-time multi-tab and local storage sync
  useEffect(() => {
    const handleStorageChange = (e: StorageEvent) => {
      if (e.key === STORAGE_ORDERS_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setRequests(parsed);
          }
        } catch (err) {
          console.warn('Sync orders parse error:', err);
        }
      }
      if (e.key === STORAGE_USERS_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setUsers(parsed);
          }
        } catch (err) {
          console.warn('Sync users parse error:', err);
        }
      }
      if (e.key === STORAGE_ACTIVE_USER_ID_KEY && e.newValue) {
        setCurrentUserId(e.newValue);
      }
      if (e.key === STORAGE_CURRENT_VIEW_KEY && e.newValue) {
        setCurrentViewInternal(e.newValue as any);
      }
    };

    window.addEventListener('storage', handleStorageChange);
    return () => {
      window.removeEventListener('storage', handleStorageChange);
    };
  }, []);

  // Sync to persistent storage immediately
  useEffect(() => {
    try {
      const payload = JSON.stringify(requests);
      localStorage.setItem(STORAGE_ORDERS_KEY, payload);
      sessionStorage.setItem(STORAGE_ORDERS_KEY, payload);
    } catch (e) {
      console.warn('Failed to persist orders:', e);
    }
  }, [requests]);

  useEffect(() => {
    try {
      const payload = JSON.stringify(users);
      localStorage.setItem(STORAGE_USERS_KEY, payload);
      sessionStorage.setItem(STORAGE_USERS_KEY, payload);
    } catch (e) {
      console.warn('Failed to persist users:', e);
    }
  }, [users]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, currentUserId);
      sessionStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, currentUserId);
    } catch (e) {
      console.warn('Failed to persist active user:', e);
    }
  }, [currentUserId]);

  const activeCourier = couriers.find((c) => c.id === activeCourierId) || couriers[0];

  // Helper to switch user by ID
  const switchUser = useCallback((userId: string) => {
    const target = users.find((u) => u.id === userId);
    if (target) {
      if (currentUser.role === 'admin' && target.role !== 'admin') {
        setAdminImpersonatorId(currentUser.id);
        try {
          sessionStorage.setItem('admin_impersonator_id', currentUser.id);
        } catch {}
      } else if (target.role === 'admin') {
        setAdminImpersonatorId(null);
        try {
          sessionStorage.removeItem('admin_impersonator_id');
        } catch {}
      }
      setCurrentUserId(target.id);
      if (target.role === 'courier') {
        setActiveCourierId(target.id);
      }
      playAcceptSound();
    }
  }, [users, currentUser.role, currentUser.id]);

  // Return to admin from impersonation mode
  const returnToAdmin = useCallback(() => {
    const adminUser =
      (adminImpersonatorId ? users.find((u) => u.id === adminImpersonatorId) : null) ||
      users.find((u) => u.role === 'admin') ||
      INITIAL_USERS[1];
    if (adminUser) {
      setCurrentUserId(adminUser.id);
      setAdminImpersonatorId(null);
      try {
        sessionStorage.removeItem('admin_impersonator_id');
      } catch {}
      playAcceptSound();
    }
  }, [users, adminImpersonatorId]);

  const isImpersonating = Boolean(adminImpersonatorId && currentUser.role !== 'admin');

  // Helper to set current user directly
  const setCurrentUser = useCallback((user: UserAccount) => {
    setUsers((prev) => {
      if (!prev.some((u) => u.id === user.id)) {
        return [user, ...prev];
      }
      return prev;
    });
    setCurrentUserId(user.id);
    if (user.role === 'courier') {
      setActiveCourierId(user.id);
    }
    playAcceptSound();
  }, []);

  // Resilient Login by identifier (email/phone/name/alias) AND password with strict role boundaries
  const loginUser = useCallback((identifier: string, passwordInput?: string, expectedRole?: 'customer' | 'courier' | 'admin'): { success: boolean; user?: UserAccount; message?: string } => {
    const rawClean = identifier.trim().toLowerCase();
    if (!rawClean) {
      return { success: false, message: 'Lütfen e-posta, telefon veya kullanıcı adınızı giriniz.' };
    }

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

    // 1. Direct Email Match
    let found = users.find((u) => u.email && (u.email.toLowerCase() === rawClean || normalize(u.email) === clean));

    // 2. Email Prefix Match (e.g. "kuryeantalyam", "ahmet", "mustafa")
    if (!found) {
      found = users.find((u) => u.email && normalize(u.email.split('@')[0]) === clean);
    }

    // 3. Phone Match (ignoring spaces, dashes, +90)
    if (!found && digitsOnly.length >= 7) {
      found = users.find((u) => {
        const uDigits = (u.phone || '').replace(/\D/g, '');
        return uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits) || uDigits === digitsOnly;
      });
    }

    // 4. Name / Display Name Match
    if (!found) {
      found = users.find((u) => normalize(u.name) === clean || normalize(u.name).includes(clean));
    }

    // 5. Role Keyword Shortcuts
    if (!found) {
      if (clean === 'admin' || clean === 'yonetici' || clean === 'yonetim' || clean === 'kuryeantalyam') {
        found = users.find((u) => u.role === 'admin') || INITIAL_USERS[1];
      } else if (clean === 'kurye' || clean === 'courier' || clean === 'motokurye' || clean === 'umit') {
        found = users.find((u) => u.role === 'courier') || INITIAL_USERS[2];
      } else if (clean === 'musteri' || clean === 'customer') {
        found = users.find((u) => u.role === 'customer' && u.email) || INITIAL_USERS[0];
      }
    }

    if (!found) {
      return { success: false, message: 'Bu e-posta veya telefon numarasına ait kayıtlı hesap bulunamadı.' };
    }

    // STRICT ROLE SEPARATION CHECK (Prevent customer from courier login and courier from customer login)
    if (expectedRole) {
      if (expectedRole === 'courier' && found.role === 'customer') {
        return {
          success: false,
          message: 'Bu hesap Müşteri hesabıdır. Kurye paneline giriş yapamazsınız. Lütfen Müşteri Girişi ekranını kullanınız.',
        };
      }
      if (expectedRole === 'customer' && found.role === 'courier') {
        return {
          success: false,
          message: 'Bu hesap Kurye hesabıdır. Müşteri paneline giriş yapamazsınız. Lütfen Kurye Girişi ekranını kullanınız.',
        };
      }
      if (expectedRole === 'admin' && found.role !== 'admin') {
        return {
          success: false,
          message: 'Bu hesap Yönetici yetkisine sahip değildir.',
        };
      }
    }

    // PASSWORD VERIFICATION - Strictly enforce user's registered password (no default/role bypasses)
    if (!passwordInput || passwordInput.trim() === '') {
      return {
        success: false,
        message: 'Lütfen şifrenizi giriniz.',
      };
    }

    const userExpectedPassword = (found.password || '').trim();
    const enteredPassword = passwordInput.trim();

    if (enteredPassword !== userExpectedPassword) {
      return { 
        success: false, 
        message: 'Girdiğiniz şifre hatalıdır! Lütfen kayıt olurken belirlediğiniz şifreyi giriniz.' 
      };
    }

    // Password matches! Log in
    setCurrentUserId(found.id);
    if (found.role === 'courier') {
      setActiveCourierId(found.id);
    }
    playAcceptSound();
    return { success: true, user: found };
  }, [users]);

  // Helper to switch role by finding user with that role
  const switchRole = useCallback((role: UserRole) => {
    const matchingUser = users.find((u) => u.role === role);
    if (matchingUser) {
      setCurrentUserId(matchingUser.id);
      if (role === 'courier') {
        setActiveCourierId(matchingUser.id);
      }
    } else {
      // create a default user for this role
      const newUser: UserAccount = {
        id: `user-${role}-${Date.now()}`,
        name: role === 'courier' ? 'Yeni Moto Kurye' : role === 'admin' ? 'Sistem Yöneticisi' : 'Yeni Müşteri',
        phone: '0532 000 00 00',
        email: `${role}@antalyakurye.com`,
        password: '',
        role,
        createdAt: new Date().toISOString(),
      };
      setUsers((prev) => [...prev, newUser]);
      setCurrentUserId(newUser.id);
    }
    playAcceptSound();
  }, [users]);

  // Register a new user with password
  const registerUser = useCallback((userData: Omit<UserAccount, 'id' | 'createdAt' | 'totalOrders' | 'totalEarnings'>): UserAccount => {
    const newUser: UserAccount = {
      ...userData,
      password: userData.password?.trim() || '',
      id: `user-${userData.role}-${Date.now()}`,
      createdAt: new Date().toISOString(),
      totalOrders: 0,
      totalEarnings: 0,
    };

    // 1. Local state update
    setUsers((prev) => [newUser, ...prev]);
    setCurrentUserId(newUser.id);
    if (newUser.role === 'courier') {
      setActiveCourierId(newUser.id);
      const newCourierObj: CourierInfo = {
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
      setCouriers((prev) => {
        if (prev.some((c) => c.id === newUser.id)) return prev;
        return [newCourierObj, ...prev];
      });
    }
    playSuccessSound();

    // 2. Cloud Firestore Real-time Persistence
    saveUserToFirestore(newUser).catch((e) => console.warn('Firestore user save err:', e));

    // 3. Async sync to server
    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newUser),
    }).catch((e) => console.warn('Failed to sync user to server:', e));

    return newUser;
  }, []);

  const login = useCallback((identifier: string, passwordInput?: string, expectedRole?: 'customer' | 'courier' | 'admin') => {
    return loginUser(identifier, passwordInput, expectedRole);
  }, [loginUser]);

  const registerCustomer = useCallback((data: { name: string; phone: string; email: string; district?: DistrictName; address?: string; company?: string; password?: string }) => {
    try {
      const user = registerUser({
        name: data.name.trim(),
        phone: data.phone.trim(),
        email: data.email.trim().toLowerCase(),
        district: data.district || 'Muratpaşa',
        address: data.address?.trim() || '',
        companyName: data.company?.trim(),
        password: data.password?.trim() || '',
        role: 'customer',
      });
      return { success: true, user };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Kayıt sırasında bir hata oluştu.' };
    }
  }, [registerUser]);

  const registerCourier = useCallback((data: { name: string; phone: string; email: string; vehicle?: string; password?: string }) => {
    try {
      const user = registerUser({
        name: data.name.trim(),
        phone: data.phone.trim(),
        email: data.email.trim().toLowerCase(),
        vehicleType: data.vehicle?.trim() || 'Motosiklet',
        password: data.password?.trim() || '',
        role: 'courier',
        district: 'Muratpaşa',
        isOnline: true,
      });
      return { success: true, user };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Kayıt sırasında bir hata oluştu.' };
    }
  }, [registerUser]);

  // Request Password Reset / Reminder Email
  const requestPasswordReset = useCallback(async (identifier: string, role?: 'customer' | 'courier' | 'admin'): Promise<{
    success: boolean;
    message: string;
    email?: string;
    refCode?: number;
    isSelfSent?: boolean;
  }> => {
    const rawClean = identifier.trim().toLowerCase();
    if (!rawClean) {
      return { success: false, message: 'Lütfen kayıtlı e-posta veya telefon numaranızı giriniz.' };
    }

    const digitsOnly = rawClean.replace(/\D/g, '');
    let matchingUser = users.find((u) => {
      if (role && u.role !== role) return false;
      if (u.email && u.email.toLowerCase() === rawClean) return true;
      if (digitsOnly.length >= 7) {
        const uDigits = (u.phone || '').replace(/\D/g, '');
        if (uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits) || uDigits === digitsOnly) return true;
      }
      return false;
    });

    if (!matchingUser) {
      matchingUser = users.find((u) => {
        if (u.email && u.email.toLowerCase() === rawClean) return true;
        if (digitsOnly.length >= 7) {
          const uDigits = (u.phone || '').replace(/\D/g, '');
          if (uDigits.endsWith(digitsOnly) || digitsOnly.endsWith(uDigits) || uDigits === digitsOnly) return true;
        }
        return false;
      });
    }

    const requestPayload = {
      emailOrIdentifier: rawClean,
      role,
      userHint: matchingUser ? {
        id: matchingUser.id,
        name: matchingUser.name,
        email: matchingUser.email,
        phone: matchingUser.phone,
        password: matchingUser.password,
        role: matchingUser.role
      } : undefined
    };

    const apiUrl = '/api/auth/forgot-password';

    let lastErrorMessage = '';
    let res: Response | null = null;
    let data: any = null;

    // 1. First attempt: Direct HTTP API
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 10000);

        res = await fetch(apiUrl, {
          method: 'POST',
          headers: { 
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          body: JSON.stringify(requestPayload),
          signal: controller.signal
        });
        clearTimeout(timeoutId);

        const rawText = await res.text();
        try {
          data = JSON.parse(rawText);
        } catch {
          data = null;
          lastErrorMessage = rawText.slice(0, 150);
        }

        // If response is valid JSON from our server
        if (data) {
          if (res.ok && data.success) {
            return {
              success: true,
              message: typeof data.message === 'string' ? data.message : 'Şifre hatırlatma bilgileri e-posta adresinize iletildi.',
              email: data.email || rawClean,
              refCode: typeof data.refCode === 'number' ? data.refCode : undefined,
              isSelfSent: Boolean(data.isSelfSent),
            };
          } else if (data.error || data.message) {
            const serverErrMsg = typeof data.error === 'string' 
              ? data.error 
              : (data.error?.message || (typeof data.message === 'string' ? data.message : 'Kullanıcı bulunamadı.'));
            // If user was genuinely not found on server or email is invalid, return immediately
            if (serverErrMsg.includes('bulunamadı') || serverErrMsg.includes('geçerli bir e-posta')) {
              return {
                success: false,
                message: serverErrMsg,
              };
            }
          }
        }

        // If 404 (e.g. static hosting on Vercel where /api doesn't exist), break early to trigger Firestore fallback
        if (res.status === 404) {
          console.warn('[HTTP 404 on /api/auth/forgot-password, proceeding to Firestore Queue fallback]');
          break;
        }

        if (!res.ok && attempt < 2) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
      } catch (fetchErr: any) {
        lastErrorMessage = fetchErr?.message || '';
        console.warn(`[REQUEST PASSWORD RESET ATTEMPT ${attempt} FAILED]`, fetchErr);
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 600));
          continue;
        }
      }
    }

    // 2. Second attempt: Cloud Firestore Real-Time Queue Fallback
    // This allows password reset to function 100% reliably even when hosted statically (e.g., on Vercel)
    try {
      console.info('[FORGOT PASSWORD] Invoking resilient Cloud Firestore queue fallback...');
      const fsRes = await requestPasswordResetViaFirestore(rawClean, role, requestPayload.userHint);
      if (fsRes && (fsRes.success || fsRes.message)) {
        return {
          success: fsRes.success,
          message: typeof fsRes.message === 'string' ? fsRes.message : 'Şifre hatırlatma talebi işlendi.',
          email: fsRes.email || rawClean,
          refCode: fsRes.refCode,
          isSelfSent: fsRes.isSelfSent,
        };
      }
    } catch (fsErr: any) {
      console.warn('[FIRESTORE QUEUE FALLBACK FAILED]', fsErr);
    }

    const fallbackErrMsg = lastErrorMessage
      ? `Sunucu bağlantı uyarısı (${lastErrorMessage}). Lütfen internet bağlantınızı kontrol edip tekrar deneyiniz veya 0507 754 74 84 nolu destek hattımızı arayınız.`
      : 'E-posta servisi şu anda yanıt veremedi. Lütfen birkaç saniye sonra tekrar deneyiniz veya 0507 754 74 84 nolu destek hattımızı arayınız.';

    return {
      success: false,
      message: fallbackErrMsg,
    };
  }, [users]);

  // Update current user profile
  const updateCurrentUserProfile = useCallback((data: Partial<UserAccount>) => {
    setUsers((prev) =>
      prev.map((u) => {
        if (u.id === currentUserId) {
          const updated = { ...u, ...data };
          saveUserToFirestore(updated).catch(() => {});
          return updated;
        }
        return u;
      })
    );
    fetch(`/api/users/${currentUserId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).catch((e) => console.warn('Failed to sync profile update:', e));
  }, [currentUserId]);

  // Admin add courier
  const addCourier = useCallback((data: { name: string; phone: string; email: string; password?: string; district?: DistrictName }): UserAccount => {
    const newCourier: UserAccount = {
      id: `user-courier-${Date.now()}`,
      name: data.name.trim(),
      phone: data.phone.trim(),
      email: data.email.trim().toLowerCase(),
      password: data.password?.trim() || '123',
      role: 'courier',
      district: data.district || 'Muratpaşa',
      createdAt: new Date().toISOString(),
      totalOrders: 0,
      totalEarnings: 0,
      isOnline: true,
    };
    setUsers((prev) => [newCourier, ...prev]);
    playSuccessSound();

    saveUserToFirestore(newCourier).catch(() => {});

    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newCourier),
    }).catch((e) => console.warn('Failed to sync new courier to server:', e));

    return newCourier;
  }, []);

  // Admin delete courier
  const deleteCourier = useCallback((courierId: string) => {
    setUsers((prev) => prev.filter((u) => u.id !== courierId));
    if (currentUserId === courierId) {
      setCurrentUserId(INITIAL_USERS[0].id);
    }
    playAcceptSound();

    deleteUserFromFirestore(courierId).catch(() => {});

    fetch(`/api/users/${courierId}`, {
      method: 'DELETE',
    }).catch((e) => console.warn('Failed to delete courier on server:', e));
  }, [currentUserId]);

  // Admin update courier
  const updateCourier = useCallback((courierId: string, data: Partial<UserAccount>) => {
    setUsers((prev) => prev.map((u) => {
      if (u.id === courierId) {
        const updated = { ...u, ...data };
        saveUserToFirestore(updated).catch(() => {});
        return updated;
      }
      return u;
    }));
    playAcceptSound();

    fetch(`/api/users/${courierId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).catch((e) => console.warn('Failed to update courier on server:', e));
  }, []);

  // Admin add customer
  const addCustomer = useCallback((data: { name: string; phone: string; email: string; password?: string; district?: DistrictName; address?: string; companyName?: string }): UserAccount => {
    const newCustomer: UserAccount = {
      id: `user-customer-${Date.now()}`,
      name: data.name.trim(),
      phone: data.phone.trim(),
      email: data.email.trim().toLowerCase(),
      password: data.password?.trim() || '123',
      role: 'customer',
      district: data.district || 'Muratpaşa',
      address: data.address?.trim() || '',
      companyName: data.companyName?.trim() || '',
      createdAt: new Date().toISOString(),
      totalOrders: 0,
      totalEarnings: 0,
    };
    setUsers((prev) => [newCustomer, ...prev]);
    playSuccessSound();

    saveUserToFirestore(newCustomer).catch(() => {});

    fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newCustomer),
    }).catch((e) => console.warn('Failed to sync new customer to server:', e));

    return newCustomer;
  }, []);

  // Admin delete customer
  const deleteCustomer = useCallback((customerId: string) => {
    setUsers((prev) => prev.filter((u) => u.id !== customerId));
    if (currentUserId === customerId) {
      setCurrentUserId(INITIAL_USERS[0].id);
    }
    playAcceptSound();

    deleteUserFromFirestore(customerId).catch(() => {});

    fetch(`/api/users/${customerId}`, {
      method: 'DELETE',
    }).catch((e) => console.warn('Failed to delete customer on server:', e));
  }, [currentUserId]);

  // Admin update customer
  const updateCustomer = useCallback((customerId: string, data: Partial<UserAccount>) => {
    setUsers((prev) => prev.map((u) => {
      if (u.id === customerId) {
        const updated = { ...u, ...data };
        saveUserToFirestore(updated).catch(() => {});
        return updated;
      }
      return u;
    }));
    playAcceptSound();

    fetch(`/api/users/${customerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }).catch((e) => console.warn('Failed to update customer on server:', e));
  }, []);

  // Logout feature - cleanly resets to guest customer & classic home view
  const logout = useCallback(() => {
    // Dismiss persistent APK status bar notification if running inside Android APK
    dismissApkForegroundNotificationOnLogout();

    let guestUser = users.find((u) => u.id === 'user-guest-01') || INITIAL_USERS[0];
    if (!guestUser) {
      guestUser = {
        id: 'user-guest-01',
        name: 'Misafir Müşteri',
        phone: '',
        email: '',
        password: '',
        role: 'customer',
        district: 'Muratpaşa',
        createdAt: '2026-01-01T00:00:00.000Z',
      };
      setUsers((prev) => [guestUser, ...prev]);
    }
    setCurrentUserId(guestUser.id);
    setAdminImpersonatorId(null);
    try {
      localStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, guestUser.id);
      sessionStorage.setItem(STORAGE_ACTIVE_USER_ID_KEY, guestUser.id);
      sessionStorage.removeItem('admin_impersonator_id');
      localStorage.setItem(STORAGE_CURRENT_VIEW_KEY, 'home');
      sessionStorage.setItem(STORAGE_CURRENT_VIEW_KEY, 'home');
    } catch (e) {
      console.warn('Logout storage write error:', e);
    }
    setCurrentView('home');
    playAcceptSound();
  }, [users, setCurrentView]);

  // Create new delivery request - Guaranteed to fall into courier pool immediately across all devices
  const createNewRequest = useCallback(
    (
      params: Omit<
        DeliveryRequest,
        | 'id'
        | 'trackingCode'
        | 'createdAt'
        | 'updatedAt'
        | 'status'
        | 'deliveryCode'
        | 'estimatedDistanceKm'
        | 'estimatedDurationMins'
        | 'price'
        | 'courierEarnings'
      > & {
        estimatedDistanceKm?: number;
        estimatedDurationMins?: number;
      }
    ): DeliveryRequest => {
      const estimate = calculateDeliveryEstimate(
        params.sender.district,
        params.receiver.district,
        params.packageType,
        params.urgency
      );

      const finalDistanceKm =
        typeof params.estimatedDistanceKm === 'number' && params.estimatedDistanceKm > 0
          ? Math.round(params.estimatedDistanceKm * 10) / 10
          : estimate.distanceKm;

      const finalDurationMins =
        typeof params.estimatedDurationMins === 'number' && params.estimatedDurationMins > 0
          ? Math.round(params.estimatedDurationMins)
          : estimate.durationMins;

      const randomNum = Math.floor(1000 + Math.random() * 9000);
      const trackingCode = `ANT-${randomNum}`;

      // Misafir müşteriler (sesli asistan veya üyeliksiz sipariş oluşturanlar) misafir kalır.
      // Asla sahte/otomatik kullanıcı hesabı açılıp sisteme üye gibi kaydedilmez.
      const isGuestCustomer =
        currentUser.id === 'user-guest-01' ||
        !currentUser.email ||
        currentUser.email.endsWith('@antalyakurye.com') ||
        currentUser.id.startsWith('user-guest');

      const effectiveUserId = isGuestCustomer ? 'user-guest-01' : currentUser.id;
      const isVoiceOrder = Boolean(params.isVoiceOrder);

      // Kural:
      // - Kayıtlı müşterilerin (üyelikli) normal formlardan girdiği talepler yönetici onayına düşmeden doğrudan kurye havuzunda ('pending_pool') yayınlanır.
      // - Sesli asistan ile verilen tüm talepler (ve misafir talepleri) yönetici onayına ('pending_admin') düşmeye devam eder.
      const initialStatus: DeliveryStatus = !isGuestCustomer && !isVoiceOrder ? 'pending_pool' : 'pending_admin';
      const nowIso = new Date().toISOString();

      const tip = Math.max(0, Math.round(Number(params.tipAmount) || 0));
      const totalPrice = estimate.price + tip;
      const totalCourierEarnings = estimate.courierEarnings + tip;

      const newRequest: DeliveryRequest = {
        ...params,
        id: `req-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        trackingCode,
        createdAt: nowIso,
        updatedAt: nowIso,
        ...(initialStatus === 'pending_pool' ? { approvedAt: nowIso } : {}),
        senderUserId: effectiveUserId,
        isGuestOrder: isGuestCustomer,
        isVoiceOrder,
        status: initialStatus,
        estimatedDistanceKm: finalDistanceKm,
        estimatedDurationMins: finalDurationMins,
        tipAmount: tip,
        price: totalPrice,
        courierEarnings: totalCourierEarnings,
      };

      // 1. Immediately update local state
      setRequests((prev) => {
        const updated = [newRequest, ...prev.filter((r) => r.id !== newRequest.id)];
        try {
          const payload = JSON.stringify(updated);
          localStorage.setItem(STORAGE_ORDERS_KEY, payload);
          sessionStorage.setItem(STORAGE_ORDERS_KEY, payload);
        } catch (err) {
          console.warn('Direct order storage write error:', err);
        }
        return updated;
      });
      
      // 2. Update customer total orders
      setUsers((prev) =>
        prev.map((u) =>
          u.id === effectiveUserId ? { ...u, totalOrders: (u.totalOrders || 0) + 1 } : u
        )
      );

      // 3. Audio, Vibration & Global Dispatch & Customer Session Persistence
      try {
        localStorage.setItem('ant_last_customer_order_id', newRequest.id);
        localStorage.setItem('ant_last_customer_phone', newRequest.sender.contactPhone);
      } catch {}
      setSelectedTrackingId(newRequest.id);

      if (newRequest.id) prevRequestsMapRef.current.set(newRequest.id, newRequest);
      if (newRequest.trackingCode) prevRequestsMapRef.current.set(newRequest.trackingCode, newRequest);

      dispatchOrderStatusNotification({
        order: newRequest,
        newStatus: initialStatus,
        currentUserId: effectiveUserId,
        userRole: currentUser.role,
      });

      // 4. Send to Cloud Firestore for Immediate Cross-Device Real-Time Sync
      saveRequestToFirestore(newRequest).catch((e) => console.warn('Firestore request save error:', e));

      // 5. Trigger Order Notification Email via Serverless / Express endpoint (/api/send-order-email)
      // Works on Netlify Functions (antalyateslimat.com) AND Express (AI Studio)
      const emailMode = initialStatus === 'pending_pool' ? 'pool_broadcast' : 'admin_pending';
      const triggerEmailDispatch = async (attempt = 1) => {
        try {
          const res = await fetch('/api/send-order-email', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ order: newRequest, mode: emailMode, force: false }),
            keepalive: true,
          });
          const ct = res.headers.get('content-type') || '';
          if ((!res.ok || !ct.includes('application/json')) && attempt < 3) {
            setTimeout(() => triggerEmailDispatch(attempt + 1), 1500 * attempt);
          }
        } catch {
          if (attempt < 3) {
            setTimeout(() => triggerEmailDispatch(attempt + 1), 1500 * attempt);
          }
        }
      };
      triggerEmailDispatch();

      // Also enqueue to Firestore email_queue as backup for registered pool orders
      if (initialStatus === 'pending_pool') {
        enqueueEmailToFirestore({
          orderId: newRequest.id,
          trackingCode: newRequest.trackingCode,
          status: 'pending',
        }).catch(() => {});
      }

      // 6. Send to Server Backend for Cross-Device Sync with Retry (Express/AI Studio)
      const pushToServer = async (reqPayload: DeliveryRequest, attempt = 1) => {
        try {
          const res = await fetch('/api/requests', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqPayload),
            keepalive: true,
          });
          const ct = res.headers.get('content-type') || '';
          if ((!res.ok || !ct.includes('application/json')) && attempt < 3) {
            const delayMs = Math.min(4000, 1000 * attempt);
            setTimeout(() => pushToServer(reqPayload, attempt + 1), delayMs);
          }
        } catch (err) {
          if (attempt < 3) {
            const delayMs = Math.min(4000, 1000 * attempt);
            setTimeout(() => pushToServer(reqPayload, attempt + 1), delayMs);
          }
        }
      };
      pushToServer(newRequest);

      return newRequest;
    },
    [currentUser]
  );

  // Manual or UI trigger to resend order email notification
  const resendOrderEmail = useCallback(async (orderIdOrCode: string) => {
    const rawInput = (orderIdOrCode || '').trim();
    const cleanUpper = rawInput.toUpperCase();
    const cleanDigits = rawInput.replace(/\D/g, '');

    // 1. Try finding in current local requests state (by id, code, or numeric digits)
    let targetOrder = requests.find(
      (r) =>
        r.id === rawInput ||
        (r.trackingCode && r.trackingCode.toUpperCase() === cleanUpper) ||
        (cleanDigits && r.trackingCode && r.trackingCode.replace(/\D/g, '') === cleanDigits)
    );

    // If input is empty or says 'SON', fallback to the latest order
    if (!targetOrder && requests.length > 0) {
      if (!rawInput || cleanUpper === 'SON' || cleanUpper === 'LAST') {
        targetOrder = requests[0];
      }
    }

    if (targetOrder) {
      const now = new Date().toISOString();
      const orderId = targetOrder.id;
      const trackingCode = targetOrder.trackingCode || 'ANT-0000';

      // Always update local state immediately so UI gives instant feedback
      setRequests((prev) =>
        prev.map((r) =>
          r.id === orderId
            ? { ...r, status: 'pending_pool', emailDispatched: true, emailDispatchedAt: now }
            : r
        )
      );

      // Primary Channel: Direct Serverless / Express Email Endpoint (/api/send-order-email)
      const updatedOrderForMail: DeliveryRequest = {
        ...targetOrder,
        status: 'pending_pool',
        approvedAt: targetOrder.approvedAt || now,
        updatedAt: now,
      };

      let directApiMessage: string | null = null;
      let directApiSuccess: boolean | null = null;
      try {
        const res = await fetch('/api/send-order-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ order: updatedOrderForMail, mode: 'pool_broadcast', force: true }),
        });
        const ct = res.headers.get('content-type') || '';
        if (ct.includes('application/json')) {
          const data = await res.json();
          directApiSuccess = Boolean(data.success);
          directApiMessage = data.message || data.error || null;
        }
      } catch (e) {
        console.warn('Direct /api/send-order-email error:', e);
      }

      // Secondary Channel: Direct Cloud Firestore document update
      updateRequestInFirestore(orderId, {
        status: 'pending_pool',
        approvedAt: targetOrder.approvedAt || now,
        updatedAt: now,
        emailDispatched: directApiSuccess === true,
        forceDispatchEmail: directApiSuccess !== true,
      }).catch((e) => console.warn('Firestore update order error:', e));

      // Tertiary Channel: Firestore Email Queue Task & Legacy Express Fallback
      if (directApiSuccess !== true) {
        enqueueEmailToFirestore({
          orderId: orderId,
          trackingCode: trackingCode,
          status: 'pending',
        }).catch((e) => console.warn('Firestore enqueue email error:', e));

        fetch(`/api/requests/${encodeURIComponent(orderId)}/resend-email`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        }).catch(() => {});
      }

      if (directApiSuccess === false && directApiMessage) {
        return {
          success: false,
          message: directApiMessage,
        };
      }

      return {
        success: true,
        message: directApiMessage || `#${trackingCode} kuryelere ve yöneticiye e-posta iletildi.`,
      };
    }

    return { success: false, message: `Sipariş bulunamadı: ${rawInput || 'Belirtilmedi'}` };
  }, [requests]);

  // Courier accepts order
  const acceptRequest = useCallback(
    (requestId: string, courierOverride?: CourierInfo | string) => {
      const isActualCourier = currentUser.role === 'courier' || currentUser.role === 'admin';

      let courierObj: CourierInfo | null = null;
      if (typeof courierOverride === 'object' && courierOverride !== null) {
        courierObj = courierOverride;
      } else if (typeof courierOverride === 'string') {
        const foundC = couriers.find((c) => c.id === courierOverride);
        if (foundC) courierObj = foundC;
      } else if (isActualCourier) {
        courierObj = {
          id: currentUser.id,
          name: currentUser.name,
          phone: currentUser.phone,
          email: currentUser.email,
          district: currentUser.district || 'Muratpaşa',
          rating: 4.95,
          totalDeliveries: (currentUser.totalOrders || 0) + 1,
          currentLat: 36.8860,
          currentLng: 30.7065,
        };
      }

      // STRICT CHECK: Non-couriers CANNOT accept pool orders!
      if (!courierObj) {
        openAuthModal(
          'courier_login',
          'Talep havuzundan sipariş kabul edebilmek için kurye girişi yapmalısınız. Kuryemiz değilseniz lütfen kurye başvuru formunu doldurunuz.'
        );
        return;
      }

      const now = new Date().toISOString();

      setRequests((prev) => {
        const updated = prev.map((req) => {
          if (req.id === requestId) {
            return {
              ...req,
              status: 'courier_assigned' as const,
              assignedCourier: courierObj,
              courier: courierObj,
              acceptedAt: req.acceptedAt || now,
              updatedAt: now,
            };
          }
          return req;
        });
        try {
          const payload = JSON.stringify(updated);
          localStorage.setItem(STORAGE_ORDERS_KEY, payload);
          sessionStorage.setItem(STORAGE_ORDERS_KEY, payload);
        } catch {}
        return updated;
      });

      const targetReq = requests.find((r) => r.id === requestId);
      if (targetReq) {
        const assignedOrder = {
          ...targetReq,
          status: 'courier_assigned' as const,
          assignedCourier: courierObj,
          courier: courierObj,
          updatedAt: now,
        };
        if (assignedOrder.id) prevRequestsMapRef.current.set(assignedOrder.id, assignedOrder);
        if (assignedOrder.trackingCode) prevRequestsMapRef.current.set(assignedOrder.trackingCode, assignedOrder);

        dispatchOrderStatusNotification({
          order: assignedOrder,
          previousStatus: targetReq.status,
          newStatus: 'courier_assigned',
          currentUserId: currentUser.id,
          userRole: currentUser.role,
        });
      }

      // Cloud Firestore sync
      updateRequestInFirestore(requestId, {
        status: 'courier_assigned',
        assignedCourier: courierObj,
        courier: courierObj,
        acceptedAt: targetReq?.acceptedAt || now,
        updatedAt: now,
      }).catch(() => {});

      // Backend sync
      fetch(`/api/requests/${requestId}/accept`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ courierId: courierObj.id }),
      }).catch((e) => console.warn('Failed to sync accept order:', e));
    },
    [currentUser, couriers, openAuthModal, requests]
  );

  // Update status without needing verification code
  const updateStatus = useCallback(
    (requestId: string, nextStatus: DeliveryStatus) => {
      const targetReq = requests.find((r) => r.id === requestId);
      if (!targetReq) return { success: false, message: 'Sipariş bulunamadı.' };

      const now = new Date().toISOString();
      const updates: any = {
        status: nextStatus,
        updatedAt: now,
      };
      if (nextStatus === 'picked_up') updates.pickupTime = now;
      if (nextStatus === 'delivered') updates.deliveryTime = now;

      if (nextStatus === 'delivered') {
        // Success celebration
        playSuccessSound();
        try {
          confetti({
            particleCount: 80,
            spread: 70,
            origin: { y: 0.6 },
            colors: ['#0284c7', '#10b981', '#f59e0b', '#6366f1'],
          });
        } catch {}

        // Update courier earnings & deliveries
        if (targetReq.assignedCourier?.id) {
          const cId = targetReq.assignedCourier.id;
          setUsers((prev) =>
            prev.map((u) => {
              if (u.id === cId) {
                const updated = {
                  ...u,
                  totalOrders: (u.totalOrders || 0) + 1,
                  totalEarnings: (u.totalEarnings || 0) + (targetReq.courierEarnings || 0),
                };
                saveUserToFirestore(updated).catch(() => {});
                return updated;
              }
              return u;
            })
          );
        }
      }

      setRequests((prev) =>
        prev.map((req) => {
          if (req.id === requestId) {
            return {
              ...req,
              ...updates,
            };
          }
          return req;
        })
      );

      // Local notification & haptic feedback dispatch
      const updatedOrderObj = {
        ...targetReq,
        ...updates,
      };
      if (updatedOrderObj.id) prevRequestsMapRef.current.set(updatedOrderObj.id, updatedOrderObj);
      if (updatedOrderObj.trackingCode) prevRequestsMapRef.current.set(updatedOrderObj.trackingCode, updatedOrderObj);

      dispatchOrderStatusNotification({
        order: updatedOrderObj,
        previousStatus: targetReq.status,
        newStatus: nextStatus,
        currentUserId: currentUser.id,
        userRole: currentUser.role,
      });

      // Cloud Firestore sync
      updateRequestInFirestore(requestId, updates).catch(() => {});

      // Backend sync
      fetch(`/api/requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }).catch((e) => console.warn('Failed to sync status update:', e));

      return { success: true };
    },
    [requests]
  );

  // Rating
  const rateDelivery = useCallback((requestId: string, rating: number, feedback: string) => {
    const updates = { customerRating: rating, customerFeedback: feedback, updatedAt: new Date().toISOString() };
    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          return {
            ...req,
            ...updates,
          };
        }
        return req;
      })
    );

    updateRequestInFirestore(requestId, updates).catch(() => {});

    fetch(`/api/requests/${requestId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }).catch((e) => console.warn('Failed to sync rating:', e));
  }, []);

  // Add tip to unassigned or waiting request to incentivize couriers to pick it up faster
  const addTipToRequest = useCallback(
    (requestId: string, extraTip: number): { success: boolean; newPrice?: number; message?: string } => {
      const tip = Math.max(0, Math.round(Number(extraTip) || 0));
      if (tip <= 0) return { success: false, message: 'Lütfen geçerli bir bahşiş tutarı giriniz.' };

      const targetReq = requests.find((r) => r.id === requestId);
      if (!targetReq) return { success: false, message: 'Talep bulunamadı.' };

      const now = new Date().toISOString();
      const newTipAmount = (targetReq.tipAmount || 0) + tip;
      const newPrice = targetReq.price + tip;
      const newCourierEarnings = (targetReq.courierEarnings || targetReq.price) + tip;
      const tipNoteTag = `[⚡ +${tip} TL Bahşiş Eklendi]`;
      const updatedNote = targetReq.noteForCourier
        ? `${targetReq.noteForCourier} ${tipNoteTag}`
        : tipNoteTag;

      const updates: Partial<DeliveryRequest> = {
        price: newPrice,
        courierEarnings: newCourierEarnings,
        tipAmount: newTipAmount,
        noteForCourier: updatedNote,
        updatedAt: now,
      };

      setRequests((prev) => {
        const updated = prev.map((req) => {
          if (req.id === requestId) {
            return {
              ...req,
              ...updates,
            };
          }
          return req;
        });
        try {
          const payload = JSON.stringify(updated);
          localStorage.setItem(STORAGE_ORDERS_KEY, payload);
          sessionStorage.setItem(STORAGE_ORDERS_KEY, payload);
        } catch {}
        return updated;
      });

      // Update in Cloud Firestore
      updateRequestInFirestore(requestId, updates).catch(() => {});

      // Synchronize with server backend PATCH /api/requests/:id
      fetch(`/api/requests/${requestId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      }).catch((e) => console.warn('Failed to sync tip to server:', e));

      try {
        playSuccessSound();
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.7 },
        });
      } catch {}

      return {
        success: true,
        newPrice,
        message: `Bahşiş başarıyla eklendi! Yeni talep tutarı ${newPrice} TL olarak güncellendi.`,
      };
    },
    [requests]
  );

  // Cancel order (by customer or admin)
  const cancelRequest = useCallback((requestId: string) => {
    const now = new Date().toISOString();
    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          return {
            ...req,
            status: 'cancelled',
            updatedAt: now,
          };
        }
        return req;
      })
    );

    updateRequestInFirestore(requestId, { status: 'cancelled', updatedAt: now }).catch(() => {});

    fetch(`/api/requests/${requestId}/cancel`, {
      method: 'POST',
    }).catch((e) => console.warn('Failed to cancel request on server:', e));
  }, []);

  // Manager approves order from pending_admin -> drops into courier pool
  const approveRequestForPool = useCallback((requestId: string) => {
    const now = new Date().toISOString();
    const existingOrder =
      requests.find((r) => r.id === requestId) || prevRequestsMapRef.current.get(requestId) || null;

    const approvedOrder: DeliveryRequest | null = existingOrder
      ? {
          ...existingOrder,
          status: 'pending_pool',
          approvedAt: now,
          updatedAt: now,
          emailDispatched: false,
          forceDispatchEmail: true,
        }
      : null;

    setRequests((prev) =>
      prev.map((req) =>
        req.id === requestId
          ? {
              ...req,
              status: 'pending_pool' as const,
              approvedAt: now,
              updatedAt: now,
              emailDispatched: false,
              forceDispatchEmail: true,
            }
          : req
      )
    );

    if (approvedOrder) {
      if (approvedOrder.id) prevRequestsMapRef.current.set(approvedOrder.id, approvedOrder);
      if (approvedOrder.trackingCode) prevRequestsMapRef.current.set(approvedOrder.trackingCode, approvedOrder);
      dispatchOrderStatusNotification({
        order: approvedOrder,
        previousStatus: 'pending_admin',
        newStatus: 'pending_pool',
        currentUserId: currentUser.id,
        userRole: currentUser.role,
      });

      // Immediately dispatch pool email to admin + all registered couriers via Netlify Function / Express
      fetch('/api/send-order-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: approvedOrder, mode: 'pool_broadcast', force: true }),
        keepalive: true,
      }).catch(() => {});
    }

    updateRequestInFirestore(requestId, {
      status: 'pending_pool',
      approvedAt: now,
      updatedAt: now,
      emailDispatched: false,
      forceDispatchEmail: true,
    }).catch(() => {});

    // Explicitly enqueue email task to Firestore email_queue as backup
    const approvedCode = approvedOrder?.trackingCode || 'ANT-0000';
    enqueueEmailToFirestore({
      orderId: requestId,
      trackingCode: approvedCode,
      status: 'pending',
    }).catch(() => {});

    fetch(`/api/requests/${requestId}/approve-pool`, {
      method: 'POST',
    }).catch(() => {});
  }, [currentUser, requests]);

  // Courier releases task before picking up -> drops back to pool
  const releaseRequestBackToPool = useCallback((requestId: string) => {
    const now = new Date().toISOString();
    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          return {
            ...req,
            status: 'pending_pool',
            assignedCourier: undefined,
            updatedAt: now,
          };
        }
        return req;
      })
    );
    playAcceptSound();

    updateRequestInFirestore(requestId, {
      status: 'pending_pool',
      assignedCourier: undefined,
      updatedAt: now,
    }).catch(() => {});

    fetch(`/api/requests/${requestId}/release`, {
      method: 'POST',
    }).catch((e) => console.warn('Failed to release request on server:', e));
  }, []);

  // Update request details (address, district, price, notes, etc.)
  const updateRequestDetails = useCallback((requestId: string, updates: Partial<DeliveryRequest>) => {
    const now = new Date().toISOString();
    setRequests((prev) =>
      prev.map((req) => {
        if (req.id === requestId) {
          const merged = { ...req, ...updates, updatedAt: now };
          return merged;
        }
        return req;
      })
    );

    updateRequestInFirestore(requestId, { ...updates, updatedAt: now }).catch(() => {});

    fetch(`/api/requests/${requestId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...updates, updatedAt: now }),
    }).catch((e) => console.warn('Failed to patch request:', e));
  }, []);

  // Add realistic demo request to test pool
  const addDemoRequest = useCallback(() => {
    const districts: DistrictName[] = ['Muratpaşa', 'Konyaaltı', 'Kepez', 'Lara (Muratpaşa)'];
    const from = districts[Math.floor(Math.random() * districts.length)];
    let to = districts[Math.floor(Math.random() * districts.length)];
    if (to === from) to = districts[(districts.indexOf(from) + 1) % districts.length];

    const demoTitles = [
      'Acil Eczane / Reçeteli İlaç Teslimatı',
      'Petshop Kedi Maması & Vitamin',
      'Market & Bakkal Sipariş Poşeti',
      'Özel Tasarım Canlı Çiçek Buketi',
      'Sıcak Kebap & Lahmacun Menüsü',
      'Tekstil ve Numune Koli Paketi',
    ];

    const randomTitle = demoTitles[Math.floor(Math.random() * demoTitles.length)];
    const packageTypes: ('food' | 'petshop' | 'market' | 'flower' | 'other')[] = [
      'food',
      'petshop',
      'market',
      'flower',
      'other',
    ];
    const randomType = packageTypes[Math.floor(Math.random() * packageTypes.length)];

    createNewRequest({
      sender: {
        district: from,
        neighborhood: 'Merkez Mah.',
        addressDetail: 'Atatürk Cad. No: ' + Math.floor(Math.random() * 100 + 1),
        contactName: 'Antalya İşletme',
        contactPhone: '0532 555 ' + Math.floor(1000 + Math.random() * 9000),
        lat: 36.8860 + (Math.random() - 0.5) * 0.05,
        lng: 30.7065 + (Math.random() - 0.5) * 0.05,
      },
      receiver: {
        district: to,
        neighborhood: 'Cumhuriyet Mah.',
        addressDetail: 'Gazi Bulvarı Kat 2 Daire ' + Math.floor(Math.random() * 20 + 1),
        contactName: 'Ahmet Alıcı',
        contactPhone: '0544 333 ' + Math.floor(1000 + Math.random() * 9000),
        lat: 36.8732 + (Math.random() - 0.5) * 0.05,
        lng: 30.6384 + (Math.random() - 0.5) * 0.05,
      },
      packageType: randomType,
      packageName: randomTitle,
      packageWeightKg: parseFloat((Math.random() * 2 + 0.3).toFixed(1)),
      urgency: Math.random() > 0.5 ? 'express_vip' : 'standard',
      noteForCourier: 'Zile basıp kapıya veya güvenliğe teslim edebilirsiniz.',
      paymentMethod: Math.random() > 0.5 ? 'gonderici_odemeli' : 'alici_odemeli',
      isPaid: false,
    });
  }, [createNewRequest]);

  // Export database backup as JSON
  const exportDatabaseBackup = useCallback(() => {
    const backupData = {
      timestamp: new Date().toISOString(),
      orders: requests,
      users,
      activeUserId: currentUserId,
    };
    const blob = new Blob([JSON.stringify(backupData, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `antalya_kurye_yedek_${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [requests, users, currentUserId]);

  // Import database backup
  const importDatabaseBackup = useCallback((jsonString: string) => {
    try {
      const data = JSON.parse(jsonString);
      if (data.orders && Array.isArray(data.orders)) {
        setRequests(data.orders);
      }
      if (data.users && Array.isArray(data.users)) {
        setUsers(data.users);
      }
      if (data.activeUserId) {
        setCurrentUserId(data.activeUserId);
      }
      playSuccessSound();

      fetch('/api/database/backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          data: {
            users: data.users || users,
            requests: data.orders || requests,
          },
        }),
      }).catch(() => {});

      return true;
    } catch (e) {
      console.error('Import failed:', e);
      return false;
    }
  }, [users, requests]);

  // Reset to default mock data safely
  const resetDefaultData = useCallback(() => {
    setRequests(INITIAL_REQUESTS);
    setUsers(INITIAL_USERS);
    setCurrentUserId(INITIAL_USERS[0].id);
    localStorage.removeItem(STORAGE_ORDERS_KEY);
    localStorage.removeItem(STORAGE_USERS_KEY);
    localStorage.removeItem(STORAGE_ACTIVE_USER_ID_KEY);
    playAcceptSound();

    fetch('/api/database/backup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        data: {
          users: INITIAL_USERS,
          requests: INITIAL_REQUESTS,
        },
      }),
    }).catch(() => {});
  }, []);

  // Filtered queries
  const poolRequests = requests.filter((r) => r.status === 'pending_pool');
  
  // Helper to verify if an order strictly belongs to a specific courier
  const isOrderAssignedToCourier = (r: DeliveryRequest, user: UserAccount): boolean => {
    if (!r || !user) return false;
    const cId = user.id;

    // Strict ID match
    if (r.assignedCourier?.id && r.assignedCourier.id === cId) return true;
    if (r.courier?.id && r.courier.id === cId) return true;

    // Strict email match (case-insensitive)
    if (user.email && user.email.trim()) {
      const uEmail = user.email.trim().toLowerCase();
      if (r.assignedCourier?.email && r.assignedCourier.email.trim().toLowerCase() === uEmail) return true;
      if (r.courier?.email && r.courier.email.trim().toLowerCase() === uEmail) return true;
    }

    // Strict phone match (normalized digits, matching last 10 digits)
    if (user.phone && user.phone.trim()) {
      const uPhone = user.phone.replace(/\D/g, '').slice(-10);
      if (uPhone.length >= 7) {
        const assignedPhone = r.assignedCourier?.phone ? r.assignedCourier.phone.replace(/\D/g, '').slice(-10) : '';
        const courierPhone = r.courier?.phone ? r.courier.phone.replace(/\D/g, '').slice(-10) : '';
        if (assignedPhone && assignedPhone === uPhone) return true;
        if (courierPhone && courierPhone === uPhone) return true;
      }
    }

    return false;
  };

  // Active deliveries for current courier (strictly their own assigned orders)
  const activeCourierDeliveries = requests.filter(
    (r) =>
      isOrderAssignedToCourier(r, currentUser) &&
      (r.status === 'courier_assigned' || r.status === 'picked_up' || r.status === 'near_destination')
  );

  // Completed past deliveries for current courier (strictly this courier's completed orders)
  const myCourierDeliveries = requests.filter(
    (r) =>
      r.status === 'delivered' &&
      isOrderAssignedToCourier(r, currentUser)
  );

  // Orders created by THIS customer (strictly isolated for non-admin)
  const myCustomerOrders = requests.filter((r) => {
    if (currentUser.role === 'admin') return true;
    if (
      currentUser.id !== 'user-guest-01' &&
      currentUser.email &&
      !currentUser.email.endsWith('@antalyakurye.com') &&
      !currentUser.id.startsWith('user-guest')
    ) {
      const uPhone = currentUser.phone ? currentUser.phone.replace(/\D/g, '').slice(-10) : '';
      const uEmail = currentUser.email ? currentUser.email.trim().toLowerCase() : '';
      const uName = currentUser.name ? currentUser.name.trim().toLowerCase() : '';

      if (r.senderUserId && r.senderUserId === currentUser.id) return true;
      if (uPhone && uPhone.length >= 7) {
        const sPhone = r.sender?.contactPhone ? r.sender.contactPhone.replace(/\D/g, '').slice(-10) : '';
        if (sPhone && sPhone === uPhone) return true;
      }
      if (uEmail && (r as any).senderEmail && (r as any).senderEmail.trim().toLowerCase() === uEmail) return true;
      if (uName && uName !== 'yeni müşteri' && uName !== 'müşteri' && r.sender?.contactName?.trim().toLowerCase() === uName) return true;
      return false;
    }
    // Misafir kullanıcılar geçmiş (tamamlanmış / teslim edilmiş) talepleri görmez
    if (r.status === 'delivered' || r.status === 'cancelled') return false;

    const lastSavedOrderId = typeof window !== 'undefined' ? localStorage.getItem('ant_last_customer_order_id') : null;
    const lastSavedPhone = typeof window !== 'undefined' ? localStorage.getItem('ant_last_customer_phone') : null;
    const pPhone = lastSavedPhone ? lastSavedPhone.replace(/\D/g, '').slice(-10) : '';
    return (
      (Boolean(lastSavedOrderId) && r.id === lastSavedOrderId) ||
      (Boolean(pPhone) && r.sender?.contactPhone && r.sender.contactPhone.replace(/\D/g, '').slice(-10) === pPhone)
    );
  });

  const courierUsers = users.filter((u) => u.role === 'courier');
  const customerUsers = users.filter((u) => u.role === 'customer');

  const completedTodayCount = requests.filter((r) => r.status === 'delivered').length;
  const inTransitCount = requests.filter(
    (r) => r.status === 'courier_assigned' || r.status === 'picked_up' || r.status === 'near_destination'
  ).length;

  // Earnings computed solely from THIS courier's completed deliveries
  const courierEarningsToday = myCourierDeliveries.reduce(
    (acc, curr) => acc + (curr.courierEarnings || 0),
    0
  );

  return (
    <DeliveryContext.Provider
      value={{
        currentUser,
        users,
        courierUsers,
        customerUsers,
        switchUser,
        setCurrentUser,
        loginUser,
        login,
        registerCustomer,
        registerCourier,
        switchRole,
        registerUser,
        updateCurrentUserProfile,
        logout,
        addCourier,
        deleteCourier,
        updateCourier,
        addCustomer,
        deleteCustomer,
        updateCustomer,
        isImpersonating,
        returnToAdmin,
        isAuthModalOpen,
        setIsAuthModalOpen,
        authModalTab,
        setAuthModalTab,
        authModalNotice,
        setAuthModalNotice,
        openAuthModal,
        closeAuthModal,
        isQuickCourierOpen,
        setIsQuickCourierOpen,
        openQuickCourierModal,
        closeQuickCourierModal,
        isVoiceAssistantOpen,
        setIsVoiceAssistantOpen,
        openVoiceAssistant,
        closeVoiceAssistant,
        requestPasswordReset,
        requests,
        couriers,
        activeCourier,
        isCourierOnline,
        setIsCourierOnline,
        setActiveCourierId,
        currentView,
        setCurrentView,
        selectedTrackingId,
        setSelectedTrackingId,
        createNewRequest,
        acceptRequest,
        updateStatus,
        rateDelivery,
        addTipToRequest,
        cancelRequest,
        approveRequestForPool,
        releaseRequestBackToPool,
        updateRequestDetails,
        addDemoRequest,
        exportDatabaseBackup,
        importDatabaseBackup,
        resetDefaultData,
        notificationPermission,
        requestNotifications,
        syncWithServer,
        resendOrderEmail,
        visitorStats,
        recordSiteVisit,
        resetSiteCounter,
        poolRequests,
        activeCourierDeliveries,
        myCourierDeliveries,
        myCustomerOrders,
        activeStats: {
          poolCount: poolRequests.length,
          inTransitCount,
          completedTodayCount,
          courierEarningsToday,
          myOrdersCount: myCustomerOrders.length,
          courierCount: courierUsers.length,
        },
      }}
    >
      {children}
    </DeliveryContext.Provider>
  );
};

export function useDelivery() {
  const context = useContext(DeliveryContext);
  if (!context) {
    throw new Error('useDelivery must be used within a DeliveryProvider');
  }
  return context;
}
